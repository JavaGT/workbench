// Issue #477: `ephemeral(cells, { ttlMs })` entries expire without a heartbeat
// and subscribers are told through the ordinary ephemeral delivery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import workbench, {
  entity, ephemeral, everyone, grant, read, ref, scope, subscribe, text, write,
} from '../build/index.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALICE = { type: 'user', id: 'alice' };
const TTL = 300;

const Canvas = entity('Canvas', {
  title: text(),
  presence: ephemeral({ cursor: true }, { ttlMs: TTL }),
  stroke: ephemeral({ points: true }),
  owner: ref('User', { role: 'owner', readonly: true }),
  grant: () => [scope(() => everyone()).can(async () => grant(read, write, subscribe))],
});

async function boot(t, db = new DatabaseSync(':memory:')) {
  const app = workbench({ db, entities: [Canvas] });
  app.listen(0);
  await app.ready;
  t.after(() => app.shutdown());
  const set = async (field, cells) => {
    const result = await app.dispatch({
      actionId: crypto.randomUUID(), type: `Canvas.${field}.set`,
      payload: { owner: 'c1', client: 'alice', cells }, principal: ALICE,
    });
    assert.equal(result.ok, true, JSON.stringify(result));
  };
  const entries = (field) => db.prepare(`SELECT cells FROM Canvas_${field}`).all().map((r) => JSON.parse(r.cells));
  const events = () => db.prepare("SELECT eventData FROM _Log WHERE eventType = 'Canvas.presence.set' ORDER BY seq")
    .all().map((r) => JSON.parse(r.eventData).cells);
  return { app, db, set, entries, events };
}

test('a silent entry expires once; heartbeats keep it; fields without ttlMs stay', async (t) => {
  const { set, entries, events } = await boot(t);
  await set('presence', { cursor: 1 });
  await set('stroke', { points: 1 });
  for (let i = 0; i < 3; i += 1) {
    await sleep(TTL / 2);
    await set('presence', { cursor: 1 });
  }
  assert.equal(entries('presence').length, 1, 'heartbeats past the ttl keep the entry');

  await sleep(TTL * 2);
  assert.deepEqual(entries('presence'), []);
  assert.deepEqual(events().at(-1), {});
  assert.equal(events().length, 5, 'exactly one expiry event');
  assert.equal(entries('stroke').length, 1);
});

test('an empty set leaves at once with no later expiry event', async (t) => {
  const { set, entries, events } = await boot(t);
  await set('presence', { cursor: 1 });
  await set('presence', {});
  assert.deepEqual(entries('presence'), []);
  await sleep(TTL * 2);
  assert.equal(events().length, 2);
});

test('an entry stored before a restart expires after the new process boots', async (t) => {
  const first = await boot(t);
  await first.set('presence', { cursor: 1 });
  await first.app.shutdown();
  const second = await boot(t, first.db);
  assert.equal(second.entries('presence').length, 1);
  await sleep(TTL * 2);
  assert.deepEqual(second.entries('presence'), []);
});

test('ttlMs must be a positive whole number', () => {
  for (const ttlMs of [0, -1, 1.5, Infinity]) assert.throws(() => ephemeral({}, { ttlMs }), /ttlMs/);
});
