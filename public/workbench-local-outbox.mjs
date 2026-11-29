// Durable action-lane outbox over the existing local log.
import { OUTBOX_LOG } from './workbench-local-log.mjs';
import { decodeResult } from './workbench-client-errors.mjs';
import { OutboxEntry, OUTBOX_DEFAULTS } from './workbench-local-outbox-entry.mjs';

// --- createOutbox ---

/**
 * The durable client-mutation queue over the existing local log.
 *
 * Any tab may enqueue; only the leader sends (flusher) and only the leader
 * completes entries from log deltas. Every transition is written to the
 * shared rows and broadcast, so all tabs observe queued entries and settle
 * their placeholders from the same evidence. Terminal outcomes resolve
 * through the entry's runtime channels: the dispatching call's settlement,
 * and the terminal continuation that confirms or rolls back the placeholder.
 */
export function createOutbox({ log, broadcast, options = {} }) {
  const cfg = { ...OUTBOX_DEFAULTS, ...options };
  const entries = new Map();      // row id → OutboxEntry (mirror of durable rows)
  const observers = new Set();
  const chains = new Map();       // chain key → in-flight chain promise
  let transport = null;
  let leader = false;
  let stopped = false;
  let suspended = false;
  let retryFailures = 0;
  let retryUntil = 0;
  let retryTimer = null;

  function snapshot() {
    return [...entries.values()]
      .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
      .map((entry) => entry.toRow());
  }

  function notify() {
    const rows = snapshot();
    for (const cb of observers) {
      try { cb(rows); } catch { /* observers are outside our trust boundary */ }
    }
  }

  function notifyAndBroadcast(row) {
    notify();
    try { broadcast.postMessage({ type: 'outbox-update', row }); } catch { /* channel closed */ }
  }

  /** Fire the entry's runtime channels for its current durable state. */
  function resolve(entry) {
    if (entry.status === 'committed') {
      const outcome = { status: 'committed', seq: entry.committedSeq, row: entry.resultRow };
      entry.resolveFirst(outcome);
      entry.resolveTerminal(outcome);
    } else if (entry.status === 'rejected') {
      const outcome = { status: 'rejected', failure: entry.failure };
      entry.resolveFirst(outcome);
      entry.resolveTerminal(outcome);
    } else if (entry.status === 'queued' && entry.attempts > 0) {
      // A started attempt settled without committing — transport-grade
      // failure; the same actionId retries with backoff.
      entry.resolveFirst({ status: 'queued', actionId: entry.actionId });
    }
  }

  /** Leader-side transition: mutate, resolve channels, persist + broadcast. */
  function transition(entry, fn) {
    if (!fn(entry)) return false;
    resolve(entry);
    void persistTransition(entry);
    return true;
  }

  async function persistTransition(entry) {
    if (entry.id == null || !entries.has(entry.id)) return;
    try {
      if (entry.status === 'committed') {
        // The committed outcome must reach every tab before the row goes
        // away — the committed event in the log is the durable record; a
        // retained queue row would only become unbounded growth.
        await log.outboxPut(entry.toRow());
        notifyAndBroadcast(entry.toRow());
        await log.outboxDelete(entry.id);
        entries.delete(entry.id);
        notify();
        try { broadcast.postMessage({ type: 'outbox-remove', id: entry.id }); } catch { /* channel closed */ }
      } else {
        await log.outboxPut(entry.toRow());
        notifyAndBroadcast(entry.toRow());
      }
    } catch {
      // Persistence is best-effort; the mirror still resolves locally.
    }
  }

  // --- enqueue / observe / dismiss ---

  async function enqueue(entry) {
    try {
      const appended = await log.outboxAppend(entry.toRow());
      entry.id = appended.id;
    } catch (error) {
      // The mutation never became durable — dispatch must fail closed, not
      // pretend the entry is queued.
      entry.rejectFirst(error ?? new Error('outbox append failed'));
      entry.resolveTerminal({ status: 'abandoned' });
      return;
    }
    entries.set(entry.id, entry);
    // A durably enqueued entry whose chain is already busy or backing off
    // settles its dispatch as 'queued' at once (the text-outbox precedent:
    // per-scope ordering defers the attempt; completion still resolves the
    // channels later). Waiting for the entry's OWN attempt would hang the
    // dispatching call for as long as the transport stays down.
    if (chains.has(chainKeyOf(entry)) || Date.now() < retryUntil) {
      entry.resolveFirst({ status: 'queued', actionId: entry.actionId });
    }
    notifyAndBroadcast(entry.toRow());
    kick();
  }

  function observe(cb) {
    observers.add(cb);
    cb(snapshot());
    return () => observers.delete(cb);
  }

  /** Remove a durably rejected entry after the failure was acknowledged. */
  async function dismiss(entryId) {
    const entry = entries.get(entryId);
    if (!entry || entry.status !== 'rejected') return false;
    entries.delete(entryId);
    notify();
    try { broadcast.postMessage({ type: 'outbox-remove', id: entryId }); } catch { /* channel closed */ }
    try { await log.outboxDelete(entryId); } catch { /* best-effort */ }
    return true;
  }

  // --- cross-tab observation (signals carry the row: no re-read race) ---

  function applyRemoteRow(row) {
    if (!row || row.log !== OUTBOX_LOG || typeof row.id !== 'number') return;
    let entry = entries.get(row.id);
    if (!entry) {
      entry = OutboxEntry.fromRow(row);
      entries.set(row.id, entry);
    } else {
      // Refresh durable fields in place — the instance carries this tab's
      // pending resolution channels.
      Object.assign(entry, row);
    }
    resolve(entry);
    notify();
    // A remote enqueue (or retry state) may be flushable here.
    if (leader && entry.status === 'queued') kick();
  }

  function applyRemoteRemove(id) {
    const entry = entries.get(id);
    if (!entry) return;
    entries.delete(id);
    entry.abandon(); // no-op once the terminal outcome already resolved
    notify();
  }

  // --- leader lifecycle ---

  function setLeader(value) {
    leader = value;
    if (!value || stopped) return;
    void (async () => {
      await reload();
      kick();
    })();
  }

  async function reload() {
    let rows = [];
    try { rows = await log.outboxEntries(0); } catch { rows = []; }
    const seen = new Set();
    for (const row of rows) {
      // A leader can crash after broadcasting a committed row but before
      // deleting it. Terminal committed rows are already represented by the
      // committed log event, so reload must sweep them instead of retaining
      // an orphan forever.
      if (row.status === 'committed') {
        try { await log.outboxDelete(row.id); } catch { /* best-effort sweep */ }
        const removed = entries.get(row.id);
        if (removed) {
          entries.delete(row.id);
          removed.abandon();
        }
        try { broadcast.postMessage({ type: 'outbox-remove', id: row.id }); } catch { /* channel closed */ }
        continue;
      }
      seen.add(row.id);
      const existing = entries.get(row.id);
      if (existing) Object.assign(existing, row);
      else entries.set(row.id, OutboxEntry.fromRow(row));
      resolve(entries.get(row.id));
    }
    for (const id of [...entries.keys()]) {
      if (!seen.has(id)) {
        const removed = entries.get(id);
        entries.delete(id);
        removed.abandon();
      }
    }
    // Crash-orphan 'sending' rows (a previous session died mid-send) go back
    // to queued — resending the same actionId is safe: the server dedupes
    // per (scope, actionId) before field logic.
    for (const entry of entries.values()) {
      if (entry.status === 'sending') transition(entry, (e) => e.markQueued());
    }
    notify();
  }

  function close() {
    stopped = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    for (const entry of entries.values()) entry.abandon();
    entries.clear();
    chains.clear();
    observers.clear();
  }

  // --- flusher (leader only) ---

  function useTransport(config) {
    transport = {
      baseUrl: config.baseUrl,
      path: config.path,
      fetch: config.fetch ?? globalThis.fetch,
    };
    kick();
  }

  function chainKeyOf(entry) {
    // Creates have no target scope yet — each is its own chain. Updates and
    // removes serialize per target scope so per-scope ordering holds.
    return entry.targetScope ?? `new\0${entry.actionId}`;
  }

  function _seqFromHeader(res) {
    const value = res?.headers?.get?.('x-workbench-seq') ?? null;
    if (value == null || value === '') return null;
    const seq = Number(value);
    return Number.isFinite(seq) ? seq : null;
  }

  /**
   * Dedupe correctness rests on actionIds being unguessable and unique — a
   * weak or reused actionId could dedupe a DIFFERENT mutation in the same
   * scope. Same standard as the text replica identity (randomReplicaActor).
   */
  function mintActionId() {
    if (!globalThis.crypto?.getRandomValues) {
      throw new Error('secure random action identity is unavailable');
    }
    return globalThis.crypto.randomUUID
      ? globalThis.crypto.randomUUID()
      : [...globalThis.crypto.getRandomValues(new Uint8Array(16))]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
  }

  function pendingInOrder() {
    return [...entries.values()]
      .filter((entry) => entry.status === 'queued')
      .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  }

  function nextQueuedForChain(key) {
    let best = null;
    for (const entry of entries.values()) {
      if (entry.status !== 'queued') continue;
      if (chainKeyOf(entry) !== key) continue;
      if (!best || (entry.id ?? 0) < (best.id ?? 0)) best = entry;
    }
    return best;
  }

  function kick() {
    if (!leader || stopped || suspended) return;
    // Backoff gate: never (re)start a chain while a retry is pending — the
    // retry timer re-kicks when the delay elapses. Without this, a chain's
    // completion kick would synchronously recreate itself and spin.
    if (Date.now() < retryUntil) return;
    for (const entry of pendingInOrder()) {
      const key = chainKeyOf(entry);
      if (chains.has(key)) continue;
      chains.set(key, runChain(key));
    }
  }

  // Ported from main 4e49bfa0 (extracted-module home): a timer firing just
  // before retryUntil must re-arm instead of stranding the queue behind
  // kick()'s backoff gate with nothing scheduled.
  function scheduleRetryWakeup(delayMs) {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      const remainingMs = retryUntil - Date.now();
      if (remainingMs > 0) scheduleRetryWakeup(remainingMs);
      else kick();
    }, delayMs);
    retryTimer.unref?.();
  }

  function noteFailure() {
    retryFailures += 1;
    const delay = Math.min(cfg.retryBaseMs * 2 ** (retryFailures - 1), cfg.retryMaxMs);
    retryUntil = Date.now() + delay;
    if (!retryTimer) scheduleRetryWakeup(delay);
  }

  function noteSuccess() {
    retryFailures = 0;
    retryUntil = 0;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    kick();
  }

  /** Force a retry pass now (public kick; also clears backoff). */
  function flush() {
    retryFailures = 0;
    retryUntil = 0;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    kick();
  }

  async function runChain(key) {
    try {
      while (leader && !stopped) {
        const entry = nextQueuedForChain(key);
        if (!entry) return;
        if (Date.now() < retryUntil) return;
        await attemptSend(entry);
        if (!entry.terminal) {
          noteFailure();
          return;
        }
        noteSuccess();
      }
    } finally {
      chains.delete(key);
      kick();
    }
  }

  async function attemptSend(entry) {
    transition(entry, (e) => e.markSending());
    if (!transport) return;
    const { url, init } = buildRequest(entry);
    try {
      const res = await sendWithTimeout(url, init);
      const decoded = await decodeResult(res);
      if (suspended) {
        transition(entry, (e) => e.markQueued());
        return;
      }
      const echo = res?.headers?.get?.('x-workbench-action-id') ?? null;
      if (decoded.ok) {
        // The response must be for THIS actionId; a foreign echo is
        // transport-grade noise — queue and resend (the server dedupes).
        if (echo && echo !== entry.actionId) {
          transition(entry, (e) => e.markQueued());
          return;
        }
        // The commit-seq header is authoritative per-scope seq evidence when
        // the server provides it; a resend that lost its evidence is still
        // completed by the committed event in the log (the delta path).
        transition(entry, (e) => e.markCommitted({
          seq: _seqFromHeader(res),
          row: res.status === 204 ? null : (decoded.value ?? null),
        }));
        return;
      }
      if (decoded.httpStatus < 500) {
        // 4xx is a server No — grant revoked offline, validation changed,
        // missing row. Fail closed: reject, roll the placeholder back, keep
        // the entry durably visible. A 4xx with no interpretable failure body
        // is still a No, never an infinite resend.
        const failure = decoded.failure
          ?? { category: 'internal', message: decoded.error ?? `http ${decoded.httpStatus}` };
        transition(entry, (e) => e.markRejected(failure));
        return;
      }
      transition(entry, (e) => e.markQueued()); // 5xx — retryable
    } catch {
      transition(entry, (e) => e.markQueued()); // transport error / timeout
    }
  }

  function buildRequest(entry) {
    const url = entry.kind === 'action'
      ? entry.url
      : entry.kind === 'create'
        ? `${transport.baseUrl}${transport.path}`
        : `${transport.baseUrl}${transport.path}/${entry.rowId}`;
    const method = entry.kind === 'action'
      ? entry.method
      : entry.kind === 'create' ? 'POST' : entry.kind === 'update' ? 'PATCH' : 'DELETE';
    const init = {
      method,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'x-workbench-action-id': entry.actionId,
      },
    };
    if (entry.body != null) init.body = entry.body;
    return { url, init };
  }

  async function sendWithTimeout(url, init) {
    if (!cfg.sendTimeoutMs) return transport.fetch(url, init);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error(`outbox send timed out after ${cfg.sendTimeoutMs}ms`)),
      cfg.sendTimeoutMs,
    );
    timer.unref?.();
    try {
      return await transport.fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Authoritative per-scope seq delta completion: the committed event for a
   * pending entry landed in the local log. Called by the relay when it
   * appends a live event; row data is not needed — the seq IS the evidence
   * (the ingest fold resolves the placeholder's content).
   */
  function noteCommittedEvent(scope, actionId, seq) {
    if (!leader || stopped || suspended || actionId == null) return;
    for (const entry of entries.values()) {
      if (!entry.pending) continue;
      if (entry.targetScope !== scope || entry.actionId !== actionId) continue;
      transition(entry, (e) => e.markCommitted({ seq: Number.isFinite(seq) ? seq : null, row: null }));
    }
  }

  /**
   * Durable send of a new mutation: mint one actionId, persist the exact
   * request, and return the resolution channels. Retries reuse the entry's
   * actionId — never a fresh one.
   */
  function send(request) {
    if (!transport) throw new Error('outbox transport is not configured');
    if (request.kind === 'update' || request.kind === 'remove') {
      if (request.id == null) throw new Error(`${request.kind} requires a row id`);
    }
    if (request.kind === 'action' && (typeof request.method !== 'string' || typeof request.url !== 'string')) {
      throw new Error('action outbox entry requires method and url');
    }
    const entry = new OutboxEntry({
      actionId: mintActionId(),
      opId: request.opId ?? null,
      entity: request.entity,
      rowId: request.kind === 'create' ? null : request.id,
      kind: request.kind,
      payload: request.payload ?? null,
      body: request.body ?? null,
      method: request.method ?? null,
      url: request.url ?? null,
      targetScope: request.targetScope ?? (request.kind === 'create' ? null : `${request.entity}:${request.id}`),
      status: 'queued',
    });
    const { settlement, completion } = entry.promises();
    void enqueue(entry);
    return { settlement, completion, actionId: entry.actionId };
  }

  return {
    send,
    snapshot,
    observe,
    flush,
    dismiss,
    setLeader,
    setSuspended(value) {
      suspended = value === true;
      if (!suspended) kick();
    },
    useTransport,
    noteCommittedEvent,
    applyRemoteRow,
    applyRemoteRemove,
    close,
  };
}
