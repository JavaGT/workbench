import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createAuthIdentityApi } from '../build/auth/identity-runtime.mjs';
import workbench, { Invitation, entity, map, membership, read, ref, text } from '../build/index.mjs';
import { createInvitationApi } from '../build/auth/invitation.mjs';
import { principal } from '../build/principal.mjs';
import { hashSessionToken } from '../build/auth/session.mjs';
import { hashPasswordAsync } from '../build/field-strategy.mjs';

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE User (id TEXT PRIMARY KEY, username TEXT, password TEXT, email TEXT, displayName TEXT, name TEXT, image TEXT, phone TEXT, bio TEXT, profile TEXT);
    CREATE TABLE Session (id TEXT PRIMARY KEY, token TEXT, principalType TEXT, principalId TEXT, createdAt TEXT, expiresAt INTEGER);
  `);
  db.prepare('INSERT INTO User VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('u1', 'one', 'legacy-password-hash', null, null, null, null, null, null, null);
  db.prepare('INSERT INTO User VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('u2', 'two', 'legacy-password-hash', null, null, null, null, null, null, null);
  db.prepare('INSERT INTO Session VALUES (?, ?, ?, ?, ?, ?)').run('s1', hashSessionToken('live'), 'user', 'u1', 'now', 5000);
  db.prepare('INSERT INTO Session VALUES (?, ?, ?, ?, ?, ?)').run('s2', hashSessionToken('old'), 'user', 'u1', 'then', 1000);
  db.prepare('INSERT INTO Session VALUES (?, ?, ?, ?, ?, ?)').run('s3', hashSessionToken('other'), 'user', 'u2', 'now', 5000);
  return db;
}

function databaseWithStatus() {
  const db = database();
  db.exec('ALTER TABLE Session ADD COLUMN status TEXT');
  db.prepare('UPDATE Session SET status = ? WHERE id = ?').run('revoked', 's1');
  db.prepare('UPDATE Session SET status = ? WHERE id = ?').run('revoked', 's2');
  db.prepare('UPDATE Session SET status = ? WHERE id = ?').run('disabled', 's3');
  db.prepare('INSERT INTO Session (id, token, principalType, principalId, createdAt, expiresAt, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('s4', hashSessionToken('active'), 'user', 'u1', 'later', 5000, 'active');
  db.prepare('INSERT INTO Session (id, token, principalType, principalId, createdAt, expiresAt, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('s5', hashSessionToken('null-status'), 'user', 'u1', 'latest', 5000, null);
  return db;
}

test('trusted identity API hides secrets and distinguishes session expiry from unknown tokens', async () => {
  const db = database();
  db.prepare('UPDATE User SET password = ? WHERE id = ?').run(await hashPasswordAsync('current-password'), 'u1');
  const api = createAuthIdentityApi(db);
  assert.deepEqual({ ...api.findAccount('u1') }, { id: 'u1', username: 'one', email: null, displayName: null, name: null, image: null, phone: null, bio: null, profile: null });
  assert.equal(JSON.stringify(api.findAccount('u1')).includes('password'), false);
  assert.equal(api.resolveSession('live', 2000).status, 'active');
  assert.equal(api.resolveSession('old', 2000).status, 'expired');
  assert.equal(api.resolveSession('missing', 2000).status, 'unknown');
  assert.deepEqual(api.listSessions('u1', 2000).map((session) => session.id), ['s1']);
  assert.equal(await api.revokeSession('u2', 's1'), false);
  assert.equal(await api.revokeSession('u1', 's1'), true);
  assert.equal(api.resolveSession('live', 2000).status, 'unknown');
  assert.equal(api.resolveSession('old', 2000).status, 'expired');
  assert.equal(await api.changePassword('u1', 'wrong-password', 'replacement-password'), false);
  assert.equal(await api.changePassword('u1', 'current-password', 'replacement-password'), true);
  assert.equal(api.listSessions('u1', 2000).length, 0);
  const restartedApi = createAuthIdentityApi(db);
  assert.equal(restartedApi.resolveSession('other', 2000).status, 'active');
  assert.equal(restartedApi.resolveSession('live', 2000).status, 'unknown');
  assert.equal(await api.updateProfile('u2', { displayName: 'Two' }).then((row) => row?.displayName), 'Two');
  assert.equal(await api.updateProfile('u2', { password: 'leak' }).then(() => false, () => true), true);
  assert.equal(await api.deleteAccount('u2'), true);
  assert.equal(api.findAccount('u2'), null);
  db.close();
});

test('status-bearing sessions fail closed while null status stays compatible', () => {
  const db = databaseWithStatus();
  const api = createAuthIdentityApi(db);
  assert.equal(api.resolveSession('live', 2000).status, 'unknown');
  assert.equal(api.resolveSession('other', 2000).status, 'unknown');
  assert.equal(api.resolveSession('active', 2000).status, 'active');
  assert.equal(api.resolveSession('null-status', 2000).status, 'active');
  assert.deepEqual(api.listSessions('u1', 2000).map((session) => session.id), ['s5', 's4']);

  db.prepare('UPDATE Session SET status = ? WHERE id = ?').run('corrupt', 's4');
  assert.equal(api.resolveSession('active', 2000).status, 'unknown');
  assert.deepEqual(api.listSessions('u1', 2000).map((session) => session.id), ['s5']);

  db.prepare('UPDATE Session SET status = ?, principalType = ? WHERE id = ?').run('active', 'corrupt', 's4');
  assert.equal(api.resolveSession('active', 2000).status, 'unknown');
  db.close();
});

test('project invitation list and revoke stay inside the caller project authority', async () => {
  const Project = entity('IdentityRuntimeProject', {
    title: text(),
    owner: ref('User', { role: 'owner', readonly: true }),
    members: map(ref('User'), { role: ['member'] }),
    grant: () => [],
  });
  membership(Project, { member: { can: [read] } });
  const db = new DatabaseSync(':memory:');
  const app = workbench({ db, entities: [Project] });
  await app.prepareSchema();
  app.entity(Project).insert({ id: 'p1', title: 'One', owner: 'owner-1' });
  app.entity(Project).insert({ id: 'p2', title: 'Two', owner: 'owner-2' });
  app.listen(0);
  await app.ready;
  app.httpServer.unref();
  const api = createInvitationApi({ Invitation: app.entity(Invitation) });
  const owner = principal({ type: 'user', id: 'owner-1' });
  const other = principal({ type: 'user', id: 'owner-2' });
  const invitation = await api.createInvitation({
    targetEntity: Project.name, targetId: 'p1', role: 'member', principal: owner,
  });
  const listed = await api.listProjectInvitations({ targetEntity: Project.name, targetId: 'p1', principal: owner });
  assert.deepEqual(listed.map((row) => row.id), [invitation.id]);
  assert.equal(Object.hasOwn(listed[0], 'tokenHash'), false);
  await assert.rejects(
    api.listProjectInvitations({ targetEntity: Project.name, targetId: 'p1', principal: other }),
    (error) => error.status === 404,
  );
  await assert.rejects(
    api.revokeProjectInvitation({ id: invitation.id, targetEntity: Project.name, targetId: 'p1', principal: other }),
    (error) => error.status === 404,
  );
  await assert.rejects(
    api.listProjectInvitations({ targetEntity: Project.name, targetId: 'p2', principal: owner }),
    (error) => error.status === 404,
  );
  assert.equal(await api.revokeProjectInvitation({ id: invitation.id, targetEntity: Project.name, targetId: 'p1', principal: owner }), true);
  assert.equal((await api.listProjectInvitations({ targetEntity: Project.name, targetId: 'p1', principal: owner })).length, 0);
  app.httpServer.close();
  db.close();
});
