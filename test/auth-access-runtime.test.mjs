import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { createAuthAccessApi } from '../build/auth/access-runtime.mjs';
import { entity, map, ref, text } from '../build/index.mjs';

const Team = entity('Team', {
  name: text(),
  members: map(ref('User'), { role: ['lead', 'member'], keepAtLeast: { lead: 1 } }),
});

const AT = '2026-01-01T00:00:00.000Z';

function seeded() {
  const db = new DatabaseSync(':memory:');
  const access = createAuthAccessApi(db, Team, 'members');
  access.prepare();
  access.prepare();
  db.exec('CREATE TABLE app_note (id TEXT PRIMARY KEY)');
  access.writes.grant('t1', 'ann', 'lead');
  return { db, access };
}

const invite = (id, extra = {}) => ({
  id, tokenHash: `hash-${id}`, targetId: 't1', role: 'member', createdBy: 'ann', createdAt: AT, maxUses: 1, expiresAt: 1000, ...extra,
});

test('writes roll back with the caller\'s transaction', () => {
  const { db, access } = seeded();
  access.writes.createInvitation(invite('i1'));
  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO app_note (id) VALUES (?)').run('n1');
  assert.equal(access.writes.useInvitation('i1', 0), true);
  access.writes.grant('t1', 'bo', 'member');
  db.exec('ROLLBACK');
  assert.equal(access.roleOf('t1', 'bo'), null);
  assert.equal(access.findInvitation('hash-i1').useCount, 0);
});

test('the last lead cannot be demoted or removed, but the whole target can', () => {
  const { access } = seeded();
  assert.throws(() => access.writes.grant('t1', 'ann', 'member'), { status: 409 });
  assert.throws(() => access.writes.revoke('t1', 'ann'), { status: 409 });
  access.writes.grant('t1', 'bo', 'lead');
  assert.equal(access.writes.revoke('t1', 'ann'), true);
  assert.deepEqual({ ...access.members('t1')[0] }, { userId: 'bo', role: 'lead' });
  access.writes.removeTarget('t1');
  assert.deepEqual(access.members('t1'), []);
});

test('undeclared roles are refused', () => {
  const { access } = seeded();
  assert.throws(() => access.writes.grant('t1', 'bo', 'admin'), { status: 400 });
  assert.throws(() => access.writes.createInvitation(invite('i1', { role: 'admin' })), { status: 400 });
  assert.throws(() => access.writes.createRequest({ targetId: 't1', userId: 'bo', role: 'admin', createdAt: AT }), { status: 400 });
});

test('an invitation is spent once and never after it expires', () => {
  const { access } = seeded();
  access.writes.createInvitation(invite('i1'));
  access.writes.createInvitation(invite('i2'));
  assert.equal(access.writes.useInvitation('i1', 0), true);
  assert.equal(access.writes.useInvitation('i1', 0), false);
  assert.equal(access.writes.useInvitation('i2', 1000), false);
});

test('one pending request per user, resolved by a grant and decided once', () => {
  const { access } = seeded();
  const first = access.writes.createRequest({ targetId: 't1', userId: 'bo', role: 'member', createdAt: AT });
  const again = access.writes.createRequest({ targetId: 't1', userId: 'bo', role: 'member', createdAt: AT });
  assert.equal(again.id, first.id);
  access.writes.grant('t1', 'bo', 'member');
  assert.equal(access.findRequest(first.id).status, 'resolved');
  assert.equal(access.writes.settleRequest(first.id, { status: 'approved', resolvedBy: 'ann' }), false);
});

test('removing a user drops their memberships, invitations and requests', () => {
  const { access } = seeded();
  access.writes.grant('t1', 'bo', 'lead');
  access.writes.createInvitation(invite('i1'));
  access.writes.createRequest({ targetId: 't2', userId: 'ann', role: 'member', createdAt: AT });
  access.writes.removeUser('ann');
  assert.deepEqual(access.targetsOf('ann'), []);
  assert.equal(access.findInvitation('hash-i1'), null);
  assert.deepEqual(access.requests('t2'), []);
});
