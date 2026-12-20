import { test } from 'node:test';
import assert from 'node:assert/strict';

import workbench, {
  entity, ref, text, map, membership, read, User,
} from '../build/index.mjs';
import { createAuthEmailDelivery, notifyInvitationEmail } from '../build/auth/email-delivery.mjs';

function fakeMailer(sent) {
  return {
    async send(message) {
      sent.push(message);
    },
  };
}

async function waitFor(predicate, message) {
  const deadline = Date.now() + 3000;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(predicate(), message);
}

async function bootApp(t, options = {}) {
  const sent = [];
  const Project = entity('MailerAuthProject', {
    title: text(),
    owner: ref('User', { role: 'owner', readonly: true }),
    members: map(ref('User'), { role: ['member'], default: {} }),
  });
  membership(Project, { member: { can: [read] } });
  const app = workbench({ db: ':memory:', entities: [Project] }).auth({
    identifyBy: ['email', 'username'],
    mailer: fakeMailer(sent),
    ...options,
  });
  app.listen(0);
  await app.ready;
  const { port } = app.httpServer.address();
  t.after(() => app.httpServer.close());
  const origin = `http://127.0.0.1:${port}`;
  return { app, origin, authUrl: `${origin}/auth`, sent, Project };
}

async function post(url, body, headers = {}) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function cookieOf(response) {
  const header = response.headers.get('set-cookie');
  return header ? header.split(';')[0] : '';
}

test('createAuthEmailDelivery sends password-reset and invitation mail via the injected mailer', async () => {
  const sent = [];
  const delivery = createAuthEmailDelivery({ mailer: fakeMailer(sent) });
  delivery.sendPasswordReset({
    user: { id: 'u1', username: null, email: 'u1@example.test' },
    to: 'u1@example.test',
    token: 'reset-token',
    expiresAt: Date.now() + 60_000,
  });
  delivery.sendInvitation({
    invitation: {
      id: 'i1',
      token: 'invite-token',
      targetEntity: 'Project',
      targetId: 'p1',
      role: 'member',
      targetUser: 'u2',
      expiresAt: null,
      createdBy: 'u1',
    },
    user: { id: 'u2', username: null, email: 'u2@example.test' },
    to: 'u2@example.test',
  });
  await waitFor(() => sent.length === 2, 'both auth emails delivered');
  const reset = sent.find((m) => m.to === 'u1@example.test');
  const invite = sent.find((m) => m.to === 'u2@example.test');
  assert.ok(reset.text.includes('reset-token'));
  assert.ok(invite.text.includes('invite-token'));
  assert.ok(invite.text.includes('Project'));
});

test('notifyInvitationEmail skips open-link invitations and users without an email', async () => {
  const sent = [];
  const delivery = createAuthEmailDelivery({ mailer: fakeMailer(sent) });
  const users = {
    noEmail: { id: 'noEmail', username: 'plain', email: null },
    withEmail: { id: 'withEmail', username: 'mail', email: 'mail@example.test' },
  };
  const UserLookup = { findById: (id) => users[String(id)] ?? null };
  notifyInvitationEmail(delivery, UserLookup, {
    id: 'i0', token: 't0', targetEntity: 'Project', targetId: 'p1', role: 'member',
    targetUser: null, expiresAt: null, createdBy: 'owner',
  }, 'owner');
  notifyInvitationEmail(delivery, UserLookup, {
    id: 'i1', token: 't1', targetEntity: 'Project', targetId: 'p1', role: 'member',
    targetUser: 'noEmail', expiresAt: null, createdBy: 'owner',
  }, 'owner');
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(sent.length, 0);
  notifyInvitationEmail(delivery, UserLookup, {
    id: 'i2', token: 't2', targetEntity: 'Project', targetId: 'p1', role: 'member',
    targetUser: 'withEmail', expiresAt: null, createdBy: 'owner',
  }, 'owner');
  await waitFor(() => sent.length === 1, 'targeted invitation delivered');
  assert.equal(sent[0].to, 'mail@example.test');
  assert.ok(sent[0].text.includes('t2'));
});

test('.auth() password reset uses the configured @javagt/mailer instance', async (t) => {
  const { app, authUrl, sent } = await bootApp(t);
  const registered = await post(`${authUrl}/register`, {
    username: 'reset@example.test', password: 'initialpass1',
  });
  assert.equal(registered.status, 201);

  const requested = await post(`${authUrl}/password-reset/request`, { email: 'reset@example.test' });
  assert.equal(requested.status, 200);
  await waitFor(() => sent.length === 1, 'password reset email delivered');
  assert.equal(sent[0].to, 'reset@example.test');
  assert.equal(sent[0].subject, 'Password reset');
  const token = /password: ([A-Za-z0-9_-]+)/.exec(sent[0].text)?.[1];
  assert.ok(token, 'email carries the reset token');

  const confirmed = await post(`${authUrl}/password-reset/confirm`, {
    token, newPassword: 'brandnewpass1',
  });
  assert.equal(confirmed.status, 204);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM _PasswordResetToken WHERE usedAt IS NOT NULL').get().n, 1);
});

test('.auth() forwards emailSeam and callback delivery options', async (t) => {
  const seamPayloads = [];
  const callbacks = [];
  const { authUrl } = await bootApp(t, {
    mailer: undefined,
    emailSeam: { transport: async (payload) => { seamPayloads.push(payload); } },
    sendPasswordResetEmail: async (ctx) => { callbacks.push(ctx); },
  });
  assert.equal((await post(`${authUrl}/register`, {
    username: 'seam@example.test', password: 'initialpass1',
  })).status, 201);
  assert.equal((await post(`${authUrl}/password-reset/request`, { email: 'seam@example.test' })).status, 200);
  await waitFor(() => seamPayloads.length === 1 && callbacks.length === 1, 'seam and callback both delivered');
  assert.ok(seamPayloads[0].body.includes(callbacks[0].token));
});

test('.auth() invitation creation emails a targeted user through the configured mailer', async (t) => {
  const { app, authUrl, sent, Project } = await bootApp(t);
  const ownerReg = await post(`${authUrl}/register`, {
    username: 'owner@example.test', password: 'ownerpass1',
  });
  assert.equal(ownerReg.status, 201);
  const ownerCookie = cookieOf(ownerReg);
  const owner = (await ownerReg.json()).user;

  const inviteeReg = await post(`${authUrl}/register`, {
    username: 'invitee@example.test', password: 'inviteepass1',
  });
  assert.equal(inviteeReg.status, 201);
  const invitee = (await inviteeReg.json()).user;

  app.entity(Project).insert({ id: 'project-1', title: 'Alpha', owner: owner.id });

  const created = await post(`${authUrl}/invitation/create`, {
    targetEntity: Project.name,
    targetId: 'project-1',
    role: 'member',
    targetUser: invitee.id,
  }, { cookie: ownerCookie });
  assert.equal(created.status, 201);
  const invitation = await created.json();
  await waitFor(() => sent.length === 1, 'invitation email delivered');
  assert.equal(sent[0].to, 'invitee@example.test');
  assert.match(sent[0].subject, /Invitation/);
  assert.ok(sent[0].text.includes(invitation.token));
});

test('.auth() invitation creation accepts a sendInvitationEmail callback', async (t) => {
  const invitations = [];
  const { app, authUrl, Project } = await bootApp(t, {
    mailer: undefined,
    sendInvitationEmail: async (ctx) => { invitations.push(ctx); },
  });
  const ownerReg = await post(`${authUrl}/register`, {
    username: 'owner2@example.test', password: 'ownerpass1',
  });
  assert.equal(ownerReg.status, 201);
  const ownerCookie = cookieOf(ownerReg);
  const owner = (await ownerReg.json()).user;
  const invitee = app.entity(User).create({ email: 'invitee2@example.test', password: 'inviteepass1' });
  app.entity(Project).insert({ id: 'project-2', title: 'Beta', owner: owner.id });
  const created = await post(`${authUrl}/invitation/create`, {
    targetEntity: Project.name,
    targetId: 'project-2',
    role: 'member',
    targetUser: invitee.id,
  }, { cookie: ownerCookie });
  assert.equal(created.status, 201);
  await waitFor(() => invitations.length === 1, 'invitation callback delivered');
  assert.equal(invitations[0].to, 'invitee2@example.test');
  assert.equal(invitations[0].user.id, invitee.id);
  assert.equal(invitations[0].invitation.createdBy, owner.id);
});
