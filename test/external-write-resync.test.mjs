// The external-write witness, wired: a second connection's commit must reach a
// live subscriber as a resync.
//
// The unit suite (external-write-witness.test.mjs) pins the oracle and the blob
// reaper suite pins the clock-registration pattern; this covers the glue, which
// is the only place the two meet. It has to be a file-backed database — a second
// connection to `:memory:` sees nothing — which is also exactly the shape of the
// problem a maintenance script creates.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import workbench, { entity } from '../build/internal.mjs';
import { text, ref, scope, grant, read, subscribe } from '../build/index.mjs';
import { principal } from '../build/principal.mjs';

const alice = principal({ type: 'user', id: 'alice' });

function note() {
  return entity('Note', {
    body: text(),
    owner: ref('User', { role: 'owner', readonly: true }),
    grant: () => [scope(({ is }) => is.owner()).can(() => grant(read, subscribe))],
  });
}

async function harness(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'workbench-external-write-'));
  const file = path.join(directory, 'app.db');
  const db = new DatabaseSync(file);
  // The second connection IS the maintenance script: its own handle, its own
  // writes, no framework involvement.
  const foreign = new DatabaseSync(file);
  const registrations = [];
  const app = workbench({ db });
  app.mount('/notes', note());
  await app.ddl();
  const add = app.clock.add.bind(app.clock);
  app.clock.add = (registration) => {
    registrations.push(registration);
    return add(registration);
  };
  app.attachLiveDelivery({ principalOf: () => alice });
  app.listen(0, { principalOf: () => alice });
  await app.ready;
  t.after(async () => {
    await app.shutdown();
    foreign.close();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  db.prepare("INSERT INTO Note (id, body, owner) VALUES ('n1', 'seed', 'alice')").run();
  return { app, db, foreign, registrations };
}

function settle(ms = 60) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('a commit by another connection reaches a subscriber as a resync', async (t) => {
  const { app, foreign, registrations } = await harness(t);
  const witness = registrations.find((registration) => registration.name === 'external-write-witness');
  assert.ok(witness, 'the delivery lane registers the witness interval');

  const batches = [];
  const controller = new AbortController();
  t.after(() => controller.abort());
  const activation = await app.delivery.test.subscribe({
    principal: alice,
    scope: 'Note:n1',
    signal: controller.signal,
    deliver: (batch) => { batches.push(...batch); },
  });
  await activation.activate();
  batches.length = 0;

  // Sampling with no external commit is silent: the framework's own state is
  // already on the stream.
  witness.fn();
  await settle();
  assert.deepEqual(batches, [], 'no resync without an external commit');

  foreign.prepare("UPDATE Note SET body = 'changed outside the framework' WHERE id = 'n1'").run();
  witness.fn();
  await settle();

  const resync = batches.find((envelope) => envelope?.type === 'resync');
  assert.ok(resync, 'the subscriber is told to re-bootstrap');
  assert.equal(resync.reason, 'external-write');
  assert.equal(resync.entity, 'Note');
  assert.equal(resync.id, 'n1');
});

test('one external commit produces one resync, not one per sample', async (t) => {
  const { app, foreign, registrations } = await harness(t);
  const witness = registrations.find((registration) => registration.name === 'external-write-witness');
  assert.ok(witness);

  const batches = [];
  const controller = new AbortController();
  t.after(() => controller.abort());
  const activation = await app.delivery.test.subscribe({
    principal: alice,
    scope: 'Note:n1',
    signal: controller.signal,
    deliver: (batch) => { batches.push(...batch); },
  });
  await activation.activate();
  batches.length = 0;

  foreign.prepare("INSERT INTO Note (id, body, owner) VALUES ('n2', 'added outside', 'alice')").run();
  // Three samples in a row: the database's generation moved once, so only the
  // first may speak. A per-sample resync would storm every subscriber at the
  // poll interval.
  for (let index = 0; index < 3; index += 1) {
    witness.fn();
    await settle(20);
  }

  const resyncs = batches.filter((envelope) => envelope?.type === 'resync');
  assert.equal(resyncs.length, 1, 'one resync for the one subscription, not one per sample');
  assert.equal(resyncs[0].reason, 'external-write');
  assert.equal(resyncs[0].id, 'n1');
});
