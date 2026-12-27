// auth-adoption.test.mjs — invitations, invite-only registration, and the
// invitation code migration, through the real HTTP auth routes.
//
// Proves: registration needs an invitation by default; a code grants membership
// and creates the account; a refused code leaves no account; an email-bound code
// needs the matching email; a direct invitation is redeemed by id only by the
// user it names; codes are stored only as SHA-256 digests; expired codes fail;
// migration v11 digests legacy plain codes.

import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import workbench, { entity, ref, text, map, membership, read } from '../build/index.mjs';
import { hashPasswordAsync } from '../build/field-strategy.mjs';
import { AUTH_MIGRATIONS } from '../build/workbench-migrations-auth.mjs';

const PASSWORD = 'correct-horse-battery-1';
const digest = (code) => createHash('sha256').update(code).digest('hex');

async function post(origin, path, body, cookie) {
  const res = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.get('set-cookie') };
}

async function get(origin, path, cookie) {
  const res = await fetch(`${origin}${path}`, { headers: { cookie } });
  return { status: res.status, body: await res.json() };
}

// Boots an app with the default (invite-only) registration, one project owned by
// `owner`, and a signed-in owner session. Other users are added with addUser.
async function boot(t) {
  const db = new DatabaseSync(':memory:');
  const Project = entity('Project', {
    title: text(),
    owner: ref('User', { role: 'owner', readonly: true }),
    members: map(ref('User'), { role: ['member'], default: {} }),
  });
  membership(Project, { member: { can: [read] } });
  const app = workbench({ db, entities: [Project] });
  app.mount('/projects', Project);
  app.auth();
  await app.prepareSchema();
  t.after(() => app.shutdown());
  app.listen(0);
  await app.ready;
  const origin = `http://127.0.0.1:${app.httpServer.address().port}`;

  async function addUser(username) {
    const id = `${username}-id`;
    db.prepare('INSERT INTO User (id, username, password) VALUES (?, ?, ?)')
      .run(id, username, await hashPasswordAsync(PASSWORD));
    return id;
  }
  async function signIn(username) {
    const res = await post(origin, '/auth/login', { username, password: PASSWORD });
    assert.equal(res.status, 201, `login as ${username}`);
    return res.setCookie.split(';')[0];
  }
  const ownerId = await addUser('owner');
  db.prepare('INSERT INTO Project (id, title, owner) VALUES (?, ?, ?)').run('p1', 'Project one', ownerId);
  const ownerCookie = await signIn('owner');
  const userCount = (username) => db.prepare('SELECT COUNT(*) AS n FROM User WHERE username = ?').get(username).n;
  return { db, origin, addUser, signIn, ownerCookie, userCount };
}

function linkInvite(origin, ownerCookie, extra = {}) {
  return post(origin, '/auth/invitation/create', { targetEntity: 'Project', targetId: 'p1', role: 'member', ...extra }, ownerCookie);
}

test('registration is invite-only by default: no code gives 403 and no account', async (t) => {
  const { origin, userCount } = await boot(t);
  const res = await post(origin, '/auth/register', { username: 'newbie', password: PASSWORD });
  assert.equal(res.status, 403);
  assert.equal(userCount('newbie'), 0);
});

test('a link invitation code creates the account and grants membership', async (t) => {
  const { db, origin, ownerCookie } = await boot(t);
  const invite = await linkInvite(origin, ownerCookie);
  assert.equal(invite.status, 201);
  const code = invite.body.token;

  const res = await post(origin, '/auth/register', { username: 'ann', password: PASSWORD, inviteCode: code });
  assert.equal(res.status, 201);
  assert.ok(res.setCookie, 'a session cookie is set');

  const member = db.prepare(
    'SELECT role FROM Project_members WHERE Project_id = ? AND member_id = (SELECT id FROM User WHERE username = ?)',
  ).get('p1', 'ann');
  assert.equal(member?.role, 'member');
});

test('a refused code leaves no account behind', async (t) => {
  const { origin, userCount } = await boot(t);
  const res = await post(origin, '/auth/register', { username: 'ghost', password: PASSWORD, inviteCode: 'not-a-code' });
  assert.equal(res.status, 404);
  assert.equal(res.setCookie, null, 'no session is minted');
  assert.equal(userCount('ghost'), 0);
});

test('an email-bound code needs the matching email, ignoring case and spaces', async (t) => {
  const { origin, userCount, ownerCookie } = await boot(t);
  const invite = await linkInvite(origin, ownerCookie, { email: 'Ann@Example.com' });
  assert.equal(invite.status, 201);
  const code = invite.body.token;

  const wrong = await post(origin, '/auth/register', { username: 'bob', password: PASSWORD, email: 'bob@example.com', inviteCode: code });
  assert.equal(wrong.status, 403);
  assert.equal(userCount('bob'), 0);

  const right = await post(origin, '/auth/register', { username: 'ann2', password: PASSWORD, email: '  ANN@example.com ', inviteCode: code });
  assert.equal(right.status, 201);
});

test('a direct invitation is listed without its code and redeemed by id only by the named user', async (t) => {
  const { origin, addUser, signIn, ownerCookie } = await boot(t);
  const carolId = await addUser('carol');
  await addUser('dave');
  const carol = await signIn('carol');
  const dave = await signIn('dave');

  const direct = await post(origin, '/auth/invitation/create',
    { targetEntity: 'Project', targetId: 'p1', role: 'member', targetUser: carolId }, ownerCookie);
  assert.equal(direct.status, 201);

  const listed = await get(origin, '/auth/invitation', carol);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.length, 1);
  assert.equal(listed.body[0].id, direct.body.id);
  assert.ok(!('token' in listed.body[0]), 'the list never carries a code');

  const refused = await post(origin, `/auth/invitation/${direct.body.id}/accept`, {}, dave);
  assert.equal(refused.status, 404, 'another user cannot redeem it by id');

  const accepted = await post(origin, `/auth/invitation/${direct.body.id}/accept`, {}, carol);
  assert.equal(accepted.status, 200);
  assert.deepEqual(accepted.body, { targetEntity: 'Project', targetId: 'p1', role: 'member' });
});

test('an expired code is refused and its account is removed', async (t) => {
  const { origin, userCount, ownerCookie } = await boot(t);
  const invite = await linkInvite(origin, ownerCookie, { expiresAt: Date.now() - 1000 });
  assert.equal(invite.status, 201);

  const res = await post(origin, '/auth/register', { username: 'late', password: PASSWORD, inviteCode: invite.body.token });
  assert.equal(res.status, 400);
  assert.equal(userCount('late'), 0);
});

test('codes are stored only as digests', async (t) => {
  const { db, origin, ownerCookie } = await boot(t);
  const invite = await linkInvite(origin, ownerCookie);
  const row = db.prepare('SELECT * FROM Invitation WHERE id = ?').get(invite.body.id);
  assert.equal(row.tokenHash, digest(invite.body.token));
  assert.ok(!JSON.stringify(row).includes(invite.body.token), 'the row does not hold the code');
});

test('migration v11 digests legacy plain codes and clears the plain column', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE Invitation (
    id TEXT PRIMARY KEY, token TEXT, targetEntity TEXT, targetId TEXT, role TEXT, createdAt TEXT
  )`);
  db.prepare(`INSERT INTO Invitation (id, token, targetEntity, targetId, role, createdAt)
    VALUES ('i1', 'legacy-code', 'Project', 'p1', 'member', '2026-01-01T00:00:00.000Z')`).run();
  AUTH_MIGRATIONS.find((migration) => migration.version === 11).up(db);
  const row = db.prepare("SELECT tokenHash, token FROM Invitation WHERE id = 'i1'").get();
  assert.equal(row.tokenHash, digest('legacy-code'));
  assert.equal(row.token, null);
});
