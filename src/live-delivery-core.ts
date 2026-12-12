// LIVE DELIVERY CORE — package-private transport-neutral committed event delivery core.
//
// One subscription = one async stream of committed events, re-authorised per batch,
// read via _Log/readSince and projected through the injected projector to the
// subscriber's async deliver callback; the cursor advances only after successful
// delivery. wake(scope) is a payloadless hint to re-check for new events.
// Each subscription owns an opaque record and cursor: subscriptions on one scope are
// independent (never share/replace a cursor), and the dirty/generation loop forces a
// second canonical reread when a wake lands during an active read/delivery.
// After close()/removeSub the active flag prevents any further delivery, projection,
// or cursor advance.
// Cursor safety: advance only after successful delivery; on rejection the subscription
// is removed, the cursor stays, and resubscribe from the same `after` re-delivers. A
// WebSocket close mid-delivery must reject in the callback (or fire the abort signal),
// so an undelivered event never advances the cursor.
// Empty projection: projectRecipient returning [] for every event still advances the
// cursor (processed, nothing sent) — correct for filter-only projectors.

import { readSeq, readSincePage, historyBudget, DEFAULT_MAX_CATCHUP_EVENTS, DEFAULT_MAX_CATCHUP_BYTES } from './committed-log.ts';
import type { LogEvent } from './committed-log.ts';
import { prepareCached } from './driver.ts';
import { readRevision } from './live-revision.ts';
import { readDeletedRowAnchor } from './deleted-row-anchor.ts';
import { isTerminalRemovalEvent } from './event-handle.ts';
import { readableFieldNames } from './field-admission.ts';
import { createEphemeralPaceGate, ephemeralFieldSetField, isEphemeralCellsEnvelope, resolveEphemeralDeliverySpec } from './live-delivery-ephemeral.ts';
import type { EphemeralDeliveryInput, EphemeralPaceGate, ResolvedEphemeralDeliverySpec } from './live-delivery-ephemeral.ts';
import { createScopeRevocationPublisher, revocationKeyOf, revocationMatchesSub } from './live-delivery-revocation.ts';
import type { AuthorizationAdapter } from './authorization-adapter.ts';
import { tryParseScopeKey } from './scope-handle.ts';
import type { ScopeHandle } from './scope-handle.ts';
import type { Principal } from './principal.ts';
import { anonymous } from './principal.ts';
import type { FrameworkLog } from './log.ts';
import type { LiveDatabase, LiveEntityRecord, MayVerb, RevocationListener, RevocationResourceScope } from './live-fanout.ts';
import { admitSubscribeRow, normalizeRevocationScope } from './live-fanout.ts';
import { createCollectionSubscription } from './collection-subscription.ts';
import type { CollectionSubscription } from './collection-subscription.ts';
import { collectionDeliveryEnvelope } from './live-delivery-envelope.ts';
import type { CompiledSubscriptionRule, SubscriptionRule } from './subscription-rule.ts';

let nextSubId = 1;

function generateSubId(): number {
  return nextSubId++;
}

function deniedError(scope: string): Error & { code?: string } {
  const error = new Error(`subscribe authorization denied for scope '${scope}'`);
  (error as { code?: string }).code = 'live-delivery-revoked';
  return error;
}

export interface CoreProjectContext {
  readonly entity: LiveEntityRecord;
  readonly event: Readonly<Record<string, unknown>>;
  readonly principal: Principal;
  readonly row: Record<string, unknown> | null | undefined;
  readonly scope: string;
  readonly document: unknown;
  // Named ephemeral-cells variant spec when this subscription selected it
  // (issue #68); null/absent keeps ephemeral events on resync recovery.
  readonly ephemeralDelivery?: ResolvedEphemeralDeliverySpec | null;
}

export interface LiveDeliveryCoreOptions {
  db: LiveDatabase;
  entities: Map<string, LiveEntityRecord> | ((name: string) => LiveEntityRecord | undefined);
  mayVerb: MayVerb | null;
  authorization?: AuthorizationAdapter | null;
  projectRecipient: (ctx: CoreProjectContext) => unknown | Promise<unknown>;
  createProjectRecipient?: () => (ctx: CoreProjectContext) => unknown | Promise<unknown>;
  scopeVisible?: (ctx: { entity: LiveEntityRecord; principal: Principal; scope: ScopeHandle }) => boolean;
  log?: FrameworkLog | null;
  // Catch-up budgets (#332, package-private): past either budget a replay answers with a resync envelope instead of decoding/projection materialization. Defaults: 1000 events / 8 MiB stored (the byte budget also bounds projected envelope bytes, accounted during projection).
  maxCatchupEvents?: number;
  maxCatchupBytes?: number;
}

interface CoreSub {
  entityRec: LiveEntityRecord;
  principal: Principal;
  deliver: (batch: unknown[]) => unknown | Promise<unknown>;
  revoke: (() => void) | null;
  signal: AbortSignal | undefined;
  cursor: number;
  pending: boolean;
  dirty: boolean;
  paused: boolean;
  scope: string;
  active: boolean;
  document: unknown;
  ephemeralSpec: ResolvedEphemeralDeliverySpec | null;
  ephemeralGate: EphemeralPaceGate | null;
  projectRecipient: (ctx: CoreProjectContext) => unknown | Promise<unknown>;
  activation?: Promise<number>;
  resyncEnvelope?: unknown;
  collection?: CollectionSubscription;
  collectionInitialized?: boolean;
  // Set of PENDING revocation events this subscription has been woken by (canonical
  // keys). A SET, not a single marker: multiple distinct revocations published
  // before the next catchUp are all retained and each gets a re-authorization
  // attempt — the later one never collapses the earlier (workbench#75 review
  // finding 5). Consumed (cleared) at each catchUp; a non-empty set also marks
  // the catchUp as revocation-driven so its denial is never re-published.
  revokeWakes: Set<string>;
  _abortHandler?: () => void;
}

export interface CoreSubscribeInput {
  principal: Principal;
  scope: string;
  after?: number;
  signal?: AbortSignal;
  deliver: (batch: unknown[]) => unknown | Promise<unknown>;
  revoke?: (() => void) | null;
  paused?: boolean;
  allowTerminal?: boolean;
  document?: unknown;
  rule?: SubscriptionRule | CompiledSubscriptionRule;
  // Named ephemeral-cells delivery variant spec (fields + pace). Absent =
  // ephemeral field-set events resync; present = the shared-core variant in
  // live-delivery-ephemeral.ts delivers projected cells honoring the spec.
  ephemeralDelivery?: EphemeralDeliveryInput | null;
}

export interface CoreActivation {
  activate(): Promise<number | undefined>;
  // Explicit non-terminal teardown for one subscription: detaches without
  // invoking the transport revoke. The connection and its other scopes stay
  // alive. Terminal removal (abort, error, auth denial, close) goes through
  // the core's removeSub path instead, which detaches then revokes once.
  // Absent on admission-denial shims that installed no subscription.
  unsubscribe?(): void;
}

export type CoreBootstrapResult =
  | { kind: 'snapshot'; snapshot: unknown; cursor: number }
  | { kind: 'revoked' };

export type CoreCatchupResult =
  | { kind: 'catchup'; envelopes: unknown[]; cursor: number | undefined }
  | { kind: 'revoked' };

export interface LiveDeliveryCore {
  bootstrap(input: { principal: Principal; scope: string; snapshot: (ctx: { principal: Principal; scope: string }) => unknown | Promise<unknown> }): Promise<CoreBootstrapResult>;
  catchup(input: { principal: Principal; scope: string; after?: number; document?: unknown }): Promise<CoreCatchupResult>;
  subscribe(input: CoreSubscribeInput): Promise<CoreActivation | undefined>;
  wake(scope: string): void;
  resync(scope: string, envelope: unknown): void;
  resyncScope(scope: string, envelope: unknown | ((scope: string) => unknown)): void;
  resyncEntity(entityName: string, envelopeForScope: (scope: string) => unknown, filter?: (scope: string) => boolean): void;
  // S5/A5 revocation contract (spec item 4): register a listener (S4/S6
  // adapters) notified on every revocation; returns an unsubscribe.
  onRevocation(listener: RevocationListener): () => void;
  // Publish a revocation for a principal + resource scope (see the contract in
  // live-fanout.mjs). The descriptor is normalized and validated first — a
  // malformed scope (unknown category, empty key, non-canonical principal key,
  // invalid entity scope syntax) throws RevocationScopeError before any listener
  // fires (finding 4). The publisher is wired into the MUTATION paths that
  // invalidate grants: a committed deletion (terminal removal) and every
  // delivery-time reauthorization denial publish through this seam, exactly once
  // per invalidation, and immediately re-authorize the AFFECTED subscriptions
  // (matching by scope key or principal key) — event-driven, so a revoked
  // reader's feed ends without waiting for the next event batch. An app mutation
  // handler (membership removal, principal status change) calls this directly.
  revoke(principal: Principal, resourceScope: RevocationResourceScope): void;
  close(): void;
  snapshot(input: { principal: Principal; scope: string }): Record<string, unknown>;
  exceedsCatchupLimit(scope: string, after: number, limit: number): boolean;
  // Pre-decode configured-budget check (event count OR stored bytes) for the replay owed after `after`.
  exceedsCatchupBudget(scope: string, after: number): boolean;
}

export type LiveScope =
  | Readonly<{ kind: 'resource'; entity: LiveEntityRecord; handle: ScopeHandle }>
  | Readonly<{ kind: 'collection'; entity: LiveEntityRecord }>;

// Classifies the two live revision key shapes. Collection delivery is added by
// #103; carrying its identity here keeps cursor and recovery callers from
// accidentally parsing a collection key as a row scope.
export function classifyLiveScope(scope: string, resolveEntity: (name: string) => LiveEntityRecord | undefined | null): LiveScope | null {
  const handle = tryParseScopeKey(scope);
  if (handle) {
    const entity = resolveEntity(handle.entity);
    return entity?.tier === 'live' ? Object.freeze({ kind: 'resource', entity, handle }) : null;
  }
  const entity = resolveEntity(scope);
  return entity?.tier === 'live' ? Object.freeze({ kind: 'collection', entity }) : null;
}

export function createLiveDeliveryCore({ db, entities, mayVerb, authorization, projectRecipient, createProjectRecipient, scopeVisible = () => true, log = null, maxCatchupEvents = DEFAULT_MAX_CATCHUP_EVENTS, maxCatchupBytes = DEFAULT_MAX_CATCHUP_BYTES }: LiveDeliveryCoreOptions): LiveDeliveryCore {
  if (!db) throw new Error('live-delivery-core: db is required');
  if (!entities) throw new Error('live-delivery-core: entities is required');
  if (!mayVerb) throw new Error('live-delivery-core: mayVerb is required');
  if (typeof projectRecipient !== 'function') throw new Error('live-delivery-core: projectRecipient must be a function');
  if (!Number.isSafeInteger(maxCatchupEvents) || maxCatchupEvents < 1 || maxCatchupEvents >= Number.MAX_SAFE_INTEGER) throw new TypeError('maxCatchupEvents must be a positive safe integer');
  if (!Number.isSafeInteger(maxCatchupBytes) || maxCatchupBytes < 1 || maxCatchupBytes >= Number.MAX_SAFE_INTEGER) throw new TypeError('maxCatchupBytes must be a positive safe integer');

  const resolveEntity = typeof entities === 'function' ? entities : (name: string) => entities.get(name);
  const subs = new Map<number, CoreSub>();
  const byScope = new Map<string, Set<number>>();
  let closed = false;
  // S5/A5 revocation contract: registered listeners (S4/S6 adapters) are fired
  // exactly once per published revocation, and the affected subscriptions are
  // re-authorized immediately (event-driven, not per-batch).
  const revocationListeners: RevocationListener[] = [];

  // ---- Wake-burst shared committed-batch read --------------------------------
  //
  // Every subscription on a scope re-runs readSince for its own cursor; a
  // scope with many subscribers decodes the same committed payloads once per
  // subscriber per wake (profiled at ~65% of the keystroke fanout path).
  // Committed _Log rows are append-only within an event-loop turn, so a read
  // of (scope, cursor) at committed cursor L is reproducible while L is
  // unchanged. Entries are invalidated TWO ways so a later mutation can never
  // be served stale:
  //   1. turn-scoped — the entry dies at the end of the event-loop turn it was
  //      filled in (setImmediate), so an erasure-directive rewrite (which does
  //      not change seq values), a retention prune of the tail, or any
  //      later-turn commit finds no entry;
  //   2. max-seq-validated — a hit additionally requires the scope's committed
  //      MAX(seq) (a _Log primary-key index seek) to equal the fill-time value,
  //      so an append that commits mid-turn (between the fill and a later
  //      subscription's read) misses and re-reads. This holds whether or not
  //      the appender maintains _Cursor.
  // The shared event objects are handed to each subscription's catchUp, which
  // already treats them as read-only (per-event project context is a frozen
  // shallow copy). Only frame-identical projection OUTPUT depends on decoder
  // purity, which the one log-row decoder guarantees.
  const sharedReads = new Map<string, { events: LogEvent[]; maxSeq: number; turn: number }>();
  const reauthRows = new Map<string, { raw: Record<string, unknown> | undefined; maxSeq: number; turn: number }>();
  const SHARED_READ_MAX_ENTRIES = 128;

  // Turn bookkeeping: every cache entry is stamped with the turn it was filled
  // in and dies when the turn ends. ONE shared setImmediate advances the turn
  // and clears both maps — no per-entry timers.
  let readTurn = 0;
  let turnEndScheduled = false;
  function scheduleTurnEnd(): void {
    if (turnEndScheduled) return;
    turnEndScheduled = true;
    setImmediate(() => { turnEndScheduled = false; readTurn += 1; sharedReads.clear(); reauthRows.clear(); });
  }

  function sharedReadMaxSeq(scope: string): number {
    const row = prepareCached<{ get(params: Record<string, unknown>): { maxSeq?: number | null } | undefined }>(db as never, 'SELECT MAX(seq) AS maxSeq FROM _Log WHERE scope = :scope').get({ scope });
    return typeof row?.maxSeq === 'number' ? row.maxSeq : 0;
  }

  // maxSeq is the committed MAX(seq) snapshot taken by the caller immediately
  // before the read (one probe per catchUp iteration, shared by the batch read
  // and the reauthorization row). A hit requires an unchanged turn AND an
  // unchanged maxSeq; population is cheap enough (Map set, shared timer) that
  // no subscriber-count gating is needed — one-shot catch-up storms and wake
  // bursts reuse the cache alike.
  function readSinceShared(scope: string, cursor: number, maxSeq: number, limit: number): LogEvent[] {
    // Limit is part of the cache identity: a budget+1 page must never satisfy a different page size (the +1 row is the hasMore proof).
    const key = `${scope}\u0000${cursor}\u0000${limit}`;
    const hit = sharedReads.get(key);
    if (hit && hit.turn === readTurn && hit.maxSeq === maxSeq) return hit.events;
    const events = readSincePage(db as never, scope, cursor, limit);
    sharedReads.set(key, { events, maxSeq, turn: readTurn });
    if (sharedReads.size > SHARED_READ_MAX_ENTRIES) { const oldest = sharedReads.keys().next().value; if (oldest !== undefined) sharedReads.delete(oldest); }
    scheduleTurnEnd();
    return events;
  }

  // Publish a revocation: fire the registered listeners once, then immediately
  // wake every affected subscription so it re-reads + re-authorizes NOW (no wait
  // for the next event batch). A woken subscription that then fails
  // reauthorization is terminated; it retains the revocation key in its wake set
  // so its termination does not re-publish (exactly-once per revocation event).
  // Each DISTINCT revocation event is added to a subscription's wake set — two
  // revocations published before its next catchUp are both re-authorized, never
  // collapsed into the last one (finding 5).
  function publishRevocation(principal: Principal, resourceScope: RevocationResourceScope): void {
    const key = revocationKeyOf(resourceScope);
    for (const listener of revocationListeners) {
      try { listener(principal, resourceScope); } catch { /* per-listener isolation */ }
    }
    for (const [subId, sub] of [...subs.entries()]) {
      if (!sub.active || !revocationMatchesSub(sub, resourceScope)) continue;
      if (sub.revokeWakes.has(key)) continue;
      sub.revokeWakes.add(key);
      if (sub.paused) {
        sub.dirty = true;
      } else if (sub.pending) {
        sub.dirty = true;
      } else {
        catchUp(subId).catch(() => {});
      }
    }
  }

  function onRevocation(listener: RevocationListener): () => void {
    revocationListeners.push(listener);
    return () => {
      const idx = revocationListeners.indexOf(listener);
      if (idx !== -1) revocationListeners.splice(idx, 1);
    };
  }

  // The public revocation seam (spec item 4): normalize + validate the descriptor
  // FIRST (finding 4 — a malformed descriptor throws RevocationScopeError before
  // any listener fires or any subscription is woken), then publish. Every
  // mutation/admission path that invalidates a grant routes through this one
  // function — the delivery-time reauthorization denials and committed deletions
  // in catchUp below, and any app mutation handler that calls revoke() directly.
  function revoke(principal: Principal, resourceScope: RevocationResourceScope): void {
    if (closed) return;
    publishRevocation(principal, normalizeRevocationScope(principal, resourceScope));
  }

  // Exactly-once entity-scope publish dedup lives in live-delivery-revocation.
  const scopeRevocations = createScopeRevocationPublisher((scope) => revoke(anonymous, { category: 'entity', key: scope }));
  function publishRevocationForScope(scope: string, lastSeq: number | null): void { scopeRevocations.publish(scope, lastSeq); }
  function prunePublishedRevocations(scope: string): void { scopeRevocations.prune(scope); }

  function entityRecord(name: string): LiveEntityRecord {
    const record = resolveEntity(name);
    if (!record) throw new Error(`unknown entity '${name}'`);
    return record;
  }

  function isLiveEntity(entityRec: LiveEntityRecord): boolean {
    return entityRec.tier === 'live';
  }

  function deliveryCursor(entityRec: LiveEntityRecord, scope: string): number {
    return isLiveEntity(entityRec) ? readRevision(db as never, scope) : readSeq(db, scope);
  }

  async function authorizeSnapshot(principal: Principal, scope: string): Promise<boolean> {
    const handle = tryParseScopeKey(scope);
    if (!handle) throw new Error(`invalid scope '${scope}'`);
    let entityRec: LiveEntityRecord;
    try {
      entityRec = entityRecord(handle.entity);
    } catch {
      log?.error?.('live', 'entity not found', { scope, entity: handle.entity });
      return false;
    }
    const auth = reauthFor(entityRec, principal, handle);
    if (!auth || !(await checkMayRow(entityRec, auth.row, principal))) {
      log?.error?.('live', 'bootstrap denied', { scope });
      return false;
    }
    return true;
  }

  async function bootstrap({ principal, scope, snapshot }: { principal: Principal; scope: string; snapshot: (ctx: { principal: Principal; scope: string }) => unknown | Promise<unknown> }): Promise<CoreBootstrapResult> {
    if (closed) throw new Error('live-delivery-core is closed');
    if (typeof snapshot !== 'function') throw new Error('live delivery bootstrap requires a snapshot function');
    if (!(await authorizeSnapshot(principal, scope))) return { kind: 'revoked' };
    // Close can land on the awaited authorization await. Recheck so a closed
    // core never returns recipient state.
    if (closed) throw new Error('live-delivery-core is closed');
    // A materializer may await recipient authorization. If a commit interleaves,
    // reject rather than return a snapshot/cursor pair from different states.
    const handle = tryParseScopeKey(scope)!;
    const before = deliveryCursor(entityRecord(handle.entity), scope);
    const value = await snapshot({ principal, scope });
    const cursor = deliveryCursor(entityRecord(handle.entity), scope);
    // A materializer is a synchronous read projection. Letting it commit while
    // materializing would make its returned state and cursor incomparable.
    if (cursor !== before) throw new Error('live delivery snapshot function must not change its committed cursor');
    // Authorization can await application policy. Recheck after the synchronous
    // snapshot/cursor pair so a revocation during the first check never returns
    // recipient state; a later committed change is caught up from this cursor.
    if (!(await authorizeSnapshot(principal, scope))) return { kind: 'revoked' };
    if (closed) throw new Error('live-delivery-core is closed');
    return { kind: 'snapshot', snapshot: value, cursor };
  }

  function snapshot({ principal, scope }: { principal: Principal; scope: string }): Record<string, unknown> {
    const handle = tryParseScopeKey(scope);
    if (!handle) throw new Error(`invalid scope '${scope}'`);
    const entityRec = entityRecord(handle.entity);
    const auth = reauthFor(entityRec, principal, handle);
    if (!auth) throw deniedError(scope);
    return auth.row;
  }

  function exceedsCatchupLimit(scope: string, after: number, limit: number): boolean {
    return Number(db.prepare('SELECT COUNT(*) AS count FROM _Log WHERE scope = :scope AND seq > :after').get({ scope, after })?.count ?? 0) > limit;
  }

  // Bounds stored history materialization. Projected envelope expansion (full current row per lifecycle envelope) is byte-accounted during projection in catchUp against this same byte budget (#332 P1-2): past it, projection stops and the batch demotes to a resync envelope. The transport 1 MiB frame check remains the per-frame backstop on top.
  function exceedsCatchupBudget(scope: string, after: number): boolean { const b = historyBudget(db as never, scope, after); return b.count > maxCatchupEvents || b.storedBytes > maxCatchupBytes; }

  // ---- Wake-burst shared reauthorization row ---------------------------------
  //
  // reauthFor runs once per subscription per batch and its SELECT materializes
  // the full row (a 4k-word document body, profiled at ~27% of the remaining
  // fanout path) for every subscriber. For HISTORY-tier entities the shared
  // by-PK row fetch below reuses the same two-way invalidation as the
  // committed-batch read: turn-scoped plus MAX(seq)-validated. That rides one
  // invariant of the delivery core: a history-tier row change is applied in the
  // SAME transaction as its scope's committed events, so MAX(seq) unchanged
  // within a turn implies the row is unchanged. Visibility (scopeFilter) stays
  // per-principal and runs as a payload-free probe; hydrate stays per-principal
  // and receives a fresh shallow copy, so a hydrate that mutates its input
  // cannot contaminate the shared row. Live-tier entities keep the original
  // single-query path: their rows change transactionally with _LiveRevision
  // bumps, which MAX(seq) over _Log cannot observe.
  function reauthRowShared(entityRec: LiveEntityRecord, handle: ScopeHandle, maxSeq: number): Record<string, unknown> | undefined {
    const key = `${entityRec.name}\u0000${handle.id}`;
    const hit = reauthRows.get(key);
    if (hit && hit.turn === readTurn && hit.maxSeq === maxSeq) return hit.raw;
    const raw = db.prepare(`SELECT * FROM ${entityRec.name} WHERE id = :id`).get({ id: handle.id }) as Record<string, unknown> | undefined;
    reauthRows.set(key, { raw, maxSeq, turn: readTurn });
    if (reauthRows.size > SHARED_READ_MAX_ENTRIES) {
      const oldest = reauthRows.keys().next().value;
      if (oldest !== undefined) reauthRows.delete(oldest);
    }
    scheduleTurnEnd();
    return raw;
  }

  // maxSeq: the caller's MAX(seq) snapshot (catchUp's iteration probe). When
  // absent — one-shot admission paths — the row fetch is direct and uncached.
  function reauthFor(entityRec: LiveEntityRecord, principal: Principal, handle: ScopeHandle, allowDeletedAnchor = false, maxSeq?: number): { row: Record<string, unknown>; terminal: boolean } | null {
    try {
      if (!scopeVisible({ entity: entityRec, principal, scope: handle })) return null;
      const { sql: where, params: scopeParams } = entityRec.scopeFilter(principal);
      let current: Record<string, unknown> | undefined;
      if (isLiveEntity(entityRec)) {
        current = db.prepare(`SELECT * FROM ${entityRec.name} AS t0 WHERE ${where} AND t0.id = :id`).get({ ...scopeParams, id: handle.id }) as Record<string, unknown> | undefined;
      } else {
        const shared = maxSeq === undefined
          ? db.prepare(`SELECT * FROM ${entityRec.name} WHERE id = :id`).get({ id: handle.id }) as Record<string, unknown> | undefined
          : reauthRowShared(entityRec, handle, maxSeq);
        if (shared) {
          const visible = db.prepare(`SELECT 1 AS visible FROM ${entityRec.name} AS t0 WHERE ${where} AND t0.id = :id LIMIT 1`).get({ ...scopeParams, id: handle.id });
          if (visible) current = shared;
        }
      }
      const anchored = allowDeletedAnchor && !current
        ? readDeletedRowAnchor(db as Parameters<typeof readDeletedRowAnchor>[0], entityRec.name, handle.id)
        : undefined;
      const raw = current ?? (anchored && typeof anchored === 'object' && !Array.isArray(anchored)
        ? anchored as Record<string, unknown>
        : undefined);
      if (!raw) return null;
      // When hydrate is explicitly declared as a non-function (undefined/null),
      // fail closed — no raw row fallback. When hydrate is absent (compiled
      // entities without bind), use the raw row directly.
      if ('hydrate' in entityRec && typeof entityRec.hydrate !== 'function') return null;
      // A shallow copy isolates the shared cached row from hydrate mutation.
      const hydrateInput = isLiveEntity(entityRec) ? raw : { ...raw };
      const row = typeof entityRec.hydrate === 'function' ? entityRec.hydrate(hydrateInput, principal) : hydrateInput;
      if (row === null || row === undefined) return null;
      return { row, terminal: allowDeletedAnchor && !current };
    } catch (err) {
      log?.error?.('live', 'reauthFor failed', { scope: handle.key, err: String(err) });
      return null;
    }
  }

  // Dependency-bound alias of the one subscribe admission. The policy itself
  // lives in admitSubscribeRow (live-fanout.ts), shared with subscribe-time
  // admission, the public delivery seam, and the fan-out re-checks — so there is
  // no second adapter/mayRow decision path inside the core.
  function checkMayRow(entityRec: LiveEntityRecord, row: Record<string, unknown>, principal: Principal): Promise<boolean> { return admitSubscribeRow(entityRec, row, principal, { mayVerb, authorization }); }

  // Delayed-flush re-authorization for the ephemeral-cells variant (#68):
  // the CURRENT row must still admit this principal (subscribe) and still
  // let them read the buffered field before any paced cells are delivered.
  async function reauthorizeEphemeral(sub: CoreSub, field: string): Promise<boolean> {
    const handle = tryParseScopeKey(sub.scope);
    if (!handle) return false;
    const auth = reauthFor(sub.entityRec, sub.principal, handle);
    if (!auth || !(await checkMayRow(sub.entityRec, auth.row, sub.principal))) return false;
    const readable = await readableFieldNames(sub.entityRec as never, auth.row, sub.principal, authorization);
    return readable.has(field);
  }

  // Shared internal detach: marks the subscription inactive, detaches its abort
  // listener, and removes it from the registries. Both lifecycle paths share it
  // — an explicit per-scope unsubscribe detaches without any transport revoke,
  // while the terminal path (removeSub) follows detach with revoke exactly once.
  function detachSub(subId: number): CoreSub | undefined {
    const sub = subs.get(subId);
    if (!sub) return undefined;
    sub.active = false;
    sub.ephemeralGate?.dispose();
    sub.collection?.close();
    if (sub.signal && typeof sub.signal.removeEventListener === 'function') {
      try { sub.signal.removeEventListener('abort', sub._abortHandler as () => void); } catch { /* ignore */ }
    }
    subs.delete(subId);
    const set = byScope.get(sub.scope);
    if (set) {
      set.delete(subId);
      if (set.size === 0) byScope.delete(sub.scope);
    }
    // With no subscriber left on this scope, its dedup keys have nothing left
    // to deduplicate against — drop them so a permanently revoked scope cannot
    // accumulate entries in publishedRevocations.
    if (!byScope.has(sub.scope)) prunePublishedRevocations(sub.scope);
    return sub;
  }

  // Singular terminal lifecycle: every terminal removal path (read/projection/
  // delivery error, terminal removal, abort, close) flows through here. It
  // detaches then invokes the transport revoke exactly once so SSE ends and its
  // capacity releases. The subs.get guard makes later removals, aborts, and
  // close() calls no-ops, so nothing double-releases.
  function removeSub(subId: number): void {
    const sub = detachSub(subId);
    if (!sub) return;
    try { sub.revoke?.(); } catch { /* transport lifecycle callbacks are isolated */ }
  }

  async function catchUp(subId: number): Promise<void> {
    const sub = subs.get(subId);
    if (!sub || !sub.active) return;
    if (sub.paused) {
      sub.dirty = true;
      return;
    }
    sub.pending = true;
    try {
      // The number of re-authorization iterations owed to consumed revocation
      // keys in THIS catchUp invocation. A subscription woken by two distinct
      // revocations re-authorizes once per key (finding 5); while owed
      // iterations remain the catchUp is "revocation-driven", so a denial is
      // never re-published (the denial is the manifestation of a published
      // revocation — exactly once per revocation event).
      let revocationsOwed = 0;
      while (true) {
        if (!sub.active) return;
        sub.dirty = false;
        // Consume the pending revocation wake set. Distinct revocation events
        // are retained (a set, never a single marker that collapses into the
        // last one); each owned key below buys one re-authorization iteration.
        const pendingRevocations = [...sub.revokeWakes];
        sub.revokeWakes.clear();
        revocationsOwed += pendingRevocations.length;
        const revocationDriven = revocationsOwed > 0;
        if (sub.collection) {
          const revision = readRevision(db as never, sub.scope);
          if (!sub.collectionInitialized || revision !== sub.cursor) {
            try {
              await sub.collection.notify(revision);
            } catch (err) {
              log?.error?.('live', 'collection delivery failed', { scope: sub.scope, err: String(err) });
              removeSub(subId);
              throw err;
            }
            if (!sub.active) return;
            sub.collectionInitialized = true;
            sub.cursor = revision;
          }
          revocationsOwed -= 1;
          if (sub.dirty || revocationsOwed > 0) continue;
          return;
        }
        const handle = tryParseScopeKey(sub.scope);
        if (!handle) { removeSub(subId); log?.error?.('live', 'invalid scope', { scope: sub.scope }); throw new Error(`invalid scope '${sub.scope}'`); }
        if (isLiveEntity(sub.entityRec)) {
          // Live-tier rows have no _Log history. A revision says only that the
          // current authorized state changed, so this projects the newest row
          // once instead of reconstructing intermediate mutations.
          const revision = readRevision(db as never, sub.scope);
          const resyncEnvelope = sub.resyncEnvelope;
          const auth = reauthFor(sub.entityRec, sub.principal, handle, true);
          if (auth) prunePublishedRevocations(sub.scope);
          if (!auth || !(await checkMayRow(sub.entityRec, auth.row, sub.principal))) {
            if (!revocationDriven) publishRevocationForScope(sub.scope, revision || null);
            removeSub(subId); log?.error?.('live', 'reauth denied', { scope: sub.scope }); return;
          }
          if (!sub.active) return;
          if (revision === sub.cursor && !resyncEnvelope) {
            revocationsOwed -= 1;
            if (sub.dirty || revocationsOwed > 0) continue;
            return;
          }
          const batch: unknown[] = resyncEnvelope ? [resyncEnvelope] : [];
          if (revision !== sub.cursor) {
            const event = Object.freeze({
              scope: sub.scope,
              seq: revision,
              eventType: `${sub.entityRec.name}.${auth.terminal ? 'removed' : 'updated'}`,
              type: `${sub.entityRec.name}.${auth.terminal ? 'removed' : 'updated'}`,
              committedAt: new Date().toISOString(),
            });
            try {
              const projected = await sub.projectRecipient(Object.freeze({
                entity: sub.entityRec,
                event,
                principal: sub.principal,
                // The anchor proves deletion-time admission but is never current
                // state: terminal output is an absence projection only.
                row: auth.terminal ? null : auth.row,
                scope: sub.scope,
                document: sub.document ?? null,
              }));
              if (!Array.isArray(projected)) throw new Error('projectRecipient must return an array');
              batch.push(...projected);
            } catch (err) {
              log?.error?.('live', 'projectRecipient threw', { scope: sub.scope, seq: revision, err: String(err) });
              removeSub(subId);
              throw new Error(`projectRecipient threw for scope '${sub.scope}' seq ${revision}`);
            }
          }
          if (batch.length > 0) {
            try {
              await sub.deliver(batch);
            } catch (err) {
              log?.error?.('live', 'delivery callback threw', { scope: sub.scope, err: String(err) });
              removeSub(subId);
              throw new Error(`delivery callback threw for scope '${sub.scope}'`);
            }
            if (resyncEnvelope && sub.resyncEnvelope === resyncEnvelope) sub.resyncEnvelope = null;
          }
          if (!sub.active) return;
          sub.cursor = revision;
          if (auth.terminal) {
            if (!revocationDriven) publishRevocationForScope(sub.scope, revision || null);
            removeSub(subId);
            return;
          }
          revocationsOwed -= 1;
          if (sub.dirty || revocationsOwed > 0) continue;
          return;
        }
        // One committed MAX(seq) snapshot for this iteration, taken in the
        // same synchronous stretch as both shared reads it validates.
        const maxSeq = sharedReadMaxSeq(sub.scope);
        const auth = reauthFor(sub.entityRec, sub.principal, handle, false, maxSeq);
        // A successful reauthorization means the grant exists again — stale
        // invalidation dedup keys for this scope must not suppress a FUTURE
        // invalidation.
        if (auth) prunePublishedRevocations(sub.scope);
        // Budget pre-check (#332): an authorized replay past the count/stored-bytes budget resyncs below without decoding the page; an unauthenticated catch-up still reads the capped page to classify terminal removals.
        const overCatchupBudget = auth ? exceedsCatchupBudget(sub.scope, sub.cursor) : false;
        let events: Array<{ seq: number } & Readonly<Record<string, unknown>>> = [];
        // Bounded page (#332): budget+1 rows; the extra row proves a longer history exists (hasMore).
        if (!overCatchupBudget) {
          try {
            events = readSinceShared(sub.scope, sub.cursor, maxSeq, maxCatchupEvents + 1) as unknown as Array<{ seq: number } & Readonly<Record<string, unknown>>>;
          } catch (err) {
            log?.error?.('live', 'readSince failed', { scope: sub.scope, cursor: sub.cursor, err: String(err) });
            removeSub(subId);
            throw new Error(`readSince failed for scope '${sub.scope}'`);
          }
        }
        // A removal deletes its authorization subject, so it cannot be re-authorized against a current row; only terminal removals for this entity may project, and that subscription is then removed without acking withheld events.
        const hasMore = events.length > maxCatchupEvents;
        // Fail closed on a truncated page: unseen rows could be non-terminal, so hasMore never classifies terminal-removal-only.
        const terminalRemoval = !auth && !hasMore && events.length > 0 && events.every((event) => isTerminalRemovalEvent(event.eventType ?? event.type, sub.entityRec.name));
        const deliverableEvents = auth || terminalRemoval ? events : [];
        if (!auth && !terminalRemoval) {
          // Reauthorization denied: publish the revocation exactly once for this state (unless this wake already was one) so listeners hear it and sibling subscriptions re-authorize immediately.
          if (!revocationDriven) publishRevocationForScope(sub.scope, events.length > 0 ? events[events.length - 1].seq : null);
          removeSub(subId); log?.error?.('live', 'reauth denied', { scope: sub.scope }); return;
        }
        if (auth && !(await checkMayRow(sub.entityRec, auth.row, sub.principal))) {
          if (!revocationDriven) publishRevocationForScope(sub.scope, events.length > 0 ? events[events.length - 1].seq : null);
          removeSub(subId); log?.error?.('live', 'subscribe denied', { scope: sub.scope }); return;
        }
        if (!sub.active) return;
        const deliverResyncOnly = async (pendingResync: unknown): Promise<void> => { // the one over-budget recovery (#332): resync envelope only, cursor unmoved
          const envelope = pendingResync ?? { type: 'resync', entity: handle.entity, id: handle.id, seq: sub.cursor, reason: 'recipient-snapshot-required' };
          try { await sub.deliver([envelope]); }
          catch (err) { log?.error?.('live', 'delivery callback threw', { scope: sub.scope, err: String(err) }); removeSub(subId); throw new Error(`delivery callback threw for scope '${sub.scope}'`); }
          sub.ephemeralGate?.drain({ discard: true }); sub.ephemeralGate?.account([envelope]);
          if (pendingResync && sub.resyncEnvelope === pendingResync) sub.resyncEnvelope = null;
        };
        // Catch-up budget (#332): re-authorized (terminal-removal batches bypass). Over-budget: deliver only the resync envelope, cursor unmoved. The pre-decode arm skips the page read entirely; the post-read arm still catches commits landing during reauthorization.
        if (auth && (overCatchupBudget || (events.length > 0 && (hasMore || exceedsCatchupBudget(sub.scope, sub.cursor))))) {
          await deliverResyncOnly(sub.resyncEnvelope);
          return;
        }
        const resyncEnvelope = sub.resyncEnvelope;
        if (events.length === 0 && !resyncEnvelope) {
          revocationsOwed -= 1;
          if (sub.dirty || revocationsOwed > 0) continue;
          return;
        }
        const batch: unknown[] = resyncEnvelope ? [resyncEnvelope] : [];
        // Projected-byte budget (#332 P1-2): re-authorized batches only (terminal removals bypass, like the stored arms). Each projected envelope is serialized once for accounting — the transport serializes it again on send, but crossing the budget stops projecting the rest instead of materializing the whole expanded batch. An envelope that cannot serialize cannot be transported, so it demotes the same way.
        let projectedBytes = 0; let projectedOverBudget = false;
        for (const event of deliverableEvents) {
          if (!sub.active) return;
          const ctx = Object.freeze({ entity: sub.entityRec, event: Object.freeze({ ...event }), principal: sub.principal, row: auth?.row, scope: sub.scope, document: sub.document ?? null, ephemeralDelivery: sub.ephemeralSpec });
          let projected: unknown;
          try {
            projected = await sub.projectRecipient(ctx);
          } catch (err) {
            log?.error?.('live', 'projectRecipient threw', { scope: sub.scope, seq: event.seq, err: String(err) });
            removeSub(subId);
            throw new Error(`projectRecipient threw for scope '${sub.scope}' seq ${event.seq}`);
          }
          if (!sub.active) return;
          if (!Array.isArray(projected)) {
            log?.error?.('live', 'projectRecipient must return an array', { scope: sub.scope, seq: event.seq });
            removeSub(subId);
            throw new Error(`projectRecipient must return an array for scope '${sub.scope}' seq ${event.seq}`);
          }
          // Ephemeral-cells variant (#68): a builder-gated ephemeral envelope
          // routes through the per-subscription pace gate (buffered/coalesced,
          // or an accounted skip); any other envelope first drains owed
          // coalesced buffers so wire order stays commit order.
          const gate = sub.ephemeralGate;
          const ephField = gate && projected.length <= 1
            ? ephemeralFieldSetField(sub.entityRec, event.eventType ?? event.type)
            : null;
          let appended: unknown[];
          if (ephField && projected.length === 0) { gate!.noteSkipped(event.seq); appended = []; }
          else if (ephField && isEphemeralCellsEnvelope(projected[0], ephField, event.eventType ?? event.type)) appended = gate!.offer(ephField, projected[0] as Record<string, unknown>);
          else appended = gate ? [...gate.drain({ discard: terminalRemoval }), ...gate.account(projected)] : projected;
          batch.push(...appended);
          if (auth && !projectedOverBudget) {
            for (const envelope of appended) {
              try { projectedBytes += Buffer.byteLength(JSON.stringify(envelope)); }
              catch (err) { log?.error?.('live', 'projected envelope is not serializable; demoting batch to resync', { scope: sub.scope, err: String(err) }); projectedOverBudget = true; break; }
              if (projectedBytes > maxCatchupBytes) { projectedOverBudget = true; break; }
            }
            if (projectedOverBudget) break;
          }
        }
        if (!sub.active) return;
        if (projectedOverBudget) { await deliverResyncOnly(resyncEnvelope); return; }
        // Cursor advances only after successful delivery. If the deliver callback
        // rejects (e.g. WebSocket closed), the subscription is removed, cursor
        // stays at the previous value, and a resubscribe re-delivers the event.
        if (batch.length > 0) {
          try {
            await sub.deliver(batch);
          } catch (err) {
            log?.error?.('live', 'delivery callback threw', { scope: sub.scope, err: String(err) });
            removeSub(subId);
            throw new Error(`delivery callback threw for scope '${sub.scope}'`);
          }
          if (resyncEnvelope && sub.resyncEnvelope === resyncEnvelope) sub.resyncEnvelope = null;
        }
        if (!sub.active) return;
        if (terminalRemoval) {
          // The authorization subject is gone. A terminal removal is the only
          // allowed output, and this subscription cannot acknowledge unrelated
          // earlier events that were withheld by the fail-closed filter.
          // THE MUTATION PATH (workbench#75 review BLOCKER): a committed
          // deletion invalidates every subscription's grant on this scope.
          // Publish the revocation exactly once per (scope, removal seq) —
          // the synchronous dedup guards concurrent deliveries of the same
          // removal, and a revocation-woken catchUp (revocationDriven) skips
          // because its publish already happened — before delivering the
          // terminal removal, so S4/S6 listeners hear the deletion immediately.
          if (!revocationDriven) publishRevocationForScope(sub.scope, events[events.length - 1].seq);
          sub.cursor = events[events.length - 1].seq;
          removeSub(subId);
          return;
        }
        // Advance cursor past the last event we processed (even if projection
        // returned empty — the events were acknowledged).
        if (events.length > 0) sub.cursor = events[events.length - 1].seq;
        revocationsOwed -= 1;
        if (sub.dirty || revocationsOwed > 0) continue;
        return;
      }
    } catch (err) {
      // Outermost catchUp re-throws; a re-entrant call from finally must not swallow either — the subscriber learns via the promise or the removal below.
      const sub = subs.get(subId);
      if (sub) {
        // The sub is still active but the loop aborted — remove it.
        removeSub(subId);
      }
      throw err;
    } finally {
      const sub = subs.get(subId);
      if (sub) {
        sub.pending = false;
        if (sub.active) void sub.ephemeralGate?.flushOwed();
        if (sub.active && sub.dirty) {
          catchUp(subId).catch(() => {
            // nested catchUp failure — subscription already removed
          });
        }
      }
    }
  }

  async function subscribe({ principal, scope, after = 0, signal, deliver, revoke = null, paused = false, allowTerminal = false, document = null, rule, ephemeralDelivery = null }: CoreSubscribeInput): Promise<CoreActivation | undefined> {
    if (closed) throw new Error('live-delivery-core is closed');
    if (signal?.aborted) return;
    const parsedHandle = tryParseScopeKey(scope);
    const liveScope = parsedHandle ? null : classifyLiveScope(scope, resolveEntity);
    if (!parsedHandle && !liveScope) {
      log?.error?.('live', 'invalid scope', { scope });
      throw new Error(`invalid scope '${scope}'`);
    }
    if (typeof after !== 'number' || !Number.isSafeInteger(after) || after < 0) {
      throw new Error(`after must be a nonnegative safe integer, got ${after}`);
    }
    if (typeof deliver !== 'function') {
      throw new Error('deliver must be a function');
    }
    const entityRec = parsedHandle ? entityRecord(parsedHandle.entity) : liveScope!.entity;
    const isCollection = !parsedHandle;
    if (isCollection && !rule) throw new Error(`collection scope '${scope}' requires a rule`);
    const handle = parsedHandle;
    // Named ephemeral-cells variant selection (#68): validated before install
    // so an unlawful pace/variant rejects fail-closed, never half-selects.
    const ephemeralSpec = resolveEphemeralDeliverySpec(ephemeralDelivery);
    let auth = handle ? reauthFor(entityRec, principal, handle) : null;
    if (!isCollection && !auth) {
      const terminalAuth = isLiveEntity(entityRec) ? reauthFor(entityRec, principal, parsedHandle!, true) : null;
      // Page-capped (#332): a hasMore page denies the terminal path (unseen rows could be non-terminal).
      const unread = allowTerminal && !isLiveEntity(entityRec) ? readSincePage(db as never, scope, after, maxCatchupEvents + 1) : [];
      if (terminalAuth && terminalAuth.terminal && readRevision(db as never, scope) > after) {
        auth = terminalAuth;
      } else if (unread.length > 0 && unread.length <= maxCatchupEvents && unread.every((event) => isTerminalRemovalEvent(event.eventType, entityRec.name))) {
        // A catch-up may begin immediately after deletion. Only a fully
        // contiguous suffix of this anchor's terminal removals is safe to
        // deliver without a current authorization row.
      } else {
        log?.error?.('live', 'subscribe denied', { scope });
        throw deniedError(scope);
      }
    }
    if (auth && !(await checkMayRow(entityRec, auth.row, principal))) {
      log?.error?.('live', 'subscribe denied', { scope });
      throw deniedError(scope);
    }
    // Close can land on the awaited admission await. Recheck before insertion
    // so a closed core never installs a stranded subscription.
    if (closed) throw new Error('live-delivery-core is closed');
    const subId = generateSubId();
    const sub: CoreSub = {
      entityRec,
      principal,
      deliver,
      revoke,
      signal,
      cursor: after,
      pending: false,
      dirty: false,
      paused,
      scope,
      active: true,
      document,
      ephemeralSpec,
      ephemeralGate: null,
      projectRecipient: createProjectRecipient?.() ?? projectRecipient,
      revokeWakes: new Set(),
    };
    if (ephemeralSpec && !isCollection && !isLiveEntity(entityRec)) {
      sub.ephemeralGate = createEphemeralPaceGate(ephemeralSpec, {
        deliver: async (envelopes) => { await sub.deliver(envelopes); },
        reauthorize: (field) => reauthorizeEphemeral(sub, field),
        onDenied: () => removeSub(subId),
        isActive: () => sub.active,
        isPending: () => sub.pending,
      });
    }
    if (isCollection) {
      sub.collection = createCollectionSubscription({
        db,
        entity: entityRec,
        principal,
        rule: rule!,
        mayVerb: mayVerb!,
        authorization,
        // S3/A7: the wire envelope for a collection refresh is the shared
        // `state`/`state-invalidate` grammar — never the storage-tier
        // `collection` shape. `catchUp` reads the revision once and threads
        // it through `notify` (#166): re-reading it here, at delivery time,
        // could name a revision committed after the rows were projected —
        // the envelope would claim seq R+1 for R's rows, the cursor would
        // advance past the follow-up delta, and a Replay-decision client
        // would drop that delta as a duplicate and stay stale. A delivery
        // without the threaded revision fails loudly rather than silently
        // re-reading a possibly newer revision here.
        deliver: (change, revision) => {
          if (revision === undefined) throw new Error('collection delivery requires the revision read once by catchUp (#166)');
          return sub.deliver([collectionDeliveryEnvelope(change, { entityName: entityRec.name, revision })]);
        },
      });
      sub.collectionInitialized = false;
    }
    subs.set(subId, sub);
    let set = byScope.get(scope);
    if (!set) { set = new Set(); byScope.set(scope, set); }
    set.add(subId);
    if (signal) {
      const handler = () => { removeSub(subId); };
      sub._abortHandler = handler;
      signal.addEventListener('abort', handler, { once: true });
      if (signal.aborted) {
        removeSub(subId);
        throw new Error('subscription aborted');
      }
    }
    async function activate(): Promise<number | undefined> {
      const current = subs.get(subId);
      if (!current || !current.active) return;
      if (!current.activation) {
        current.activation = (async () => {
          current.paused = false;
          try {
            await catchUp(subId);
          } catch (err) {
            removeSub(subId);
            throw err;
          }
          return current.cursor;
        })();
      }
      return current.activation;
    }
    if (paused) return { activate, unsubscribe: () => detachSub(subId) };
    if (closed) {
      removeSub(subId);
      throw new Error('live-delivery-core is closed');
    }
    await activate();
  }

  async function wake(scope: string): Promise<void> {
    if (closed) return;
    const set = byScope.get(scope);
    if (!set) return;
    for (const subId of set) {
      const sub = subs.get(subId);
      if (!sub || !sub.active) continue;
      if (sub.paused) {
        sub.dirty = true;
        continue;
      }
      if (sub.pending) {
        sub.dirty = true;
      } else {
        catchUp(subId).catch(() => {});
      }
    }
  }

  function resync(scope: string, envelope: unknown): void {
    if (closed) return;
    const set = byScope.get(scope);
    if (!set) return;
    for (const subId of [...set]) {
      const sub = subs.get(subId);
      if (!sub || !sub.active) continue;
      sub.resyncEnvelope = envelope;
      sub.dirty = true;
      if (!sub.paused && !sub.pending) catchUp(subId).catch(() => {});
    }
  }

  function resyncScope(scope: string, envelopeOrFactory: unknown | ((scope: string) => unknown)): void {
    if (closed) return;
    const set = byScope.get(scope);
    if (!set || set.size === 0) return;
    const envelope = typeof envelopeOrFactory === 'function'
      ? (envelopeOrFactory as (scope: string) => unknown)(scope)
      : envelopeOrFactory;
    resync(scope, envelope);
  }

  function resyncEntity(entityName: string, envelopeForScope: (scope: string) => unknown, filter?: (scope: string) => boolean): void {
    if (closed) return;
    const matchedScopes = new Set<string>();
    for (const sub of subs.values()) {
      if (!sub.active || sub.entityRec.name !== entityName) continue;
      if (filter && !filter(sub.scope)) continue;
      matchedScopes.add(sub.scope);
    }
    for (const scope of matchedScopes) {
      resync(scope, envelopeForScope(scope));
    }
  }

  function close(): void {
    closed = true;
    // Revoke every active subscription so transport skins (SSE ends its
    // response only via revoke) release their connections. Marking inactive
    // without revoking left sockets open and pinned server.close() forever.
    for (const subId of [...subs.keys()]) {
      removeSub(subId);
    }
    subs.clear();
    byScope.clear();
    scopeRevocations.clear();
    sharedReads.clear();
    reauthRows.clear();
  }

  async function catchup({ principal, scope, after = 0, document = null }: { principal: Principal; scope: string; after?: number; document?: unknown }): Promise<CoreCatchupResult> {
    if (!Number.isSafeInteger(after) || after < 0) {
      throw new Error(`after must be a nonnegative safe integer, got ${after}`);
    }
    const authorized = await authorizeSnapshot(principal, scope);
    // Close can land on the awaited admission await. Recheck so a closed core
    // never installs the paused catch-up subscription.
    if (closed) throw new Error('live-delivery-core is closed');
    if (!authorized) {
      const handle = tryParseScopeKey(scope);
      const entityRec = handle ? resolveEntity(handle.entity) : null;
      const terminalAuth = entityRec && handle && isLiveEntity(entityRec)
        ? reauthFor(entityRec, principal, handle, true)
        : null;
      // Page-capped (#332): a hasMore page denies the terminal path below.
      const unread = entityRec && !isLiveEntity(entityRec) ? readSincePage(db as never, scope, after, maxCatchupEvents + 1) : [];
      if (terminalAuth?.terminal && readRevision(db as never, scope) > after && await checkMayRow(entityRec!, terminalAuth.row, principal)) {
        // The deletion anchor authorizes exactly one terminal absence delivery.
      } else if (!entityRec || unread.length === 0 || unread.length > maxCatchupEvents || !unread.every((event) => isTerminalRemovalEvent(event.eventType, entityRec.name))) {
        return { kind: 'revoked' };
      }
    }
    const controller = new AbortController();
    const envelopes: unknown[] = [];
    let revoked = false;
    let activation: CoreActivation | undefined;
    try {
      activation = await subscribe({
        principal,
        scope,
        after,
        signal: controller.signal,
        paused: true,
        deliver: async (batch: unknown[]) => { envelopes.push(...batch); },
        revoke: () => { revoked = true; },
        allowTerminal: true,
        document,
      });
    } catch (error) {
      controller.abort();
      if ((error as { code?: unknown } | null | undefined)?.code === 'live-delivery-revoked') return { kind: 'revoked' };
      throw error;
    }
    try {
      const cursor = await activation!.activate();
      // A terminal removal delivers its removal envelope first and only then
      // revokes through the one removal path (the row is gone, so the stream
      // legitimately ends). That post-delivery revoke must not turn a delivered
      // catch-up into a revocation — only a revoke that delivered nothing is a
      // genuine revocation (admission/reauth denial before any envelope).
      return revoked && envelopes.length === 0 ? { kind: 'revoked' } : { kind: 'catchup', envelopes, cursor };
    } finally {
      controller.abort();
    }
  }

  return { bootstrap, catchup, subscribe, wake, resync, resyncScope, resyncEntity, onRevocation, revoke, close, snapshot, exceedsCatchupLimit, exceedsCatchupBudget };
}
