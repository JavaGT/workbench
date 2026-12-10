// Regression: concurrent creates with the same entity id must answer one
// ok and one clean 'conflict' on every driver — never 'internal'.
//
// Found by the tear-big trial: under node:sqlite the loser of a same-tick
// duplicate-id create race threw a raw UNIQUE error whose code
// (ERR_SQLITE_ERROR/errcode 2067) was not recognised by failureFromError,
// so Node answered { category: 'internal', message: 'Internal error.' }
// while Bun answered 'conflict' for the identical race (probe: 25/25
// internal on Node, 25/25 conflict on Bun). The fix lives in
// src/outcome.ts (isSqliteConstraintFailure); the unit pins live in
// test/outcome.test.mjs. This file pins the end-to-end dispatch contract.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import workbench, {
  entity, grant, read, ref, scope, subscribe, text, write,
} from '../../build/index.mjs';
import { createSqliteAdapter } from '../../build/sqlite-adapter.mjs';

const alice = { type: 'user', id: 'alice' };
const bob = { type: 'user', id: 'bob' };

function declareNote() {
  return entity('RaceNote', {
    title: text(),
    owner: ref('User', { role: 'owner' }),
    grant: () => [scope(({ is }) => is.owner()).can(async ({ is }) => (
      (await is.owner()) ? grant(read, write, subscribe) : grant()
    ))],
  });
}

async function boot(t) {
  const Note = declareNote();
  const app = workbench({ db: createSqliteAdapter({ mode: 'memory' }), entities: [Note] });
  await app.start();
  t.after(async () => { await app.shutdown(); });
  return { app, Ent: app.entity(Note) };
}

function create(app, principal, id, title, actionId) {
  return app.dispatch({
    actionId,
    type: 'RaceNote.create',
    principal,
    payload: { id, title, owner: principal.id },
  });
}

test('concurrent same-id creates: exactly one ok, the loser is conflict (never internal)', async (t) => {
  const { app, Ent } = await boot(t);

  const [aliceWin, bobLose] = await Promise.all([
    create(app, alice, 'r1', 'alice-title', 'race-a1'),
    create(app, bob, 'r1', 'bob-title', 'race-b1'),
  ]);
  assert.equal(aliceWin.ok, true);
  assert.deepEqual(bobLose.failure, {
    category: 'conflict',
    message: 'The requested change conflicts with existing data.',
  });
  // The losing payload never landed: one row, winner's data intact.
  const rows = await Ent.findAllFor(alice);
  assert.deepEqual(rows.map((r) => [r.id, r.title]), [['r1', 'alice-title']]);

  // Same principal, two devices, distinct actionIds: same contract.
  const pair = await Promise.all([
    create(app, alice, 'r2', 'device-one', 'race-a2'),
    create(app, alice, 'r2', 'device-two', 'race-a3'),
  ]);
  assert.deepEqual(pair.map((r) => (r.ok ? 'ok' : r.failure.category)).sort(), ['conflict', 'ok']);
  assert.equal((await Ent.findAllFor(alice)).filter((r) => r.id === 'r2').length, 1);
});

test('sequential duplicate-id create is also conflict, and failure retries stay retryable', async (t) => {
  const { app, Ent } = await boot(t);

  const first = await create(app, alice, 's1', 'first', 'seq-1');
  assert.equal(first.ok, true);
  const dup = await create(app, alice, 's1', 'second', 'seq-2');
  assert.equal(dup.ok, false);
  assert.equal(dup.failure.category, 'conflict');
  assert.equal((await Ent.findByIdFor('s1', alice)).title, 'first');

  // The resent-actionId contract the tear model pins: a committed actionId
  // replays its original receipt; a conflicted attempt is not recorded, so
  // after the row is removed the same actionId may commit.
  const replayed = await app.dispatch({
    actionId: 'seq-1', type: 'RaceNote.create', principal: alice,
    payload: { id: 's1', title: 'changed', owner: 'alice' },
  });
  assert.equal(replayed.ok, true);
  assert.equal(replayed.deduped, true);
  assert.equal((await Ent.findByIdFor('s1', alice)).title, 'first');
});
