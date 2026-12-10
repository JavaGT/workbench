// workbench-client-scope-store.mjs — browser SDK slice. The public surface is re-exported by
// ./workbench-client.mjs; this module is loaded by the browser over HTTP.
import { clientFailure, normalizeFailure } from './workbench-client-errors.mjs';
import { LiveChannel } from './workbench-client-live-channel.mjs';
import { createLiveDeliverySession, LIVE_DELIVERY_INTERNALS } from './workbench-client-delivery.mjs';

// ---------------------------------------------------------------------------
// createScopeLiveStore — compatibility adapter over createLiveDeliverySession.
// ---------------------------------------------------------------------------
/**
 * Create a live store for an application-defined scope projection. Delivery,
 * recovery, replay and operation settlement belong to the canonical session;
 * this adapter only translates scope HTTP/wire shapes and preserves the legacy
 * scope-store facade.
 */
export function createScopeLiveStore({
  baseUrl,
  scope,
  validateSnapshot,
  fold,
  optimistic = (snapshot) => snapshot,
  sendAction,
  channel,
  fetchImpl,
  snapshotUrl,
  eventsSinceUrl,
  createActionId,
}) {
  if (typeof scope !== 'string' || scope.length === 0) throw new TypeError('scope is required');
  if (typeof validateSnapshot !== 'function') throw new TypeError('validateSnapshot is required');
  if (typeof fold !== 'function') throw new TypeError('fold is required');
  if (typeof sendAction !== 'function') throw new TypeError('sendAction is required');

  const resolvedChannel = channel ?? new LiveChannel(baseUrl);
  const resolvedFetch = fetchImpl ?? globalThis.fetch;
  const snapshotEndpoint = snapshotUrl ?? `${baseUrl}/snapshot?scope=${encodeURIComponent(scope)}`;
  const replayEndpoint = (cursor) => eventsSinceUrl
    ? eventsSinceUrl(cursor)
    : `${baseUrl}/events-since?scope=${encodeURIComponent(scope)}&cursor=${cursor}`;
  const facadeFailures = new Map();
  let subscriptionAck = null;
  let recoveryStale = false;
  let closed = false;

  async function decodeJson(response) {
    if (!response?.ok) throw new Error(`http ${response?.status ?? 'unknown'}`);
    return response.json();
  }

  async function loadSnapshot(signal) {
    const response = await resolvedFetch(snapshotEndpoint, { credentials: 'include', signal });
    const body = await decodeJson(response);
    const nextCursor = body.cursors?.[scope] ?? body.seq;
    if (!Number.isFinite(nextCursor)) throw new Error(`snapshot is missing cursor for ${scope}`);
    return { kind: 'snapshot', snapshot: body.snapshot, cursor: nextCursor };
  }

  function normalizeLive(envelope) {
    return {
      type: 'event',
      scope,
      seq: envelope.seq,
      seqSpan: envelope.seqSpan ?? [envelope.seq, envelope.seq],
      event: {
        type: envelope.event?.type,
        data: envelope.event?.data,
        actionId: envelope.event?.actionId,
      },
      delta: envelope.delta,
    };
  }

  function normalizeReplay(row) {
    return {
      type: 'event',
      scope,
      seq: row.seq,
      seqSpan: [row.seq, row.seq],
      event: {
        type: row.type,
        data: row.data,
        actionId: row.actionId,
        committedAt: row.committedAt,
      },
    };
  }

  function foldEvent(snapshot, envelope) {
    return fold(snapshot, {
      scope,
      seq: envelope.seq,
      seqSpan: envelope.seqSpan ?? [envelope.seq, envelope.seq],
      type: envelope.event?.type,
      data: envelope.event?.data,
      actionId: envelope.event?.actionId,
      committedAt: envelope.event?.committedAt,
      delta: envelope.delta,
    });
  }

  const session = createLiveDeliverySession({
    bootstrap: async ({ after, mode, signal }) => {
      if (mode !== 'catchup') return loadSnapshot(signal);
      const response = await resolvedFetch(replayEndpoint(after), { credentials: 'include', signal });
      const body = await decodeJson(response);
      if (body.resync === 'stale') return loadSnapshot(signal);
      const rows = (body.events ?? []).filter((row) => row.seq > after);
      let expected = after + 1;
      for (const row of rows) {
        if (row.scope !== undefined && row.scope !== scope) throw new Error('replay event belongs to another scope');
        if (row.seq !== expected) throw new Error('replay batch is not contiguous');
        expected += 1;
      }
      return { kind: 'catchup', envelopes: rows.map(normalizeReplay), cursor: expected - 1 };
    },
    subscribe: async ({ generation }) => {
      subscriptionAck = await resolvedChannel.subscribeScope(scope, {
        onCheckpoint({ currentSeq }) {
          if (!closed && currentSeq > session.cursor) {
            // Server-seen seq ahead of our cursor: record the floor so an
            // empty/short replay escalates instead of settling idle.
            internals.noteServerSeen(currentSeq);
            void session.reconnect().catch(() => {});
          }
        },
      }, (envelope) => {
        if (envelope?.type === 'event') void internals.deliverNow([normalizeLive(envelope)], generation).catch(() => {});
      });
      return {
        close() {
          void resolvedChannel.unsubscribeScope(scope);
        },
      };
    },
    validateSnapshot,
    fold: foldEvent,
    optimistic,
    sendAction: (action) => sendAction({ ...action, scope }),
    createActionId,
  });
  const internals = session[LIVE_DELIVERY_INTERNALS];
  // Bounded gap recovery with recoverable stale (main semantics): a gap the
  // session cannot close marks stale + schedules bounded retry instead of
  // becoming permanently unavailable; the facade surfaces it in status().
  internals.configureRecovery({
    boundedGapRecovery: true,
    // One snapshot escalation per unresolved gap, then stale (a later frame
    // or checkpoint re-enters recovery fresh) — the pre-delegation store's
    // snapshotEscalated + scheduleResync shape. Infinity here would loop
    // catchup forever without ever surfacing stale.
    recoveryAttemptLimit: 1,
    recoverableStale: true,
    onRecoveryStale: (stale) => { recoveryStale = stale; },
  });
  const readyPromise = session.ready.then(async () => {
    if (!closed && subscriptionAck?.currentSeq > session.cursor) {
      internals.noteServerSeen(subscriptionAck.currentSeq);
      await session.reconnect();
    }
  });
  readyPromise.catch(() => {});

  function operations() {
    const retained = session.operations();
    const seen = new Set(retained.map((operation) => operation.opId));
    for (const [opId, error] of facadeFailures) {
      if (seen.has(opId)) continue;
      retained.push(Object.freeze({ opId, actionId: opId, status: 'failed', error }));
    }
    return retained;
  }

  function status() {
    if (closed) return 'closed';
    if (recoveryStale) return 'stale';
    if (session.status === 'bootstrapping' || session.status === 'live') return 'idle';
    if (session.status === 'recovering' || session.status === 'catching-up') return 'resyncing';
    return 'stale';
  }

  async function dispatch(type, payload) {
    const dispatched = await session.dispatch(type, payload);
    const result = { ...dispatched };
    const deliveryError = result.deliveryError;
    delete result.settlement;
    delete result.deliveryError;
    if (result.status === 'outcome-unknown') {
      const failure = clientFailure('internal', String(deliveryError?.message ?? deliveryError ?? 'outcome unknown'));
      internals.fail(result.opId, failure);
      return { ...result, failure };
    }
    if (result.ok === false) {
      facadeFailures.set(result.opId, normalizeFailure(result.failure ?? result.error ?? result));
    }
    return result;
  }

  return {
    get snapshot() { return session.snapshot; },
    get cursor() { return session.cursor; },
    get ready() { return readyPromise; },
    get status() { return status(); },
    dispatch,
    operations,
    pendingCount() { return session.pendingCount(); },
    failedCount() { return operations().filter((operation) => operation.status === 'failed').length; },
    discardFailed(opId) {
      internals.discard(opId);
      facadeFailures.delete(opId);
    },
    subscribe(listener) { return session.subscribe(listener); },
    close() {
      if (closed) return;
      closed = true;
      facadeFailures.clear();
      session.close();
      resolvedChannel.close();
    },
  };
}
