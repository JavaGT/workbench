import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { createAuthIdentityApi } from '../build/auth/identity-runtime.mjs';
import { hashPasswordAsync } from '../build/password-hash.mjs';

async function seeded() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE User (id TEXT PRIMARY KEY, username TEXT, password TEXT, email TEXT, displayName TEXT, name TEXT, image TEXT, phone TEXT, bio TEXT, profile TEXT);
    CREATE TABLE Session (id TEXT PRIMARY KEY, token TEXT, principalType TEXT, principalId TEXT, createdAt INTEGER, expiresAt INTEGER);
    CREATE TABLE app_profile (id TEXT PRIMARY KEY)`);
  const identity = createAuthIdentityApi(db);
  const passwordHash = await hashPasswordAsync('password123');
  identity.writes.createAccount({ id: 'acct-1', username: 'one@example.com', passwordHash });
  return { db, identity, passwordHash };
}

const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('an account is written with the caller\'s id and rolls back with the caller\'s transaction', async () => {
  const { db, identity, passwordHash } = await seeded();
  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO app_profile (id) VALUES (?)').run('acct-2');
  identity.writes.createAccount({ id: 'acct-2', username: 'two@example.com', passwordHash });
  db.exec('ROLLBACK');
  assert.equal(identity.findAccount('acct-2'), null);
  assert.equal(count(db, 'app_profile'), 0);
  assert.equal(identity.findAccount('acct-1').username, 'one@example.com');
});

test('a taken id or username, and an unreadable hash, write nothing', async () => {
  const { db, identity, passwordHash } = await seeded();
  assert.throws(() => identity.writes.createAccount({ id: 'acct-1', username: 'other@example.com', passwordHash }), /already exists/);
  assert.throws(() => identity.writes.createAccount({ id: 'acct-2', username: 'one@example.com', passwordHash }), /already exists/);
  assert.throws(() => identity.writes.createAccount({ id: 'acct-3', username: 'three@example.com', passwordHash: 'plaintext' }), /format/);
  assert.throws(() => identity.writes.setPasswordHash('acct-1', 'plaintext'), /format/);
  assert.equal(count(db, 'User'), 1);
});

test('verifyPassword accepts only the account\'s own password', async () => {
  const { identity } = await seeded();
  assert.equal(await identity.verifyPassword('acct-1', 'password123'), true);
  assert.equal(await identity.verifyPassword('acct-1', 'password124'), false);
  assert.equal(await identity.verifyPassword('missing', 'password123'), false);
  assert.equal(await identity.verifyPassword(null, 'password123'), false);
});

test('a session resolves with its expiry and extends only while live and only later', async () => {
  const { db, identity } = await seeded();
  const now = Date.now();
  const session = identity.writes.createSession('acct-1', { expiresAt: now + 1000 });
  assert.notEqual(db.prepare('SELECT token FROM Session WHERE id = ?').get(session.id).token, session.token);
  assert.equal(identity.resolveSession(session.token).expiresAt, now + 1000);

  assert.equal(identity.writes.extendSession(session.id, now + 500), false);
  assert.equal(identity.writes.extendSession(session.id, now + 9000), true);
  assert.equal(identity.resolveSession(session.token).expiresAt, now + 9000);
  assert.equal(identity.writes.extendSession(session.id, now + 20_000, now + 10_000), false);
  assert.equal(identity.resolveSession(session.token, now + 10_000).status, 'expired');
  assert.equal(identity.writes.extendSession('missing', now + 9000), false);
  assert.throws(() => identity.writes.createSession('acct-1', { expiresAt: now - 1 }), /future/);
  assert.throws(() => identity.writes.createSession('missing', { expiresAt: now + 1000 }), /unknown account/);
});

test('ending, revoking and deleting remove sessions', async () => {
  const { db, identity } = await seeded();
  const open = () => identity.writes.createSession('acct-1', { expiresAt: Date.now() + 60_000 });
  const first = open();
  const second = open();
  const third = open();
  assert.equal(identity.writes.endSession(first.token), true);
  assert.equal(identity.writes.endSession(first.token), false);
  assert.equal(identity.writes.revokeSessions('acct-1', { exceptSessionId: second.id }), 1);
  assert.equal(identity.resolveSession(second.token).status, 'active');
  assert.equal(identity.resolveSession(third.token).status, 'unknown');
  assert.equal(identity.writes.deleteAccount('acct-1'), true);
  assert.equal(identity.writes.deleteAccount('acct-1'), false);
  assert.equal(count(db, 'Session'), 0);
  assert.equal(count(db, 'User'), 0);
});
