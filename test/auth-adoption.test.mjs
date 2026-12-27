// auth-adoption.test.mjs — invitations, invite-only registration, the
// invitation code migration, and the session options (renamed cookie, token in
// the response, registration policy hook), through the real HTTP auth routes.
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
import workbench, { entity, ref, text, map, membership, admin, read, write } from '../build/index.mjs';
import { hashPasswordAsync } from '../build/field-strategy.mjs';
import { AUTH_MIGRATIONS } from '../build/workbench-migrations-auth.mjs';
import { adoptAuthData } from '../build/auth/adoption.mjs';

const PASSWORD = 'correct-horse-battery-1';
const digest = (code) => createHash('sha256').update(code).digest('hex');
const projectTarget = { targetEntity: 'Project', targetId: 'p1' };

async function post(origin, path, body, cookie, extraHeaders = {}) {
  const res = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...extraHeaders },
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
async function boot(t, auth = {}, restrictedAdmin = false) {
  const db = new DatabaseSync(':memory:');
  const Project = entity('Project', {
    title: text(),
    owner: ref('User', { role: 'owner', readonly: true }),
    members: map(ref('User'), { role: ['member', 'reviewer', 'editor'], default: {} }),
    watchers: map(ref('User'), { role: ['watcher'], default: {} }),
  });
  membership(Project, {
    member: { can: [read] },
    ...(restrictedAdmin ? {
      reviewer: { can: [read, admin] },
      editor: { can: [read, write] },
    } : {}),
  });
  const app = workbench({ db, entities: [Project] });
  app.mount('/projects', Project);
  app.auth(auth);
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
  return { app, db, origin, addUser, signIn, ownerCookie, userCount };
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

test('access requests are idempotent, private to target admins, and approve atomically', async (t) => {
  const { db, origin, ownerCookie, addUser, signIn } = await boot(t);
  await addUser('requester');
  const requesterCookie = await signIn('requester');
  const create = () => post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'member',
  }, requesterCookie);
  const first = await create();
  const replay = await create();
  assert.equal(first.status, 201);
  assert.equal(replay.status, 201);
  assert.equal(replay.body.id, first.body.id);
  assert.equal((await get(origin, '/auth/access-request?targetEntity=Project&targetId=p1', requesterCookie)).status, 403);
  const listed = await get(origin, '/auth/access-request?targetEntity=Project&targetId=p1', ownerCookie);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.map((row) => row.id), [first.body.id]);

  const approved = await post(origin, `/auth/access-request/${first.body.id}/approve`, projectTarget, ownerCookie);
  assert.equal(approved.status, 204);
  assert.equal((await post(origin, `/auth/access-request/${first.body.id}/approve`, projectTarget, ownerCookie)).status, 409);
  assert.equal(db.prepare('SELECT role FROM Project_members WHERE Project_id = ? AND member_id = ?').get('p1', 'requester-id').role, 'member');
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(first.body.id).status, 'approved');
});

test('declined requests keep history, can reopen, and reconcile an independently granted membership', async (t) => {
  const { db, origin, ownerCookie, addUser, signIn } = await boot(t);
  const requesterId = await addUser('reopen-requester');
  const requesterCookie = await signIn('reopen-requester');
  const create = () => post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'reviewer',
  }, requesterCookie);

  const first = await create();
  assert.equal(first.status, 201);
  assert.equal((await post(origin, `/auth/access-request/${first.body.id}/decline`, projectTarget, requesterCookie)).status, 403);
  assert.equal((await post(origin, `/auth/access-request/${first.body.id}/decline`, projectTarget, ownerCookie)).status, 204);
  assert.equal((await post(origin, `/auth/access-request/${first.body.id}/decline`, projectTarget, ownerCookie)).status, 409);
  const reopened = await create();
  assert.equal(reopened.status, 201);
  assert.notEqual(reopened.body.id, first.body.id);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(first.body.id).status, 'declined');

  db.prepare('INSERT INTO Project_members (Project_id, member_id, role) VALUES (?, ?, ?)').run('p1', requesterId, 'reviewer');
  assert.equal((await post(origin, `/auth/access-request/${reopened.body.id}/approve`, projectTarget, ownerCookie)).status, 204);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM Project_members WHERE Project_id = ? AND member_id = ?').get('p1', requesterId).n, 1);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(reopened.body.id).status, 'approved');
});

test('approval resolves a different existing role without overwriting it', async (t) => {
  const { db, origin, ownerCookie, addUser, signIn } = await boot(t);
  const requesterId = await addUser('conflict-requester');
  const requesterCookie = await signIn('conflict-requester');
  const created = await post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'member',
  }, requesterCookie);
  db.prepare('INSERT INTO Project_members (Project_id, member_id, role) VALUES (?, ?, ?)').run('p1', requesterId, 'reviewer');
  assert.equal((await post(origin, `/auth/access-request/${created.body.id}/approve`, projectTarget, ownerCookie)).status, 409);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(created.body.id).status, 'resolved');
  assert.equal(db.prepare('SELECT role FROM Project_members WHERE Project_id = ? AND member_id = ?').get('p1', requesterId).role, 'reviewer');
  db.prepare('DELETE FROM Project_members WHERE Project_id = ? AND member_id = ?').run('p1', requesterId);
  assert.deepEqual((await get(origin, '/auth/access-request?targetEntity=Project&targetId=p1', ownerCookie)).body, []);
  const fresh = await post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'member',
  }, requesterCookie);
  assert.equal(fresh.status, 201);
  assert.notEqual(fresh.body.id, created.body.id);
});

test('membership grant reconciles a pending request before membership can be removed', async (t) => {
  const { db, origin, ownerCookie, addUser, signIn } = await boot(t);
  const requesterId = await addUser('grant-reconcile-requester');
  const requesterCookie = await signIn('grant-reconcile-requester');
  const created = await post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'member',
  }, requesterCookie);
  const invitation = await post(origin, '/auth/invitation/create', {
    ...projectTarget, role: 'reviewer', targetUser: requesterId,
  }, ownerCookie);
  assert.equal(invitation.status, 201);
  assert.equal((await post(origin, `/auth/invitation/${invitation.body.id}/accept`, {}, requesterCookie)).status, 200);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(created.body.id).status, 'resolved');

  db.prepare('DELETE FROM Project_members WHERE Project_id = ? AND member_id = ?').run('p1', requesterId);
  assert.deepEqual((await get(origin, '/auth/access-request?targetEntity=Project&targetId=p1', ownerCookie)).body, []);
  const reopened = await post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'member',
  }, requesterCookie);
  assert.equal(reopened.status, 201);
  assert.notEqual(reopened.body.id, created.body.id);
});

test('an unrelated User map cannot resolve a request for another membership role', async (t) => {
  const { app, db, origin, addUser, signIn } = await boot(t);
  const requesterId = await addUser('unrelated-map-requester');
  const requesterCookie = await signIn('unrelated-map-requester');
  const created = await post(origin, '/auth/access-request/create', {
    ...projectTarget, role: 'member',
  }, requesterCookie);

  const grant = await app.dispatch({
    type: 'Project.watchers.add',
    payload: { owner: 'p1', member: requesterId, role: 'watcher' },
    actionId: 'unrelated-watchers-grant',
    principal: { type: 'user', id: 'owner-id' },
  });
  assert.equal(grant.ok, true);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(created.body.id).status, 'pending');
});

test('listing hides stale membership requests without changing their history', async (t) => {
  const { db, origin, ownerCookie, addUser, signIn } = await boot(t);
  const requesterId = await addUser('stale-list-requester');
  const requesterCookie = await signIn('stale-list-requester');
  const created = await post(origin, '/auth/access-request/create', {
    ...projectTarget, role: 'member',
  }, requesterCookie);
  db.prepare('INSERT INTO Project_members (Project_id, member_id, role) VALUES (?, ?, ?)').run('p1', requesterId, 'reviewer');

  db.exec('PRAGMA query_only = ON');
  const listed = await get(origin, '/auth/access-request?targetEntity=Project&targetId=p1', ownerCookie);
  db.exec('PRAGMA query_only = OFF');
  assert.deepEqual(listed.body, []);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(created.body.id).status, 'pending');
});

test('only current target admins can decide access requests', async (t) => {
  const { origin, addUser, signIn } = await boot(t);
  await addUser('limited-admin');
  await addUser('authorization-requester');
  const requesterCookie = await signIn('authorization-requester');
  const limitedCookie = await signIn('limited-admin');
  const created = await post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'member',
  }, requesterCookie);
  assert.equal((await post(origin, `/auth/access-request/${created.body.id}/approve`, projectTarget, limitedCookie)).status, 403);
  assert.equal((await post(origin, `/auth/access-request/${created.body.id}/decline`, projectTarget, limitedCookie)).status, 403);
});

test('decisions return 404 when the supplied target does not match the request', async (t) => {
  const { db, origin, ownerCookie, addUser, signIn } = await boot(t);
  const requesterId = await addUser('wrong-target-requester');
  const requesterCookie = await signIn('wrong-target-requester');
  db.prepare('INSERT INTO Project (id, title, owner) VALUES (?, ?, ?)').run('p2', 'Project two', 'owner-id');
  const created = await post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p2', role: 'member',
  }, requesterCookie);
  assert.equal(created.status, 201);

  assert.equal((await post(origin, `/auth/access-request/${created.body.id}/approve`, projectTarget, ownerCookie)).status, 404);
  assert.equal((await post(origin, `/auth/access-request/${created.body.id}/decline`, projectTarget, ownerCookie)).status, 404);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(created.body.id).status, 'pending');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM Project_members WHERE Project_id = ? AND member_id = ?').get('p1', requesterId).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM Project_members WHERE Project_id = ? AND member_id = ?').get('p2', requesterId).n, 0);
});

test('approval cannot grant capabilities the approving admin does not hold', async (t) => {
  const { db, origin, addUser, signIn } = await boot(t, {}, true);
  const adminId = await addUser('restricted-admin');
  const requesterId = await addUser('capability-requester');
  db.prepare('INSERT INTO Project_members (Project_id, member_id, role) VALUES (?, ?, ?)').run('p1', adminId, 'reviewer');
  const adminCookie = await signIn('restricted-admin');
  const requesterCookie = await signIn('capability-requester');
  const created = await post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'editor',
  }, requesterCookie);

  assert.equal((await post(origin, `/auth/access-request/${created.body.id}/approve`, projectTarget, adminCookie)).status, 403);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(created.body.id).status, 'pending');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM Project_members WHERE Project_id = ? AND member_id = ?').get('p1', requesterId).n, 0);
});

test('approval rechecks target authority after waiting in the write queue', async (t) => {
  const { app, db, origin, ownerCookie, addUser, signIn } = await boot(t);
  const requesterId = await addUser('queued-authorization-requester');
  const newOwnerId = await addUser('queued-new-owner');
  const requesterCookie = await signIn('queued-authorization-requester');
  const created = await post(origin, '/auth/access-request/create', {
    targetEntity: 'Project', targetId: 'p1', role: 'member',
  }, requesterCookie);

  let release;
  let entered;
  const blocked = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { entered = resolve; });
  const holder = app.writeCoordinator.run(async () => {
    entered();
    await blocked;
  });
  await started;
  const approval = post(origin, `/auth/access-request/${created.body.id}/approve`, projectTarget, ownerCookie);
  db.prepare('UPDATE Project SET owner = ? WHERE id = ?').run(newOwnerId, 'p1');
  release();
  await holder;

  assert.equal((await approval).status, 403);
  assert.equal(db.prepare('SELECT status FROM AccessRequest WHERE id = ?').get(created.body.id).status, 'pending');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM Project_members WHERE Project_id = ? AND member_id = ?').get('p1', requesterId).n, 0);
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

// ---- Adoption ----

// Hashes come from Bun directly, so adoption is tested with a hash Workbench did not write.
const argon2 = (plaintext) => globalThis.Bun.password.hash(plaintext, { algorithm: 'argon2id', memoryCost: 65536, timeCost: 2 });
const DAY = 86_400_000;

async function rawGet(origin, path, headers) {
  const res = await fetch(`${origin}${path}`, { headers });
  return res.status;
}

test('adopted accounts log in with their argon2id hash, which is kept as it was, and keep their profile', async (t) => {
  const { app, db, origin } = await boot(t);
  const hash = await argon2('scope-password-1');
  const profile = { avatar: 'ada.png', colour: '#123456', blocks: [{ id: 'b1' }], locale: 'en-GB' };
  await adoptAuthData(app, {
    users: [{ id: 'u-ada', username: 'ada', password: hash, email: 'ada@example.com', displayName: 'Ada', profile }],
  });

  const login = await post(origin, '/auth/login', { username: 'ada', password: 'scope-password-1' });
  assert.equal(login.status, 201);
  const stored = db.prepare('SELECT password, email, displayName, profile FROM User WHERE id = ?').get('u-ada');
  assert.equal(stored.password, hash, 'the hash is stored unchanged');
  assert.equal(stored.email, 'ada@example.com');
  assert.equal(stored.displayName, 'Ada');
  assert.deepEqual(JSON.parse(stored.profile), profile);
});

test('a live adopted session works as a cookie and as a Bearer token until its stored expiry', async (t) => {
  const { app, db, origin } = await boot(t);
  const live = 'live-session-token-1';
  const expiresAt = Date.now() + DAY;
  await adoptAuthData(app, {
    users: [{ id: 'u-bo', username: 'bo', password: await argon2('bo-password-1') }],
    sessions: [{ tokenHash: digest(live), userId: 'u-bo', createdAt: Date.now(), expiresAt }],
  });

  assert.equal(await rawGet(origin, '/auth/sessions', { cookie: `sid=${live}` }), 200, 'cookie');
  assert.equal(await rawGet(origin, '/auth/sessions', { authorization: `Bearer ${live}` }), 200, 'Bearer');
  assert.equal(db.prepare('SELECT expiresAt FROM Session WHERE token = ?').get(digest(live)).expiresAt, expiresAt);
});

test('an adopted session past its stored expiry is refused', async (t) => {
  const { app, origin } = await boot(t);
  const stale = 'stale-session-token-1';
  await adoptAuthData(app, {
    users: [{ id: 'u-cy', username: 'cy', password: await argon2('cy-password-1') }],
    sessions: [{ tokenHash: digest(stale), userId: 'u-cy', createdAt: Date.now() - 2 * DAY, expiresAt: Date.now() - 1000 }],
  });
  assert.notEqual(await rawGet(origin, '/auth/sessions', { cookie: `sid=${stale}` }), 200);
});

test('an adopted invitation code still redeems, and only its digest is stored', async (t) => {
  const { app, db, origin } = await boot(t);
  await adoptAuthData(app, {
    invitations: [{
      id: 'inv-old', tokenHash: digest('old-code-1'), targetEntity: 'Project', targetId: 'p1', role: 'member',
      maxUses: 5, useCount: 0, expiresAt: null, createdBy: 'owner-id', createdAt: '2026-01-01T00:00:00.000Z',
    }],
  });
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM Invitation').all()).includes('old-code-1'));

  const res = await post(origin, '/auth/register', { username: 'dee', password: 'dee-password-1', inviteCode: 'old-code-1' });
  assert.equal(res.status, 201);
  const member = db.prepare(
    'SELECT role FROM Project_members WHERE Project_id = ? AND member_id = (SELECT id FROM User WHERE username = ?)',
  ).get('p1', 'dee');
  assert.equal(member?.role, 'member');
});

test('app-defined membership roles are adopted, and an undeclared role is refused', async (t) => {
  const { app, db } = await boot(t);
  await adoptAuthData(app, {
    users: [{ id: 'u-ed', username: 'ed', password: await argon2('ed-password-1') }],
    memberships: [{ entity: 'Project', field: 'members', owner: 'p1', userId: 'u-ed', role: 'reviewer' }],
  });
  assert.equal(db.prepare('SELECT role FROM Project_members WHERE member_id = ?').get('u-ed').role, 'reviewer');

  await assert.rejects(
    adoptAuthData(app, { memberships: [{ entity: 'Project', field: 'members', owner: 'p1', userId: 'u-ed', role: 'auditor' }] }),
    (error) => error.status === 400,
  );
});

test('a rerun of the same data changes nothing and reports every record as unchanged', async (t) => {
  const { app, db } = await boot(t);
  const data = {
    users: [{ id: 'u-fay', username: 'fay', password: await argon2('fay-password-1'), email: 'fay@example.com' }],
    sessions: [{ tokenHash: digest('fay-session'), userId: 'u-fay', createdAt: Date.now(), expiresAt: Date.now() + DAY }],
    invitations: [{
      id: 'inv-fay', tokenHash: digest('fay-code'), targetEntity: 'Project', targetId: 'p1', role: 'member',
      createdBy: 'owner-id', createdAt: '2026-01-01T00:00:00.000Z',
    }],
    memberships: [{ entity: 'Project', field: 'members', owner: 'p1', userId: 'u-fay', role: 'member' }],
  };
  const first = await adoptAuthData(app, data);
  assert.deepEqual(first.added, { users: 1, sessions: 1, invitations: 1, memberships: 1, accessRequests: 0 });

  const second = await adoptAuthData(app, data);
  assert.deepEqual(second.added, { users: 0, sessions: 0, invitations: 0, memberships: 0, accessRequests: 0 });
  assert.equal(second.unchanged, 4);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM User WHERE id = ?').get('u-fay').n, 1);
});

test('adoption keeps access request identity and history, and rolls back mismatches', async (t) => {
  const { app, db } = await boot(t);
  const row = {
    id: 'ar-legacy', targetEntity: 'Project', targetId: 'p1', userId: 'u-request', role: 'member',
    status: 'declined', createdAt: '2026-01-01T00:00:00.000Z',
    resolvedAt: '2026-01-02T00:00:00.000Z', resolvedBy: 'owner-id',
  };
  const result = await adoptAuthData(app, {
    users: [{ id: 'u-request', username: 'legacy-requester', password: await argon2('legacy-requester-password') }],
    accessRequests: [row],
  });
  assert.equal(result.added.accessRequests, 1);
  assert.deepEqual({ ...db.prepare('SELECT * FROM AccessRequest WHERE id = ?').get(row.id) }, row);
  assert.equal((await adoptAuthData(app, { accessRequests: [row] })).unchanged, 1);
  await assert.rejects(adoptAuthData(app, { accessRequests: [{ ...row, id: 'ar-invalid', userId: 'missing' }] }), (error) => error.status === 400);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM AccessRequest').get().n, 1);
});

test('adoption resolves a pending request when the same batch grants membership', async (t) => {
  const { app, db } = await boot(t);
  await adoptAuthData(app, {
    users: [{ id: 'u-adopt-member', username: 'adopt-member', password: await argon2('adopt-member-password') }],
    memberships: [{ entity: 'Project', field: 'members', owner: 'p1', userId: 'u-adopt-member', role: 'reviewer' }],
    accessRequests: [{
      id: 'ar-adopt-member', targetEntity: 'Project', targetId: 'p1', userId: 'u-adopt-member', role: 'member',
      status: 'pending', createdAt: '2026-01-01T00:00:00.000Z', resolvedAt: null, resolvedBy: null,
    }],
  });
  const stored = db.prepare('SELECT status, resolvedAt, resolvedBy FROM AccessRequest WHERE id = ?').get('ar-adopt-member');
  assert.deepEqual({ ...stored }, { status: 'resolved', resolvedAt: null, resolvedBy: null });
});

test('adoption accepts and replays neutral resolved history without resolver metadata', async (t) => {
  const { app, db } = await boot(t);
  const row = {
    id: 'ar-resolved', targetEntity: 'Project', targetId: 'p1', userId: 'u-neutral', role: 'member',
    status: 'resolved', createdAt: '2026-01-01T00:00:00.000Z',
  };
  await adoptAuthData(app, {
    users: [{ id: 'u-neutral', username: 'neutral-requester', password: await argon2('neutral-requester-password') }],
    accessRequests: [row],
  });
  const stored = db.prepare('SELECT * FROM AccessRequest WHERE id = ?').get(row.id);
  assert.equal(stored.status, 'resolved');
  assert.equal(stored.resolvedAt, null);
  assert.equal(stored.resolvedBy, null);
  assert.equal((await adoptAuthData(app, { accessRequests: [row] })).unchanged, 1);
  await assert.rejects(
    adoptAuthData(app, { accessRequests: [{ ...row, resolvedAt: '2026-01-02T00:00:00.000Z' }] }),
    (error) => error.status === 400,
  );
});

test('a conflict stops the whole run and writes nothing', async (t) => {
  const { app, db } = await boot(t);
  await adoptAuthData(app, { users: [{ id: 'u-gil', username: 'gil', password: await argon2('gil-password-1') }] });

  await assert.rejects(
    adoptAuthData(app, {
      users: [
        { id: 'u-hal', username: 'hal', password: await argon2('hal-password-1') },
        { id: 'u-gil', username: 'gil', password: await argon2('a-different-password') },
      ],
    }),
    (error) => error.status === 409 && error.conflicts.length === 1,
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM User WHERE id = ?').get('u-hal').n, 0);
});

test('a username held by another account is a conflict', async (t) => {
  const { app } = await boot(t);
  await adoptAuthData(app, { users: [{ id: 'u-ivy', username: 'ivy', password: await argon2('ivy-password-1') }] });
  await assert.rejects(
    adoptAuthData(app, { users: [{ id: 'u-ivy2', username: 'ivy', password: await argon2('ivy-password-2') }] }),
    (error) => error.status === 409,
  );
});

test('a hash Workbench cannot verify is refused before anything is written', async (t) => {
  const { app, db } = await boot(t);
  await assert.rejects(
    adoptAuthData(app, { users: [{ id: 'u-jo', username: 'jo', password: 'plaintext-password' }] }),
    (error) => error.status === 400,
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM User WHERE id = ?').get('u-jo').n, 0);
});

test('a session needs an existing user and a SHA-256 digest as its token', async (t) => {
  const { app } = await boot(t);
  await assert.rejects(
    adoptAuthData(app, { sessions: [{ tokenHash: 'not-a-digest', userId: 'owner-id', createdAt: 1, expiresAt: DAY }] }),
    (error) => error.status === 400,
  );
  await assert.rejects(
    adoptAuthData(app, { sessions: [{ tokenHash: digest('x'), userId: 'nobody', createdAt: 1, expiresAt: DAY }] }),
    (error) => error.status === 400,
  );
});

// ---- Last-holder guard (map keepAtLeast) ----

test('the last holder of a guarded role cannot be demoted or removed', async () => {
  const db = new DatabaseSync(':memory:');
  const Team = entity('Team', {
    name: text(),
    members: map(ref('User'), { role: ['owner', 'member'], default: {}, keepAtLeast: { owner: 1 } }),
  });
  const app = workbench({ db, entities: [Team] });
  await app.prepareSchema();
  const handlers = app.entity(Team).crudHandlers;
  assert.deepEqual(app.entity(Team).fields.members.keepAtLeast, { owner: 1 });

  db.prepare('INSERT INTO Team (id, name) VALUES (?, ?)').run('t1', 'Team one');
  db.prepare('INSERT INTO Team_members (Team_id, member_id, role) VALUES (?, ?, ?)').run('t1', 'u1', 'owner');
  db.prepare('INSERT INTO Team_members (Team_id, member_id, role) VALUES (?, ?, ?)').run('t1', 'u2', 'member');

  assert.throws(
    () => handlers['Team.members.setRole']({ payload: { owner: 't1', member: 'u1', role: 'member' }, db }),
    (error) => error.status === 409,
    'demoting the only owner is refused',
  );
  assert.throws(
    () => handlers['Team.members.remove']({ payload: { owner: 't1', member: 'u1' }, db }),
    (error) => error.status === 409,
    'removing the only owner is refused',
  );
  assert.ok(handlers['Team.members.setRole']({ payload: { owner: 't1', member: 'u2', role: 'owner' }, db }), 'promoting a member is allowed');
  // The handler only returns the event. Its row write happens at projection,
  // so this test applies the promotion the way a committed event would.
  db.prepare('UPDATE Team_members SET role = ? WHERE member_id = ?').run('owner', 'u2');
  assert.ok(handlers['Team.members.setRole']({ payload: { owner: 't1', member: 'u1', role: 'member' }, db }), 'with two owners a demotion is allowed');
  db.prepare('UPDATE Team_members SET role = ? WHERE member_id = ?').run('member', 'u1');
  assert.throws(
    () => handlers['Team.members.remove']({ payload: { owner: 't1', member: 'u2' }, db }),
    (error) => error.status === 409,
    'u2 is now the only owner',
  );
  assert.throws(
    () => handlers['Team.members.remove']({ payload: { owner: 't1', member: 'u2' } }),
    (error) => error.status === 500,
    'without a database the guard fails closed',
  );
});

test('a keepAtLeast floor must name a declared role and be a positive integer', () => {
  assert.throws(() => map(ref('User'), { role: ['owner'], keepAtLeast: { member: 1 } }), /not a declared role/);
  assert.throws(() => map(ref('User'), { role: ['owner'], keepAtLeast: { owner: 0 } }), /positive integer/);
});

// ---- Auth rate limits ----

async function loginAs(origin, username, password, headers = {}) {
  return post(origin, '/auth/login', { username, password }, undefined, headers);
}

test('failed sign-ins for one identity are limited; another identity still gets in', async (t) => {
  const { origin, addUser } = await boot(t, { rateLimit: { maxPerIdentity: 2, maxPerIp: 100, maxPerAccount: 100 } });
  await addUser('hank');
  await addUser('ivo');
  assert.equal((await loginAs(origin, 'hank', 'wrong-password-1')).status, 401);
  assert.equal((await loginAs(origin, 'hank', 'wrong-password-2')).status, 401);
  const refused = await loginAs(origin, 'hank', PASSWORD);
  assert.equal(refused.status, 429, 'the identity is out of attempts, even with the right password');
  assert.match(JSON.stringify(refused.body), /try again in \d+ seconds/);
  assert.equal((await loginAs(origin, 'ivo', PASSWORD)).status, 201, 'another identity is not affected');
});

test('successful sign-ins give their attempt back, so they never use up the limit', async (t) => {
  const { origin, addUser } = await boot(t, { rateLimit: { maxPerIdentity: 2, maxPerIp: 100, maxPerAccount: 100 } });
  await addUser('jo');
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await loginAs(origin, 'jo', PASSWORD)).status, 201, `success ${i + 1}`);
  }
});

test('the per-account window limits one account whatever the caller', async (t) => {
  const { origin, addUser } = await boot(t, { rateLimit: { maxPerAccount: 2, maxPerIp: 100, maxPerIdentity: 100 } });
  await addUser('kai');
  assert.equal((await loginAs(origin, 'kai', 'wrong-password-1')).status, 401);
  assert.equal((await loginAs(origin, 'kai', 'wrong-password-2')).status, 401);
  assert.equal((await loginAs(origin, 'kai', PASSWORD)).status, 429);
});

test('without trusted proxy hops the forwarded address is ignored; with one hop it is used', async (t) => {
  const ignored = await boot(t, { rateLimit: { maxPerIp: 1, maxPerIdentity: 100, maxPerAccount: 100 } });
  assert.equal((await loginAs(ignored.origin, 'ghost-1', 'x-password-1', { 'x-forwarded-for': '203.0.113.1' })).status, 401);
  assert.equal(
    (await loginAs(ignored.origin, 'ghost-2', 'x-password-2', { 'x-forwarded-for': '203.0.113.2' })).status,
    429,
    'a new forwarded address does not get a fresh budget',
  );

  const trusted = await boot(t, { rateLimit: { maxPerIp: 1, maxPerIdentity: 100, maxPerAccount: 100, trustedProxyHops: 1 } });
  assert.equal((await loginAs(trusted.origin, 'ghost-3', 'x-password-3', { 'x-forwarded-for': '203.0.113.3' })).status, 401);
  assert.equal(
    (await loginAs(trusted.origin, 'ghost-4', 'x-password-4', { 'x-forwarded-for': '203.0.113.4' })).status,
    401,
    'one trusted hop: each forwarded client has its own budget',
  );
});

test('a renamed session cookie is set, resumed and cleared; the sid cookie is ignored', async (t) => {
  const { origin } = await boot(t, { openRegistration: true, cookieName: 'scope_session' });
  const registered = await post(origin, '/auth/register', { username: 'cy', password: PASSWORD });
  assert.equal(registered.status, 201);
  assert.match(registered.setCookie, /^scope_session=/, 'register sets the renamed cookie');

  const login = await post(origin, '/auth/login', { username: 'cy', password: PASSWORD });
  assert.equal(login.status, 201);
  assert.match(login.setCookie, /^scope_session=/, 'login sets the renamed cookie');
  const cookie = login.setCookie.split(';')[0];
  const token = cookie.slice('scope_session='.length);

  assert.equal(await rawGet(origin, '/auth/me', { cookie }), 200, 'the renamed cookie resumes the session');
  assert.equal(await rawGet(origin, '/auth/me', { cookie: `sid=${token}` }), 401, 'the default sid cookie is ignored');
  assert.equal(await rawGet(origin, '/auth/me', { authorization: `Bearer ${token}` }), 200, 'Bearer still works');

  const out = await post(origin, '/auth/logout', {}, cookie);
  assert.equal(out.status, 204);
  assert.match(out.setCookie, /^scope_session=;/, 'logout clears the renamed cookie');
  assert.match(out.setCookie, /Max-Age=0/);
  assert.equal(await rawGet(origin, '/auth/me', { cookie }), 401, 'the cleared session no longer resumes');
});

test('an invalid session cookie name is refused when auth is set up', () => {
  for (const cookieName of ['', 'has space', 'semi;colon', 'equals=sign', 'comma,name', 'quote"d', 42, null]) {
    const app = workbench({ db: new DatabaseSync(':memory:') });
    assert.throws(() => app.auth({ cookieName }), TypeError, `cookieName ${JSON.stringify(cookieName)}`);
  }
  const app = workbench({ db: new DatabaseSync(':memory:') });
  assert.equal(app.auth({ cookieName: 'scope_session' }), app, 'a valid name is accepted');
});

test('includeTokenInResponse returns a token from login and register that works as a Bearer token', async (t) => {
  const { origin } = await boot(t, { openRegistration: true, includeTokenInResponse: true });
  const registered = await post(origin, '/auth/register', { username: 'dee', password: PASSWORD });
  assert.equal(registered.status, 201);
  assert.ok(registered.setCookie, 'the cookie is still set');
  assert.equal(await rawGet(origin, '/auth/me', { authorization: `Bearer ${registered.body.token}` }), 200, 'register token');

  const login = await post(origin, '/auth/login', { username: 'dee', password: PASSWORD });
  assert.equal(login.status, 201);
  assert.deepEqual(Object.keys(login.body).sort(), ['token', 'user']);
  assert.equal(await rawGet(origin, '/auth/me', { authorization: `Bearer ${login.body.token}` }), 200, 'login token');
});

test('by default the token stays out of login and register JSON', async (t) => {
  const { origin } = await boot(t, { openRegistration: true });
  const registered = await post(origin, '/auth/register', { username: 'eve', password: PASSWORD });
  assert.equal(registered.status, 201);
  assert.equal('token' in registered.body, false);

  const login = await post(origin, '/auth/login', { username: 'eve', password: PASSWORD });
  assert.deepEqual(Object.keys(login.body), ['user']);
});

test('onBeforeRegister refuses an operator email with no User, no Session, and no invitation used', async (t) => {
  const seen = [];
  const { db, origin, ownerCookie, userCount } = await boot(t, {
    openRegistration: true,
    onBeforeRegister(attempt) {
      seen.push(attempt);
      if (attempt.email === 'boss@example.com') {
        throw Object.assign(new Error('operators sign in through the console'), { status: 403 });
      }
    },
  });
  const invite = await linkInvite(origin, ownerCookie);
  assert.equal(invite.status, 201);
  const code = invite.body.token;
  const sessionCount = () => db.prepare('SELECT COUNT(*) AS n FROM Session').get().n;
  const sessionsBefore = sessionCount();

  const refused = await post(origin, '/auth/register', {
    username: 'boss', password: PASSWORD, email: ' Boss@Example.com ', inviteCode: code,
  });
  assert.equal(refused.status, 403);
  assert.match(JSON.stringify(refused.body), /operators sign in through the console/, 'the message reaches the client');
  assert.equal(refused.setCookie, null, 'no session cookie');
  assert.equal(userCount('boss'), 0, 'no User row');
  assert.equal(sessionCount(), sessionsBefore, 'no Session row');
  assert.deepEqual(seen[0], { username: 'boss', email: 'boss@example.com', invitation: code }, 'the hook sees the stored email');

  const next = await post(origin, '/auth/register', {
    username: 'ann', password: PASSWORD, email: 'ann@example.com', inviteCode: code,
  });
  assert.equal(next.status, 201, 'the same invitation still redeems for someone the hook allows');
});

test('onBeforeRegister: a plain error refuses with 403 and sends only its message, never a stack', async (t) => {
  const { origin, userCount } = await boot(t, {
    openRegistration: true,
    onBeforeRegister({ username }) {
      if (username === 'plain') throw new Error('not allowed here');
      if (username === 'reserved') throw Object.assign(new Error('name reserved'), { status: 409 });
    },
  });
  const plain = await post(origin, '/auth/register', { username: 'plain', password: PASSWORD });
  assert.equal(plain.status, 403, 'an error with no status defaults to 403');
  assert.match(JSON.stringify(plain.body), /not allowed here/, 'the message reaches the client');
  assert.doesNotMatch(JSON.stringify(plain.body), /stack|\.ts:\d/, 'no stack trace in the body');

  const reserved = await post(origin, '/auth/register', { username: 'reserved', password: PASSWORD });
  assert.equal(reserved.status, 409, 'a custom status is kept');
  assert.equal(userCount('plain') + userCount('reserved'), 0);
});
