// Law test for the client live change stream.
//
// A real workbench server takes a seeded random history of creates, updates,
// removes, optimistic store actions, actions the server rejects, and checks two
// laws after EVERY change:
//   (1) Each delivered change is valid for the subscriber's state. Insert needs
//       an absent id; update and remove need a present id. The observer is a
//       strict subscriber: it never upserts.
//   (2) Replaying the delivered changes from empty equals a direct server read.
//
// Two channels are used. `storeChannel` feeds the createLiveStore under test.
// `observerChannel` is a second connection that only records raw delivered
// events, because a channel allows one subscription per entity id.
//
// Reproduce a failing run with LIVE_LAWS_SEED=<seed> (the seed is in the error).
// LIVE_LAWS_STEPS sets the history length (default 40).
//
// Known failure: a removed id is never re-delivered. After `remove`, a subscriber
// gets `removed` and its feed ends. A later `create` of the same id reaches no
// existing subscriber, and a new subscribe to an absent id is denied. So the
// first remove-then-recreate step fails law (2). The test is left red on purpose.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import workbench, { entity, everyone, grant, number, principal, read, scope, subscribe, write } from '../build/index.mjs';
import { createLiveStore, LiveChannel } from '../public/workbench-client.mjs';

const SEED = Number(process.env.LIVE_LAWS_SEED ?? 20261228);
const STEPS = Number(process.env.LIVE_LAWS_STEPS ?? 40);
const IDS = ['w0', 'w1', 'w2', 'w3', 'w4'];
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

  // A per-id subscription to an absent id is denied, so every pool id exists
  // before anyone subscribes. Inserts in the history are re-creates of ids that
  // subscribers already hold.
  for (const id of IDS) {
    await app.dispatch({ actionId: `seed-${id}`, type: 'Widget.create', payload: { id, value: 0 }, principal: owner });
  }
  const baseline = await serverMap();

  // Law 1 runs here, on every delivered change, before anything else sees it.
  const log = [];
  const running = new Map(baseline);
  for (const id of IDS) {
    store.subscribe(id);
    await observerChannel.subscribe('Widget', id, (envelope) => {
      if (envelope?.type !== 'event') return;
      const change = changeFromEnvelope(envelope);
      if (!change) return;
      applyStrictChange(running, change);
      log.push(change);
    });
  }
  await Promise.all(IDS.map((id) => store.listFor(id).ready));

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
    // The store under test must also show the server's rows for every id.
    for (const id of IDS) {
      await waitFor(() => JSON.stringify(storeRowFor(id)) === JSON.stringify(server.get(id) ?? null));
      assert.deepEqual(storeRowFor(id), server.get(id) ?? null, `store row for ${id} mismatch ${stepLabel}`);
    }
  };

  const failing = (step, op, err) => new Error(
    `live change law failed seed=${SEED} step=${step} op=${JSON.stringify(op)}: ${err.message}`,
  );

  let expected = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const present = [...(await serverMap()).keys()];
    const absent = IDS.filter((id) => !present.includes(id));
    const roll = random();
    let op;
    if (present.length === 0 || (roll < 0.35 && absent.length > 0)) {
      op = { kind: 'create', id: pick(absent), value: Math.floor(random() * 100) };
    } else if (roll < 0.6) {
      op = { kind: 'update', id: pick(present), value: Math.floor(random() * 100) };
    } else if (roll < 0.75) {
      op = { kind: 'remove', id: pick(present) };
    } else if (roll < 0.87 && absent.length > 0) {
      // Rejected: the server has no such row, so the optimistic write must roll back.
      op = { kind: 'update-absent', id: pick(absent), value: 1 };
    } else {
      // Rejected: a second insert of a present id.
      op = { kind: 'create-duplicate', id: pick(present), value: 2 };
    }

    try {
      let result;
      if (op.kind === 'create') result = await store.create({ id: op.id, value: op.value });
      else if (op.kind === 'update') result = await store.update(op.id, { value: op.value });
      else if (op.kind === 'remove') result = await store.remove(op.id);
      else if (op.kind === 'update-absent') result = await store.update(op.id, { value: op.value });
      else result = await store.create({ id: op.id, value: op.value });

      if (op.kind === 'update-absent' || op.kind === 'create-duplicate') {
        assert.equal(result.ok, false, 'server must reject this action');
        assert.equal(result.status, 'failed-rolled-back', 'rejected action must roll back');
        await sleep(60);
        assert.equal(log.length, expected, 'a rejected action must not deliver a change');
        assert.equal(store.overlayStatusFor(op.id), null, 'no pending overlay after rollback');
      } else {
        assert.equal(result.ok, true, `action must succeed: ${JSON.stringify(result.failure ?? result)}`);
        expected += 1;
      }
      await checkSettled(expected, `after step ${step}`);
    } catch (err) {
      throw failing(step, op, err);
    }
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
