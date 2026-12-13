import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createScopeLiveStore } from '../public/workbench-client.mjs';

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function fakeChannel({ ackSeq = 1, queuedOnSubscribe = [] } = {}) {
  let onEvent;
  let onCheckpoint;
  return {
    scope: null,
    subscribeScope(scope, options, listener) {
      this.scope = scope;
      onEvent = listener;
      onCheckpoint = options.onCheckpoint;
      // Frames arriving during the subscribe await queue behind bootstrap
      // (the store is not ready yet), exactly as on a real channel.
      for (const seq of queuedOnSubscribe) this.emit(seq, 'Value.added', { value: `v${seq}` }, `a${seq}`);
      return Promise.resolve({ currentSeq: ackSeq });
    },
    unsubscribeScope() { return Promise.resolve(); },
    close() {},
    emit(seq, type, data, actionId) {
      onEvent({
        type: 'event', scope: this.scope, seq, seqSpan: [seq, seq],
        event: { type, data, actionId },
      });
    },
    reconnect(currentSeq) { onCheckpoint({ currentSeq }); },
  };
}

function response(body) {
  return { ok: true, status: 200, json: async () => body };
}

function setup({ sendAction, replay = [], ackSeq, queuedOnSubscribe } = {}) {
  const channel = fakeChannel({ ackSeq, queuedOnSubscribe });
  const fetchImpl = async (url) => String(url).includes('/snapshot')
    ? response({ snapshot: { values: [] }, cursors: { 'project:p1': 1 } })
    : response({ scope: 'project:p1', events: replay });
  const store = createScopeLiveStore({
    baseUrl: 'http://test',
    scope: 'project:p1',
    channel,
    fetchImpl,
    validateSnapshot(value) {
      if (!value || !Array.isArray(value.values)) throw new Error('invalid snapshot');
      return value;
    },
    fold(snapshot, event) {
      return { values: [...snapshot.values, event.data.value] };
    },
    optimistic(snapshot, action) {
      return { values: [...snapshot.values, `pending:${action.payload.value}`] };
    },
    sendAction: sendAction ?? (async () => ({ ok: true })),
    createActionId: () => 'own-action',
  });
  return { store, channel };
}

describe('ScopeLiveStore', () => {
  it('confirms an optimistic operation through its own echo and the one fold path', async () => {
    const { store, channel } = setup();
    await store.ready;

    const result = await store.dispatch('Value.add', { value: 'own' });
    assert.equal(result.ok, true);
    assert.deepEqual(store.snapshot, { values: ['pending:own'] });
    assert.equal(store.pendingCount(), 1);

    channel.emit(2, 'Value.added', { value: 'own' }, result.opId);
    assert.deepEqual(store.snapshot, { values: ['own'] });
    assert.equal(store.pendingCount(), 0);
    store.close();
  });

  it('folds foreign events without disturbing a pending optimistic operation', async () => {
    const held = deferred();
    const { store, channel } = setup({ sendAction: () => held.promise });
    await store.ready;
    const dispatch = store.dispatch('Value.add', { value: 'own' });

    channel.emit(2, 'Value.added', { value: 'foreign' }, 'foreign-action');
    assert.deepEqual(store.snapshot, { values: ['foreign', 'pending:own'] });
    assert.equal(store.pendingCount(), 1);
    held.resolve({ ok: true });
    await dispatch;
    store.close();
  });

  it('fills a live gap through replay before applying the queued frame', async () => {
    const { store, channel } = setup({
      replay: [
        { scope: 'project:p1', seq: 2, type: 'Value.added', data: { value: 'two' }, actionId: 'a2' },
        { scope: 'project:p1', seq: 3, type: 'Value.added', data: { value: 'three' }, actionId: 'a3' },
      ],
    });
    await store.ready;
    channel.emit(3, 'Value.added', { value: 'three' }, 'a3');
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(store.cursor, 3);
    assert.deepEqual(store.snapshot, { values: ['two', 'three'] });
    store.close();
  });

  it('does not apply a queued gap frame when replay returns an empty batch', async () => {
    const { store, channel } = setup({ replay: [] });
    await store.ready;
    channel.emit(3, 'Value.added', { value: 'three' }, 'a3');
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(store.cursor, 1, 'empty replay must not advance the cursor');
    assert.deepEqual(store.snapshot, { values: [] }, 'the gapped seq-3 frame stays unapplied');
    assert.equal(store.status, 'stale', 'an unfillable gap surfaces stale instead of ready-and-stuck');
    store.close();
  });

  it('rolls back a failed optimistic projection and keeps failure visible', async () => {
    const { store } = setup({ sendAction: async () => ({ ok: false, failure: { message: 'denied' } }) });
    await store.ready;
    const result = await store.dispatch('Value.add', { value: 'no' });

    assert.equal(result.status, 'failed-rolled-back');
    assert.equal(result.failure.category, 'internal');
    assert.deepEqual(store.snapshot, { values: [] });
    assert.equal(store.pendingCount(), 0);
    assert.equal(store.failedCount(), 1);
    assert.equal(store.operations()[0].error.message, 'denied');
    store.close();
  });

  it('discards a failed operation from the compatibility facade', async () => {
    const { store } = setup({ sendAction: async () => ({ ok: false, failure: { message: 'denied' } }) });
    await store.ready;
    const result = await store.dispatch('Value.add', { value: 'no' });

    assert.equal(result.status, 'failed-rolled-back');
    assert.equal(store.failedCount(), 1);
    store.discardFailed(result.opId);
    assert.equal(store.failedCount(), 0);
    assert.deepEqual(store.operations(), []);
    store.close();
  });

  it('labels a sendAction transport throw outcome-unknown and retains the failed operation', async () => {
    const { store } = setup({ sendAction: async () => { throw new Error('network down'); } });
    await store.ready;
    const result = await store.dispatch('Value.add', { value: 'no' });

    assert.equal(result.status, 'outcome-unknown');
    assert.equal(result.failure.category, 'internal');
    assert.equal(result.failure.message, 'network down');
    assert.equal(store.failedCount(), 1, 'the failed placeholder is retained as a visible operation');
    const operation = store.operations()[0];
    assert.equal(operation.status, 'failed');
    assert.equal(operation.error.category, 'internal');
    assert.equal(operation.error.message, 'network down');
    store.close();
  });

  it('reconciles a retained outcome-unknown operation when its committed echo arrives', async () => {
    const { store, channel } = setup({ sendAction: async () => { throw new Error('network down'); } });
    await store.ready;
    const result = await store.dispatch('Value.add', { value: 'no' });

    assert.equal(result.status, 'outcome-unknown');
    assert.equal(store.failedCount(), 1);

    channel.emit(2, 'Value.added', { value: 'no' }, result.opId);
    assert.deepEqual(store.snapshot, { values: ['no'] });
    assert.equal(store.failedCount(), 0, 'the committed echo reconciles the retained operation');
    assert.equal(store.pendingCount(), 0);
    store.close();
  });

  it('publishes pending operation status while dispatch is in flight', async () => {
    const held = deferred();
    const { store } = setup({ sendAction: () => held.promise });
    await store.ready;
    const dispatch = store.dispatch('Value.add', { value: 'later' });

    assert.equal(store.pendingCount(), 1);
    assert.equal(store.operations()[0].status, 'pending');
    assert.deepEqual(store.snapshot, { values: ['pending:later'] });
    held.resolve({ ok: true });
    await dispatch;
    store.close();
  });

  it('uses a reconnect checkpoint to replay from the current scope cursor', async () => {
    const replay = [{ scope: 'project:p1', seq: 2, type: 'Value.added', data: { value: 'reconnected' }, actionId: 'a2' }];
    const { store, channel } = setup({ replay });
    await store.ready;
    channel.reconnect(2);
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(store.cursor, 2);
    assert.deepEqual(store.snapshot, { values: ['reconnected'] });
    store.close();
  });

  it('does not silently idle when a checkpoint ahead of the cursor gets an empty replay', async () => {
    const { store, channel } = setup({ replay: [] });
    await store.ready;
    channel.reconnect(3);
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(store.cursor, 1, 'empty replay must not advance the cursor');
    assert.deepEqual(store.snapshot, { values: [] });
    assert.equal(store.status, 'stale', 'a known-ahead checkpoint with an empty replay must escalate, not idle');
    store.close();
  });

  it('does not silently idle when the subscribe ack jumps past a queued gap frame', async () => {
    const { store } = setup({
      ackSeq: 5,
      queuedOnSubscribe: [3],
      replay: [{ scope: 'project:p1', seq: 2, type: 'Value.added', data: { value: 'two' }, actionId: 'a2' }],
    });
    await store.ready;
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Delegated-session semantics (port note): replay [2] and the queued
    // seq-3 frame apply contiguously on top of the snapshot reinstall
    // (cursor 3, both values present) — the pre-delegation store held the
    // queued frame unapplied behind the gap. The load-bearing invariant is
    // unchanged: ack floor 5 is still uncovered, so the store must surface
    // stale, never idle below a seq the server already showed us.
    assert.equal(store.cursor, 3, 'replay + queued frame applied; ack seq 5 still not reached');
    assert.deepEqual(store.snapshot, { values: ['two', 'v3'] });
    assert.equal(store.status, 'stale', 'an ack floor the replay cannot cover must escalate, not idle');
    store.close();
  });

  it('settles idle when bootstrap replay covers the subscribe ack past a queued frame', async () => {
    const { store } = setup({
      ackSeq: 5,
      queuedOnSubscribe: [3],
      replay: [2, 3, 4, 5].map((seq) => ({
        scope: 'project:p1', seq, type: 'Value.added', data: { value: `v${seq}` }, actionId: `a${seq}`,
      })),
    });
    await store.ready;
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(store.cursor, 5);
    assert.deepEqual(store.snapshot, { values: ['v2', 'v3', 'v4', 'v5'] });
    assert.equal(store.status, 'idle', 'a covered ack floor must not strand a healthy bootstrap');
    store.close();
  });
});
