// Law test for the client live change stream.
//
// A real workbench server takes a seeded random history of creates, updates,
// removes, optimistic store actions, and actions the server rejects. It checks
// two laws after EVERY change:
//   (1) Each delivered change is valid for the subscriber's state. Update and
//       remove need a present id, and a remove ends that id's feed. The observer
//       is a strict subscriber: it never upserts.
//   (2) Replaying the delivered changes from a baseline equals a direct server read.
//
// Per-id feeds have no insert events. A subscriber can only attach to a row that
// already exists. So each new row is created, read back from the server, and only
// then subscribed. Its snapshot joins the replay baseline. A removed id is never
// reused; every new row gets a fresh id.
//
// Two channels are used. `storeChannel` feeds the createLiveStore under test.
// `observerChannel` is a second connection that only records raw delivered
// events, because a channel allows one subscription per entity id.
//
// Reproduce a failing run with LIVE_LAWS_SEED=<seed> (the seed is in the error).
// LIVE_LAWS_STEPS sets the history length (default 60).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import workbench, { entity, everyone, grant, number, principal, read, scope, subscribe, write } from '../build/index.mjs';
import { createLiveStore, LiveChannel } from '../public/workbench-client.mjs';

const SEED = Number(process.env.LIVE_LAWS_SEED ?? 20261228);
const STEPS = Number(process.env.LIVE_LAWS_STEPS ?? 60);
const owner = principal({ type: 'user', id: 'alice' });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await sleep(20);
  }
  throw new Error('timed out waiting for the client to settle');
}

// Small seeded PRNG (mulberry32), so one seed always gives one history.
function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The strict subscriber's rule. It throws on an invalid change and never upserts.
// `state` is a Map from id to row. Returns nothing; it mutates `state`.
export function applyStrictChange(state, change) {
  const { verb, id, data } = change;
  if (verb === 'created') {
    if (state.has(id)) throw new Error(`insert of present id ${id}`);
    state.set(id, { ...data, id });
  } else if (verb === 'updated') {
    if (!state.has(id)) throw new Error(`update of absent id ${id}`);
    state.set(id, { ...state.get(id), ...data, id });
  } else if (verb === 'removed') {
    if (!state.has(id)) throw new Error(`remove of absent id ${id}`);
    state.delete(id);
  } else {
    throw new Error(`unknown change verb ${verb}`);
  }
}

// Turn a raw delivered envelope into a change, or null for non-change frames.
function changeFromEnvelope(envelope) {
  const type = envelope?.event?.type;
  if (typeof type !== 'string') return null;
  const [entityName, verb] = type.split('.');
  if (entityName !== 'Widget') return null;
  const id = envelope.id ?? envelope.event.id ?? envelope.event.data?.id;
  return { verb, id, data: envelope.event.data ?? {} };
}

function makeWidget() {
  return entity('Widget', {
    value: number(),
    grant: () => [scope(() => everyone()).can(() => grant(read, write, subscribe))],
  });
}

// Fold a change log onto the baseline read. This replay must match the server.
function replay(log, baseline) {
  const state = new Map(baseline);
  for (const change of log) applyStrictChange(state, change);
  return state;
}

// Compare on the schema fields only: id and value.
function normalizeRow(row) {
  return { id: row.id, value: row.value };
}

test('live change stream obeys insert/update/remove laws under a seeded history', async (t) => {
  const random = makeRandom(SEED);
  const pick = (items) => items[Math.floor(random() * items.length)];
  t.diagnostic(`seed=${SEED} steps=${STEPS}`);

  const db = new DatabaseSync(':memory:');
  const declaration = makeWidget();
  const app = workbench({ db });
  app.mount('/widgets', declaration);
  const Widget = app.entity(declaration);
  app.listen(0, { principalOf: () => owner });
  t.after(() => {
    app.httpServer.close();
    db.close();
  });
  await app.ready;
  const origin = `http://127.0.0.1:${app.httpServer.address().port}`;
  const storeChannel = new LiveChannel(origin);
  const observerChannel = new LiveChannel(origin);
  const store = createLiveStore({ baseUrl: origin, name: 'Widget', path: '/widgets', channel: storeChannel });
  t.after(() => {
    store.close();
    observerChannel.close();
  });

  const serverMap = async () => new Map((await Widget.findAllFor(owner)).map(normalizeRow).map((row) => [row.id, row]));

  // Ids are never reused. A removed id stays dead, so every new row gets a new id.
  let nextNumber = 0;
  const freshId = () => `w${nextNumber++}`;

  // `baseline` is the replay start state. `running` is the observer's state,
  // checked on every delivered change. Both gain a row when it is subscribed.
  const baseline = new Map();
  const running = new Map();
  const log = [];
  // Every id ever subscribed. Removed ids stay here, so the store must show null for them.
  const subscribedIds = [];

  // Called right after a create. Read the row from the server first. A per-id
  // feed cannot attach to a row that does not exist.
  const subscribeToNewRow = async (id, value) => {
    const server = await serverMap();
    assert.equal(server.get(id)?.value, value, `server read must show new row ${id}`);
    const snapshot = server.get(id);
    const list = store.subscribe(id);
    await list.ready;
    await observerChannel.subscribe('Widget', id, (envelope) => {
      if (envelope?.type !== 'event') return;
      const change = changeFromEnvelope(envelope);
      if (!change) return;
      applyStrictChange(running, change);
      log.push(change);
    });
    baseline.set(id, snapshot);
    running.set(id, { ...snapshot });
    subscribedIds.push(id);
  };

  const storeRowFor = (id) => {
    const state = store.listFor(id)?.state;
    return state ? normalizeRow(state) : null;
  };

  const checkSettled = async (expectedLength, stepLabel) => {
    await waitFor(() => log.length === expectedLength).catch((err) => {
      throw new Error(`${err.message} (delivered ${log.length}, expected ${expectedLength}, ${stepLabel})`);
    });
    const server = await serverMap();
    // Law 2: replaying the delivered log from the baseline equals a direct server read.
    assert.deepEqual(replay(log, baseline), server, `replay mismatch ${stepLabel}`);
    // The store under test must also show the server's rows for every id ever subscribed.
    for (const id of subscribedIds) {
      await waitFor(() => JSON.stringify(storeRowFor(id)) === JSON.stringify(server.get(id) ?? null));
      assert.deepEqual(storeRowFor(id), server.get(id) ?? null, `store row for ${id} mismatch ${stepLabel}`);
    }
  };

  const failing = (step, op, err) => new Error(
    `live change law failed seed=${SEED} step=${step} op=${JSON.stringify(op)}: ${err.message}`,
  );

  const counts = { create: 0, update: 0, remove: 0, 'update-absent': 0, 'create-duplicate': 0 };
  let expected = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const present = [...(await serverMap()).keys()];
    const roll = random();
    let op;
    if (present.length === 0 || roll < 0.35) {
      op = { kind: 'create', id: freshId(), value: Math.floor(random() * 100) };
    } else if (roll < 0.6) {
      op = { kind: 'update', id: pick(present), value: Math.floor(random() * 100) };
    } else if (roll < 0.75) {
      op = { kind: 'remove', id: pick(present) };
    } else if (roll < 0.87) {
      // Rejected: this id was never created, so the optimistic write must roll back.
      op = { kind: 'update-absent', id: freshId(), value: 1 };
    } else {
      // Rejected: a second insert of a present id.
      op = { kind: 'create-duplicate', id: pick(present), value: 2 };
    }

    try {
      if (op.kind === 'create') {
        const result = await store.create({ id: op.id, value: op.value });
        assert.equal(result.ok, true, `action must succeed: ${JSON.stringify(result.failure ?? result)}`);
        // A create delivers nothing. The row is subscribed afterwards.
        await subscribeToNewRow(op.id, op.value);
      } else if (op.kind === 'update') {
        const result = await store.update(op.id, { value: op.value });
        assert.equal(result.ok, true, `action must succeed: ${JSON.stringify(result.failure ?? result)}`);
        expected += 1;
      } else if (op.kind === 'remove') {
        const result = await store.remove(op.id);
        assert.equal(result.ok, true, `action must succeed: ${JSON.stringify(result.failure ?? result)}`);
        expected += 1;
      } else {
        const result = op.kind === 'update-absent'
          ? await store.update(op.id, { value: op.value })
          : await store.create({ id: op.id, value: op.value });
        assert.equal(result.ok, false, 'server must reject this action');
        assert.equal(result.status, 'failed-rolled-back', 'rejected action must roll back');
        await sleep(60);
        assert.equal(log.length, expected, 'a rejected action must not deliver a change');
        assert.equal(store.overlayStatusFor(op.id), null, 'no pending overlay after rollback');
      }
      counts[op.kind] += 1;
      await checkSettled(expected, `after step ${step}`);
    } catch (err) {
      throw failing(step, op, err);
    }
  }

  // The history must have exercised every op kind, or the run proves little.
  for (const [kind, count] of Object.entries(counts)) {
    assert.ok(count >= 3, `expected at least 3 "${kind}" steps, ran ${count} (seed=${SEED})`);
  }
});

test('calibration: the strict subscriber rejects invalid delivered sequences', () => {
  const state = new Map();
  applyStrictChange(state, { verb: 'created', id: 'w0', data: { value: 1 } });
  assert.throws(() => applyStrictChange(state, { verb: 'created', id: 'w0', data: { value: 2 } }), /present/);
  assert.throws(() => applyStrictChange(new Map(), { verb: 'updated', id: 'w9', data: { value: 1 } }), /absent/);
  assert.throws(() => applyStrictChange(new Map(), { verb: 'removed', id: 'w9' }), /absent/);
  assert.throws(() => applyStrictChange(state, { verb: 'upsert', id: 'w0', data: {} }), /unknown/);
});

// Current contract; see the issue tracker. After remove, a re-create of the same id reaches no old subscriber.
test('pins current behaviour: a re-created id reaches no old subscriber', async (t) => {
  const db = new DatabaseSync(':memory:');
  const declaration = makeWidget();
  const app = workbench({ db });
  app.mount('/widgets', declaration);
  app.listen(0, { principalOf: () => owner });
  t.after(() => {
    app.httpServer.close();
    db.close();
  });
  await app.ready;
  const channel = new LiveChannel(`http://127.0.0.1:${app.httpServer.address().port}`);
  t.after(() => channel.close());

  await app.dispatch({ actionId: 'pin-seed', type: 'Widget.create', payload: { id: 'w0', value: 0 }, principal: owner });
  const types = [];
  await channel.subscribe('Widget', 'w0', (envelope) => {
    if (envelope?.type === 'event') types.push(envelope.event?.type);
  });
  await app.dispatch({ actionId: 'pin-remove', type: 'Widget.remove', payload: { id: 'w0' }, principal: owner });
  await waitFor(() => types.includes('Widget.removed'));
  const afterRemove = types.length;
  await app.dispatch({ actionId: 'pin-recreate', type: 'Widget.create', payload: { id: 'w0', value: 1 }, principal: owner });
  await sleep(200);
  assert.equal(types.length, afterRemove);
});
