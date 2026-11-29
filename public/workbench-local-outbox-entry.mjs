// Durable action-lane outbox entry state machine.
import { OUTBOX_LOG } from './workbench-local-log.mjs';

// --- OutboxEntry ---

export const OUTBOX_DEFAULTS = Object.freeze({
  retryBaseMs: 1000,
  retryMaxMs: 10000,
  sendTimeoutMs: 10000,
});

/**
 * One durable client mutation waiting for its authoritative commit.
 *
 * The class is the entry's identity + transition rules; the durable row is
 * `toRow()` (a plain clone of the same fields, tagged `log: OUTBOX_LOG`).
 * Retry resends carry the SAME actionId — the server dedupes per
 * (scope, actionId), so a resend can never mint a second mutation.
 *
 * Statuses: 'queued' → 'sending' → 'committed' | 'rejected'.
 *   committed — authoritative seq evidence arrived (log delta or commit-seq
 *               response header); the row is then removed from the queue.
 *   rejected  — the server answered No (grant revoked, validation changed,
 *               missing row, uninterpretable 4xx); fail-closed: the row stays
 *               durably visible until dismissed, the placeholder rolls back.
 */
export class OutboxEntry {
  constructor(init) {
    this.id = init.id ?? null;               // durable row id (assigned on append)
    this.actionId = init.actionId;
    this.opId = init.opId ?? null;           // dispatch correlation (client-local)
    this.entity = init.entity;
    this.rowId = init.rowId ?? null;         // null for creates until committed
    this.kind = init.kind;                   // 'create' | 'update' | 'remove'
    this.payload = init.payload ?? null;
    this.body = init.body ?? null;           // exact request bytes; retries resend these
    this.method = init.method ?? null;
    this.url = init.url ?? null;
    this.targetScope = init.targetScope ?? null;
    this.status = init.status ?? 'queued';
    this.attempts = init.attempts ?? 0;
    this.committedSeq = init.committedSeq ?? null;
    this.resultRow = init.resultRow ?? null;
    this.failure = init.failure ?? null;
    this.createdAt = init.createdAt ?? Date.now();
    this.updatedAt = init.updatedAt ?? this.createdAt;

    // Runtime-only resolution channels (never persisted): first settlement of
    // the dispatching call, and the terminal outcome. `promises()` opens them.
    this._first = null;
    this._firstSettle = null;
    this._terminal = null;
    this._terminalSettle = null;
  }

  get pending() { return this.status === 'queued' || this.status === 'sending'; }
  get terminal() { return this.status === 'committed' || this.status === 'rejected'; }

  toRow() {
    const row = {
      log: OUTBOX_LOG,
      actionId: this.actionId,
      opId: this.opId,
      entity: this.entity,
      rowId: this.rowId,
      kind: this.kind,
      payload: this.payload,
      body: this.body,
      method: this.method,
      url: this.url,
      targetScope: this.targetScope,
      status: this.status,
      attempts: this.attempts,
      committedSeq: this.committedSeq,
      resultRow: this.resultRow,
      failure: this.failure,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      timestamp: this.updatedAt, // byTimestamp index — prune must see (and skip) us
    };
    // The row id is assigned by the store's auto-increment key on append;
    // an explicit null is an invalid key.
    if (this.id != null) row.id = this.id;
    return row;
  }

  static fromRow(row) { return new OutboxEntry(row); }

  promises() {
    if (!this._first) {
      this._first = new Promise((resolve, reject) => {
        this._firstSettle = { resolve, reject };
      });
    }
    if (!this._terminal) {
      this._terminal = new Promise((resolve) => {
        this._terminalSettle = resolve;
      });
    }
    return { settlement: this._first, completion: this._terminal };
  }

  resolveFirst(outcome) {
    const settle = this._firstSettle;
    if (!settle) return;
    this._firstSettle = null;
    settle.resolve(outcome);
  }

  rejectFirst(error) {
    const settle = this._firstSettle;
    if (!settle) return;
    this._firstSettle = null;
    settle.reject(error);
  }

  resolveTerminal(outcome) {
    const settle = this._terminalSettle;
    if (!settle) return;
    this._terminalSettle = null;
    settle(outcome);
  }

  /** Store closing / entry removed before any outcome — stop waiting. */
  abandon() {
    this.resolveFirst({ status: 'queued', actionId: this.actionId });
    this.resolveTerminal({ status: 'abandoned' });
  }

  markSending(now = Date.now()) {
    if (this.status !== 'queued') return false;
    this.status = 'sending';
    this.attempts += 1;
    this.updatedAt = now;
    return true;
  }

  /** A started attempt ended without committing — retryable. */
  markQueued(now = Date.now()) {
    if (this.terminal || this.status === 'queued') return false;
    this.status = 'queued';
    this.updatedAt = now;
    if (this.attempts > 0) {
      // A started attempt settled without committing — transport-grade
      // failure; the same actionId retries with backoff.
      this.resolveFirst({ status: 'queued', actionId: this.actionId });
    }
    return true;
  }

  markCommitted({ seq = null, row = null } = {}, now = Date.now()) {
    if (this.terminal) return false;
    this.status = 'committed';
    this.committedSeq = Number.isFinite(seq) ? seq : null;
    this.resultRow = row ?? null;
    this.failure = null;
    this.updatedAt = now;
    const outcome = { status: 'committed', seq: this.committedSeq, row: this.resultRow };
    this.resolveFirst(outcome);
    this.resolveTerminal(outcome);
    return true;
  }

  markRejected(failure, now = Date.now()) {
    if (this.terminal) return false;
    this.status = 'rejected';
    this.failure = failure ?? null;
    this.updatedAt = now;
    const outcome = { status: 'rejected', failure: this.failure };
    this.resolveFirst(outcome);
    this.resolveTerminal(outcome);
    return true;
  }
}
