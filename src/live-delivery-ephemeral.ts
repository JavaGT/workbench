// Named ephemeral-cells delivery variant for the shared live-delivery core
// (issue #68, Terra decision A).
//
// ONE variant, not a second path: a subscription spec selects this named
// variant (`ephemeral-cells`) and the SAME core subscription then delivers
// lifecycle events and ephemeral field cells through the same re-authorization,
// recipient projection, envelope grammar, and cursor as every other event.
// There is no parallel fan-out loop: the pace buffer below only delays
// envelopes the core already projected and authorised; it never reads the log,
// never re-derives payloads, and never invents envelopes.
//
// SELECTION: `CoreSubscribeInput.ephemeralDelivery` carries the spec (field
// interest + pace, as already validated at WebSocket subscribe admission).
// Absent spec — SSE, the public transport-neutral seam, and one-shot
// `catchup()` replays — keeps the pre-variant behaviour: ephemeral field-set
// events answer with an opaque resync envelope and no cells cross the wire.
//
// SEQ / RECONNECT CONTRACT (load-bearing; pinned by
// test/ephemeral-delivery-pin.test.mjs):
//   - Ephemeral `.set` dispatches append to `_Log`, so ephemeral seqs live in
//     the SAME per-scope sequence space as durable lifecycle seqs. There is
//     no second sequence.
//   - Pass-through pace delivers each ephemeral envelope in seq order with
//     seqSpan [seq, seq], exactly like a lifecycle event.
//   - Windowed pace (e.g. the declared 15fps profile) coalesces consecutive
//     updates for one field per subscription to the LATEST envelope, emitted
//     with seq = last seq and seqSpan [first buffered seq, last seq]. The
//     buffer flushes on its timer OR before the next envelope of any other
//     kind/field is appended, so a coalesced span never covers a lifecycle
//     seq and ordering vs lifecycle events in the same batch is seq order.
//     That is what keeps the client Replay decision gap-free: the span starts
//     exactly at the client's next expected seq.
//   - An ephemeral seq whose cells are gated out for this recipient (field
//     not in declared interest, or field unreadable for the principal) is
//     ACCOUNTED, not delivered: the gate remembers the first skipped seq and
//     extends the next emitted envelope's seqSpan lo back to it. The skipped
//     seqs carried nothing for this recipient, so accounting them in the span
//     is truthful — and it is what stops a skipped ephemeral seq from reading
//     as a false gap (and a forced resync) on the next lifecycle frame.
//   - Server cursor: the core cursor advances past a seq once its envelope is
//     projected and accepted (delivered to the batch, or buffered by the pace
//     gate). A buffered seq is therefore accounted server-side before it is
//     on the wire; the CLIENT cursor advances only when the coalesced
//     envelope actually flushes. If the connection drops with a buffer
//     pending, the buffered ephemeral updates are lost — ephemeral cells are
//     latest-wins and loss-tolerant by kind definition.
//   - Delayed-flush re-authorization: a timer flush re-checks the CURRENT row
//     (subscribe admission + field-read) before delivering; a denial drops the
//     buffer and terminates the subscription through the core's one removal
//     path (revoke-at-flush). An in-batch flush (before a following lifecycle
//     envelope in the same catch-up iteration) rides that iteration's fresh
//     re-authorization instead. Batches with NO such re-authorization behind
//     them — a terminal-removal batch (the row is gone) and an over-budget
//     resync demotion — DISCARD buffered cells rather than draining them:
//     cells are never delivered on an authorization the batch never earned.
//     Delayed flushes are serialized per subscription and re-check
//     pending-ness after re-authorization, so a flush never interleaves
//     out of order with an in-flight catch-up.
//   - Reconnect: a WebSocket resubscribe starts at the scope's current seq
//     (core `after`), so missed ephemeral seqs are never replayed; a
//     one-shot catch-up answers resync/snapshot recovery and snapshots carry
//     no ephemeral cells. The next `.set` after reconnect re-establishes the
//     live cells. There is deliberately no ephemeral replay log beyond the
//     ordinary `_Log` the core already reads.

import { EventKind, parseEventType } from './event-handle.ts';
import { validatePaceSelection } from './field-pace.ts';
import type { PaceProfile, PaceSelectionInput } from './field-pace.ts';
import type { LiveEntityRecord } from './live-fanout.ts';

export const EPHEMERAL_DELIVERY_VARIANT = 'ephemeral-cells' as const;

export interface EphemeralDeliveryInput {
  variant?: string;
  fields?: Record<string, unknown> | null;
  pace?: PaceSelectionInput | PaceProfile | null;
}

export interface ResolvedEphemeralDeliverySpec {
  readonly variant: typeof EPHEMERAL_DELIVERY_VARIANT;
  // Declared field interest (only `true` entries count). `null` = the
  // subscriber declared no field interest, so no ephemeral cells deliver.
  readonly fields: Readonly<Record<string, true>> | null;
  readonly pace: PaceProfile;
}

function resolvePaceInput(pace: EphemeralDeliveryInput['pace']): PaceProfile {
  if (pace === null || pace === undefined) return { window: 0, by: null };
  const candidate = pace as PaceProfile;
  if (typeof candidate.window === 'number') {
    // Already-resolved profile (WebSocket admission ran validatePaceSelection
    // before the spec reached the core). Re-check the same bounds fail-closed
    // instead of trusting the shape: direct core callers must not smuggle an
    // unbounded window or an unknown coalescer past the variant.
    const { window, by } = candidate;
    if (!Number.isFinite(window) || window < 0 || window > 1000) {
      throw Object.assign(new Error(`pace window ${window} exceeds bounds for kind 'ephemeral'`), { status: 400 });
    }
    if (window === 0) return { window: 0, by: null };
    if (by !== 'latest-wins') {
      throw Object.assign(new Error(`coalescer '${String(by)}' not lawful for kind 'ephemeral'`), { status: 400 });
    }
    return { window, by };
  }
  return validatePaceSelection('ephemeral', pace as PaceSelectionInput);
}

// Validate + normalize one subscription's variant spec. Returns null when no
// spec was supplied (the legacy resync behaviour). Throws fail-closed on an
// unknown variant name or an unlawful pace — a spec that half-selects the
// variant must never silently degrade to either behaviour.
export function resolveEphemeralDeliverySpec(input: EphemeralDeliveryInput | null | undefined): ResolvedEphemeralDeliverySpec | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('ephemeral delivery spec must be data, not a closure'), { status: 400 });
  }
  if (input.variant !== undefined && input.variant !== EPHEMERAL_DELIVERY_VARIANT) {
    throw Object.assign(new Error(`unknown live-delivery variant '${String(input.variant)}'`), { status: 400 });
  }
  let fields: Record<string, true> | null = null;
  if (input.fields !== null && input.fields !== undefined) {
    if (typeof input.fields !== 'object' || Array.isArray(input.fields)) {
      throw Object.assign(new Error('ephemeral delivery fields must be an object'), { status: 400 });
    }
    fields = {};
    for (const [name, value] of Object.entries(input.fields)) {
      if (value === true) fields[name] = true;
    }
  }
  return Object.freeze({ variant: EPHEMERAL_DELIVERY_VARIANT, fields, pace: resolvePaceInput(input.pace) });
}

// Classify a committed event type for this variant: returns the ephemeral
// field name when the event is `<Entity>.<field>.set` on a field declared
// kind 'ephemeral', else null. Pure grammar + declared-shape check; the
// caller still runs the ordinary per-batch re-authorization first.
export function ephemeralFieldSetField(entity: LiveEntityRecord, eventType: unknown): string | null {
  if (typeof eventType !== 'string') return null;
  let handle;
  try { handle = parseEventType(eventType); } catch { return null; }
  if (handle.kind !== EventKind.fieldSet) return null;
  if (entity.fields?.[handle.field]?.kind !== 'ephemeral') return null;
  return handle.field;
}

// Recipient projection for ephemeral cells: keep ONLY the sub-cells the field
// declaration names (`ephemeral({ points: true, color: true })`). The committed
// payload's owner/client envelope keys never appear inside the delivered
// cells, and an undeclared cell key is dropped fail-closed. Returns null when
// the committed cells are not a plain object (nothing lawful to deliver).
export function projectEphemeralCells(descriptor: { cells?: unknown } | undefined, cells: unknown): Record<string, unknown> | null {
  if (!cells || typeof cells !== 'object' || Array.isArray(cells)) return null;
  const declared = descriptor?.cells;
  const projected: Record<string, unknown> = {};
  if (!declared || typeof declared !== 'object' || Array.isArray(declared)) return projected;
  for (const key of Object.keys(declared)) {
    if (Object.prototype.hasOwnProperty.call(cells, key)) projected[key] = (cells as Record<string, unknown>)[key];
  }
  return projected;
}

export interface EphemeralGateDeps {
  deliver: (envelopes: unknown[]) => Promise<void>;
  // Current-row recheck for a delayed (timer) flush: subscribe admission for
  // the row plus field-read for the buffered field.
  reauthorize: (field: string) => Promise<boolean>;
  // Terminal removal for a denied delayed flush (the core's removeSub).
  onDenied: () => void;
  isActive: () => boolean;
  isPending: () => boolean;
}

export interface EphemeralPaceGate {
  // Accept one projected ephemeral envelope. Pass-through pace returns it
  // (span-accounted) for the caller's batch; windowed pace buffers the latest
  // per field and returns [].
  offer(field: string, envelope: Record<string, unknown>): unknown[];
  // Record a gated-out ephemeral seq (interest/readability) for span accounting.
  noteSkipped(seq: number): void;
  // Coalesced buffered envelopes in seq order, for appending ahead of the next
  // non-ephemeral envelope. Rides the caller's already-fresh re-authorization.
  // With { discard: true } the buffers are dropped instead (no re-authorization
  // backs the batch — terminal removal, over-budget resync demotion): cells
  // buffered under an earlier authorization never ride a batch that has none.
  drain(options?: { discard?: boolean }): unknown[];
  // Extend seqSpan lo over accounted skips (and clear skips a spanned/resync
  // envelope covers). Envelopes keep their identity keys; only the span moves.
  account(envelopes: unknown[]): unknown[];
  // Flush timer-owed buffers after a pending catch-up settles (reauthorized).
  flushOwed(): Promise<void>;
  dispose(): void;
}

interface BufferEntry {
  envelope: Record<string, unknown>;
  firstSeq: number;
  lastSeq: number;
  timer: ReturnType<typeof setTimeout> | null;
  owed: boolean;
}

// True only for an envelope that actually IS a projected cells envelope for
// this field/event: type `event`, matching event type, cells present under
// the field key. The pace gate must key on this, not on the committed event
// class alone — the builder also answers field-set events with resync
// envelopes (annotated-text entities, composite scopes, foreign entities),
// and a resync buffered as if it were cells would be re-authorized as a
// cells flush and could spuriously revoke the subscription.
export function isEphemeralCellsEnvelope(envelope: unknown, field: string, eventType: unknown): boolean {
  if (!envelope || typeof envelope !== 'object') return false;
  const env = envelope as { type?: unknown; event?: { type?: unknown; data?: unknown } };
  if (env.type !== 'event') return false;
  const event = env.event;
  if (!event || event.type !== eventType) return false;
  const data = event.data;
  return !!data && typeof data === 'object' && !Array.isArray(data)
    && Object.prototype.hasOwnProperty.call(data, field);
}

function envelopeSpan(envelope: unknown): [number, number] | null {
  if (!envelope || typeof envelope !== 'object') return null;
  const span = (envelope as { seqSpan?: unknown }).seqSpan;
  if (Array.isArray(span) && span.length >= 2 && Number.isSafeInteger(span[0]) && Number.isSafeInteger(span[1])) {
    return [span[0] as number, span[1] as number];
  }
  const seq = (envelope as { seq?: unknown }).seq;
  return Number.isSafeInteger(seq) ? [seq as number, seq as number] : null;
}

export function createEphemeralPaceGate(spec: ResolvedEphemeralDeliverySpec, deps: EphemeralGateDeps): EphemeralPaceGate {
  const buffers = new Map<string, BufferEntry>();
  let skippedFrom: number | null = null;
  let disposed = false;

  function account(envelopes: unknown[]): unknown[] {
    if (skippedFrom === null || envelopes.length === 0) return envelopes;
    const skipped = skippedFrom;
    const out: unknown[] = [];
    for (const envelope of envelopes) {
      const span = envelopeSpan(envelope);
      if (!span) { out.push(envelope); continue; }
      const [lo, hi] = span;
      if (skipped > hi) { out.push(envelope); continue; }
      // This envelope accounts every skipped seq up to hi: extend its span lo
      // back over them (only the span moves — seq and event stay the
      // envelope's own), then the skip debt is paid.
      const accountedLo = skipped < lo ? skipped : lo;
      const record = envelope as Record<string, unknown>;
      out.push(accountedLo === lo ? envelope : { ...record, seqSpan: [accountedLo, hi] });
      skippedFrom = null;
    }
    return out;
  }

  function coalesced(entry: BufferEntry): Record<string, unknown> {
    return { ...entry.envelope, seq: entry.lastSeq, seqSpan: [entry.firstSeq, entry.lastSeq] };
  }

  function take(field: string): BufferEntry | undefined {
    const entry = buffers.get(field);
    if (!entry) return undefined;
    buffers.delete(field);
    if (entry.timer !== null) { clearTimeout(entry.timer); entry.timer = null; }
    return entry;
  }

  // Delayed flushes are serialized per subscription: concurrent per-field
  // timer flushes (or a timer flush racing flushOwed) must never deliver out
  // of seq order or interleave with an in-flight catch-up batch.
  let flushChain: Promise<void> = Promise.resolve();
  function enqueueFlush(field: string): Promise<void> {
    const run = () => flushField(field);
    flushChain = flushChain.then(run, run);
    return flushChain;
  }

  async function flushField(field: string): Promise<void> {
    // Never deliver concurrently with an in-flight catch-up batch: owe the
    // flush instead (the core re-invokes flushOwed when the batch settles).
    if (deps.isPending()) {
      const pending = buffers.get(field);
      if (pending) pending.owed = true;
      return;
    }
    if (!buffers.has(field) || disposed || !deps.isActive()) return;
    let allowed = false;
    try { allowed = await deps.reauthorize(field); } catch { allowed = false; }
    if (!deps.isActive()) return;
    // A catch-up started while re-authorization was in flight: owe again.
    // The entry is still buffered (nothing taken yet), so nothing is lost
    // or delivered twice; the settles-time flushOwed picks it up.
    if (deps.isPending()) {
      const pending = buffers.get(field);
      if (pending) pending.owed = true;
      return;
    }
    const entry = take(field);
    if (!entry) return; // drained into a batch meanwhile — already delivered there
    if (!allowed) { deps.onDenied(); return; }
    try {
      await deps.deliver(account([coalesced(entry)]));
    } catch {
      deps.onDenied();
    }
  }

  function onTimer(field: string): void {
    if (disposed || !deps.isActive()) return;
    void enqueueFlush(field);
  }

  return {
    offer(field, envelope) {
      if (spec.pace.window === 0) return account([envelope]);
      const seq = (envelope.seq as number);
      const existing = buffers.get(field);
      if (existing) {
        existing.envelope = envelope;
        existing.lastSeq = seq;
      } else {
        const entry: BufferEntry = { envelope, firstSeq: seq, lastSeq: seq, timer: null, owed: false };
        buffers.set(field, entry);
        entry.timer = setTimeout(() => onTimer(field), spec.pace.window);
        entry.timer.unref?.();
      }
      return [];
    },
    noteSkipped(seq) {
      if (skippedFrom === null) skippedFrom = seq;
    },
    drain(options) {
      if (buffers.size === 0) return [];
      const entries = [...buffers.entries()].sort((a, b) => a[1].firstSeq - b[1].firstSeq);
      buffers.clear();
      const envelopes: unknown[] = [];
      for (const [, entry] of entries) {
        if (entry.timer !== null) { clearTimeout(entry.timer); entry.timer = null; }
        if (!options?.discard) envelopes.push(coalesced(entry));
      }
      return options?.discard ? [] : account(envelopes);
    },
    account,
    async flushOwed() {
      if (disposed || !deps.isActive()) return;
      const owed = [...buffers.entries()].filter(([, entry]) => entry.owed).map(([field]) => field);
      for (const field of owed) {
        await enqueueFlush(field);
        if (disposed || !deps.isActive()) return;
      }
    },
    dispose() {
      disposed = true;
      for (const entry of buffers.values()) {
        if (entry.timer !== null) { clearTimeout(entry.timer); entry.timer = null; }
      }
      buffers.clear();
    },
  };
}
