// createLocalStore — wraps createLiveStore with a local event log (IndexedDB)
// plus BroadcastChannel relay for cross-tab event sharing, and a durable
// Outbox for client mutations (#183).
//
// Architecture:
//   WS event → channel.subscribe callback → normalizeEnvelope → log.append
//   → BroadcastChannel.postMessage('log-update') → forward to LiveList
//
// Other tabs (followers) listen on the BroadcastChannel, read new entries
// from the shared log, and feed them into LiveList via the same onEnvelope
// callback path.
//
// Mutations (create/update/remove) go through the Outbox: dispatch applies the
// visible placeholder immediately, the outbox durably holds the exact request
// (same actionId on every resend — the server dedupes per (scope, actionId)),
// and completion waits for authoritative per-scope seq evidence: the committed
// event landing in the local log, or the commit-seq header of the resend.
// Outbox rows are tagged rows of the SAME local log — no second store.

import { openLocalLog } from './workbench-local-log.mjs';
import { createOutbox } from './workbench-local-outbox.mjs';
import { OUTBOX_DEFAULTS } from './workbench-local-outbox-entry.mjs';
import { createLiveStore, LiveChannel } from './workbench-client.mjs';
import { createIndexedDbReplicaState } from './workbench-client-replica.mjs';
import { createTextOutbox } from './workbench-client-text-outbox.mjs';
import { createOutboxCoordinator } from './workbench-client-outbox.mjs';

export { OutboxEntry } from './workbench-local-outbox-entry.mjs';

// History snapshots must be detached from live state: the preimage returned
// by overlayFor aliases the LiveList's state object, and the outbox means the
// fold can land between dispatch and undo — an aliased preimage would undo
// into the NEW value, not the old one.
function snapshotRow(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}

// --- normalizeEnvelope ---

/**
 * Convert a live WS envelope into a structured log entry.
 *
 * Derives `kind` from the event.type suffix:
 *   .created → 'create', .removed → 'remove', .updated or unknown → 'update'
 *
 * @param {object} envelope — { type:'event', entity, id, seq, seqSpan, event:{type, data, actionId}, delta }
 * @param {string} entity — entity name passed from the subscribe scope
 * @returns {object} log entry shape
 */
export function normalizeEnvelope(envelope, entity) {
  const eventType = envelope.event?.type ?? '';
  let kind = 'update';
  if (eventType.endsWith('.created')) kind = 'create';
  else if (eventType.endsWith('.removed')) kind = 'remove';

  return {
    opId: envelope.event?.actionId ?? null,
    seq: envelope.seq,
    scope: `${entity}:${envelope.id}`,
    entity,
    rowId: envelope.id,
    kind,
    type: eventType,
    payload: envelope.event?.data ?? null,
    preimage: null,
    actionId: envelope.event?.actionId ?? null,
    status: 'committed',
    source: 'remote',
    timestamp: Date.now(),
  };
}

// --- createLocalRelay ---

/**
 * Create a relay that wraps a LiveChannel by intercepting WS events,
 * writing them to a local IndexedDB log, and broadcasting via BroadcastChannel
 * so other tabs sharing the same log can pick them up. The relay also owns
 * the Outbox: leader election decides which tab resends durable mutations.
 *
 * Returns an object matching the LiveChannel contract:
 *   subscribe(entity, id, options, onEnvelope) → { currentSeq }
 *   unsubscribe(entity, id)
 *   close()
 * plus `outbox` (the durable mutation queue) and `ready()`.
 *
 * @param {{ name: string, channel: object, locks?: object, outbox?: object }} config
 * @returns {Promise<{ subscribe, unsubscribe, close, ready, outbox }>}
 */
export async function createLocalRelay({ name, channel, locks, outbox: outboxOptions = {} }) {
  const log = await openLocalLog(name);
  const LOCK_NAME = `workbench:live:${name}`;
  const broadcast = new BroadcastChannel(`workbench:live:${name}`);
  const outbox = createOutbox({ log, broadcast, options: outboxOptions });
  const subs = new Map(); // key → { onEnvelope, entity, id }
  const upstream = new Map(); // key → { promise, active }
  const cursors = new Map(); // scope → lastSeq delivered
  let closed = false;
  let generation = 0;
  let isLeader = !locks; // no locks → always leader
  let _ready = Promise.resolve(); // settles when leader/follower is decided
  let lockFallback = null;
  let releaseLeadership = null;

  if (locks) {
    _ready = new Promise((resolve) => {
      // Don't hang forever — settle as follower after a short window.
      lockFallback = setTimeout(() => resolve(), 50);
      lockFallback.unref?.();
      locks.request(LOCK_NAME, () => {
        clearTimeout(lockFallback);
        lockFallback = null;
        if (closed) { resolve(); return Promise.resolve(); }
        isLeader = true;
        resolve();
        outbox.setLeader(true);
        void reconcileUpstream();
        // Hold the lock until close(), then allow the next tab to take over.
        return new Promise((release) => { releaseLeadership = release; });
      }).catch(() => {
        clearTimeout(lockFallback);
        lockFallback = null;
        resolve();
      });
    });
  } else {
    outbox.setLeader(true);
  }

  function ready() {
    return _ready;
  }

  async function ensureCursor(scope) {
    if (!cursors.has(scope)) {
      cursors.set(scope, await log.head(scope));
    }
    return cursors.get(scope);
  }

  function isActive(key, expectedGeneration, onEnvelope) {
    return !closed
      && generation === expectedGeneration
      && subs.get(key)?.onEnvelope === onEnvelope;
  }

  function deliver(onEnvelope, envelope) {
    try {
      onEnvelope(envelope);
    } catch {
      // Consumer code is outside the relay's trust boundary. One callback
      // cannot reject asynchronous delivery or block later log entries.
    }
  }

  async function forwardUpstream(key, sub, envelope) {
    if (!isActive(key, sub.generation, sub.onEnvelope)) return;
    const scope = `${sub.entity}:${sub.id}`;
    try {
      const entry = await log.append(normalizeEnvelope(envelope, sub.entity));
      // The appended event is authoritative per-scope seq evidence — it may
      // complete a pending outbox entry for this scope.
      outbox.noteCommittedEvent(scope, entry.actionId, entry.seq);
      if (!isActive(key, sub.generation, sub.onEnvelope)) return;
      cursors.set(scope, entry.seq);
      broadcast.postMessage({ type: 'log-update' });
    } catch {
      // Local persistence is best-effort; the live event is still useful.
    }
    if (!isActive(key, sub.generation, sub.onEnvelope)) return;
    deliver(sub.onEnvelope, envelope);
  }

  function ensureUpstream(key, sub) {
    const existing = upstream.get(key);
    if (existing) return existing.promise;

    const record = { promise: null, active: false };
    record.promise = channel.subscribe(
      sub.entity,
      sub.id,
      sub.options,
      (envelope) => { void forwardUpstream(key, sub, envelope); },
    ).then(async (ack) => {
      if (!isLeader || !isActive(key, sub.generation, sub.onEnvelope)) {
        try { await channel.unsubscribe(sub.entity, sub.id); } catch { /* ignore */ }
        throw new Error('relay is closed or subscription was cancelled');
      }
      record.active = true;
      return ack;
    }).catch((error) => {
      if (upstream.get(key) === record) upstream.delete(key);
      throw error;
    });
    upstream.set(key, record);
    return record.promise;
  }

  async function reconcileUpstream() {
    if (closed || !isLeader) return;
    await Promise.allSettled(
      [...subs.entries()].map(([key, sub]) => ensureUpstream(key, sub)),
    );
  }

  // Broadcast listener: when another tab signals new entries, read from
  // the shared log and deliver to all registered onEnvelope callbacks.
  // Outbox signals carry the changed row (or removal) directly — applying
  // them must not re-read the store, or a fast commit+delete sequence could
  // race the re-read and lose the terminal outcome.
  broadcast.onmessage = async (message) => {
    if (closed) return;
    const data = message?.data;
    if (data?.type === 'outbox-update') {
      outbox.applyRemoteRow(data.row);
      return;
    }
    if (data?.type === 'outbox-remove') {
      outbox.applyRemoteRemove(data.id);
      return;
    }
    subscriptions:
    for (const [key, sub] of subs) {
      const expectedGeneration = generation;
      const scope = `${sub.entity}:${sub.id}`;
      const cursor = cursors.get(scope) ?? 0;
      try {
        const entries = await log.entriesSince(scope, cursor);
        if (!isActive(key, expectedGeneration, sub.onEnvelope)) continue;
        for (const entry of entries) {
          if (!isActive(key, expectedGeneration, sub.onEnvelope)) continue subscriptions;
          cursors.set(scope, entry.seq);
          deliver(sub.onEnvelope, {
            type: 'event',
            entity: sub.entity,
            id: sub.id,
            seq: entry.seq,
            seqSpan: [entry.seq, entry.seq],
            event: {
              type: entry.type,
              data: entry.payload,
              actionId: entry.actionId,
            },
            delta: undefined,
          });
        }
      } catch {
        // Log read failed for this scope — skip.
      }
    }
  };

  async function subscribe(entity, id, optionsOrOnEvent, maybeOnEvent) {
    if (closed) throw new Error('relay is closed');

    const options = typeof optionsOrOnEvent === 'function' ? {} : (optionsOrOnEvent ?? {});
    const onEnvelope = typeof optionsOrOnEvent === 'function' ? optionsOrOnEvent : maybeOnEvent;

    if (!onEnvelope) throw new Error('onEnvelope callback is required');

    const key = `${entity}\0${String(id)}`;
    const scope = `${entity}:${id}`;
    const expectedGeneration = generation;
    const sub = { onEnvelope, entity, id, options, generation: expectedGeneration };
    subs.set(key, sub);

    await ensureCursor(scope);
    await _ready;
    if (!isActive(key, expectedGeneration, onEnvelope)) {
      throw new Error('relay is closed or subscription was cancelled');
    }

    if (isLeader) {
      return ensureUpstream(key, sub);
    }

    // Follower: no real channel subscription. Return ack with log head
    // so LiveList can detect a gap vs its snapshot cursor.
    const currentSeq = await log.head(scope);
    if (!isActive(key, expectedGeneration, onEnvelope)) {
      throw new Error('relay is closed or subscription was cancelled');
    }
    return { currentSeq };
  }

  async function unsubscribe(entity, id) {
    const key = `${entity}\0${String(id)}`;
    subs.delete(key);
    const record = upstream.get(key);
    upstream.delete(key);
    if (record) {
      try { await record.promise; } catch { return; }
      try { await channel.unsubscribe(entity, id); } catch { /* ignore */ }
    }
  }

  function close() {
    if (closed) return;
    closed = true;
    generation += 1;
    if (lockFallback) {
      clearTimeout(lockFallback);
      lockFallback = null;
    }
    subs.clear();
    upstream.clear();
    cursors.clear();
    try { broadcast.close(); } catch { /* ignore */ }
    if (isLeader) {
      try { channel.close(); } catch { /* ignore */ }
    }
    isLeader = false;
    releaseLeadership?.();
    releaseLeadership = null;
    outbox.close();
    try { log.close(); } catch { /* ignore */ }
  }

  return { subscribe, unsubscribe, close, ready, outbox };
}

// --- createLocalStore ---

/**
 * Create a live store with local-log persistence and a durable Outbox.
 *
 * Identical API to createLiveStore, but WS events are written to an IndexedDB
 * event log and broadcast to other tabs via BroadcastChannel, and CRUD
 * dispatch (create, update, remove) goes through the durable outbox: the
 * optimistic overlay is the visible placeholder, completion waits for
 * authoritative per-scope seq evidence, and offline entries resends with the
 * same actionId (server-side dedupe) until the server commits or rejects.
 *
 * @param {object} config
 * @param {string} config.baseUrl  — server origin (e.g. 'http://127.0.0.1:5432')
 * @param {string} config.name     — entity name (e.g. 'Todo')
 * @param {string} config.path     — CRUD mount path (e.g. '/todos')
 * @param {{ name: string, outbox?: object }} config.local — local DB name and outbox tuning
 * @param {object} [config.channel] — LiveChannel instance (optional)
 * @param {function} [config.fetchImpl] — fetch function (optional)
 * @param {object} [config.locks] — Web Locks polyfill for leader election
 * @returns {Promise<object>} store object (same shape as createLiveStore return,
 *   plus `outbox()`, `onOutbox(cb)`, `flushOutbox()`, `dismissOutbox(id)`)
 */
export async function createLocalStore({ baseUrl, name, path, local, channel, fetchImpl, locks, replicaState }) {
  const resolvedChannel = channel ?? new LiveChannel(baseUrl);
  const resolvedFetch = fetchImpl ?? globalThis.fetch;

  const relay = await createLocalRelay({
    name: local.name,
    channel: resolvedChannel,
    locks,
    outbox: { ...OUTBOX_DEFAULTS, ...(local?.outbox ?? {}) },
  });
  relay.outbox.useTransport({ baseUrl, path, fetch: resolvedFetch });
  const resolvedReplicaState = replicaState ?? createIndexedDbReplicaState();
  const textOutbox = createTextOutbox({ replicaState: resolvedReplicaState, baseUrl, path, fetchImpl: resolvedFetch });
  const outbox = createOutboxCoordinator({ action: relay.outbox, text: textOutbox });

  const store = createLiveStore({
    baseUrl,
    name,
    path,
    channel: relay,
    fetchImpl: resolvedFetch,
    replicaState: resolvedReplicaState,
    outbox,
  });

  const _history = new Map(); // opId → { kind, id, preimage, payload }
  const _pendingHistory = new Map(); // actionId → { kind, id, preimage, payload, opId }

  // Entries settled later (offline queue) become undoable once committed,
  // from the durable entry's own data.
  const offOutboxHistory = relay.outbox.observe((rows) => {
    for (const row of rows) {
      if (row.status !== 'committed' && row.status !== 'rejected') continue;
      const pending = _pendingHistory.get(row.actionId);
      if (!pending) continue;
      _pendingHistory.delete(row.actionId);
      if (row.status === 'committed') {
        _history.set(pending.opId, {
          kind: pending.kind,
          id: row.resultRow?.id ?? pending.id,
          preimage: pending.preimage,
          payload: pending.payload,
        });
      }
    }
  });

  // Wrap dispatch to capture preimage before the operation runs.
  const originalDispatch = store.dispatch;
  store.dispatch = async (type, payload) => {
    let kind, id;
    if (type === `${name}.create`) {
      kind = 'create';
    } else if (type === `${name}.update`) {
      kind = 'update';
      id = payload.id;
    } else if (type === `${name}.remove`) {
      kind = 'remove';
      id = payload.id;
    } else {
      return originalDispatch(type, payload);
    }

    const preimage = id != null ? snapshotRow(store.overlayFor(id)) : null;

    const result = await originalDispatch(type, payload);

    if (result.ok && result.opId) {
      _history.set(result.opId, { kind, id: result.id ?? id, preimage, payload: snapshotRow(payload) });
    } else if (result.status === 'queued' && result.actionId) {
      _pendingHistory.set(result.actionId, {
        kind,
        id: result.id ?? id,
        preimage,
        payload: snapshotRow(payload),
        opId: result.opId,
      });
    }

    return result;
  };

  // Re-point sugar methods through the wrapped dispatch so every path
  // (dispatch, create, update, remove) captures a preimage.
  store.create = (payload) => store.dispatch(`${name}.create`, payload);
  store.update = (id, payload) => store.dispatch(`${name}.update`, { id, ...payload });
  store.remove = (id) => store.dispatch(`${name}.remove`, { id });

  store.undo = async (opId) => {
    const entry = _history.get(opId);
    if (!entry) {
      return {
        ok: false,
        status: 'failed-rolled-back',
        opId,
        failure: { category: 'conflict', message: 'no history for undo: ' + opId },
      };
    }
    _history.delete(opId);

    if (entry.kind === 'create') {
      return store.remove(entry.id);
    }
    if (entry.kind === 'update') {
      return store.update(entry.id, entry.preimage);
    }
    if (entry.kind === 'remove') {
      return store.create(entry.preimage);
    }

    return {
      ok: false,
      status: 'failed-rolled-back',
      opId,
      failure: { category: 'internal', message: 'unknown undo kind: ' + entry.kind },
    };
  };

  // --- Outbox surface ---

  store.outbox = () => outbox.snapshot();
  store.onOutbox = (cb) => outbox.observe(cb);
  store.flushOutbox = () => outbox.flush();
  store.dismissOutbox = (entryId) => outbox.dismiss(entryId);
  store.suspendOutbox = () => outbox.suspend();
  store.resumeOutbox = () => outbox.resume();

  // Override close to also tear down the relay (log + broadcast + outbox).
  const originalClose = store.close;
  store.close = () => {
    _history.clear();
    _pendingHistory.clear();
    offOutboxHistory();
    outbox.close();
    originalClose();
  };

  return store;
}
