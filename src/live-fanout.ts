// Live fan-out registry — scope-keyed subscription registry, caret interest,
// and revocation eviction for live connections.
//
// W5 slice 2: registry is keyed by scope string (e.g. "Entity:id" for
// per-entity, "project:p1" for coarse). The old entity→id→conn map
// is retired — per-entity is a degenerate scope, not a separate path.
//
// Issue #68 retired the emit loop that used to live here: committed and
// ephemeral event DELIVERY now happens only through the shared
// live-delivery core (lifecycle + the named ephemeral-cells variant),
// which re-reads the log, re-authorizes, projects, and paces per
// subscription. This module keeps the connection registry the transports
// drive (subscribe/unsubscribe bookkeeping, caret-interest notification,
// revocation eviction) plus the one subscribe-row admission authority
// (`admitSubscribeRow`) every delivery path consults. It owns no delivery:
// `conn.send` is never called from here.
//
// This module also owns the shared live-delivery type vocabulary (entity
// records, connections, database, fan-out handles) that the admission,
// connection, core, and public delivery modules all consume.

import type { Principal } from './principal.ts';
import { principalKeyOf } from './principal.ts';
import { mayRow } from './row-grant.ts';
import type { PaceProfile } from './field-pace.ts';
import { scopeOf, tryParseScopeKey } from './scope-handle.ts';
import type { AuthorizationAdapter } from './authorization-adapter.ts';

// ---- Shared live-delivery type vocabulary ---------------------------------

export interface FieldDescriptor {
  kind?: string;
  type?: string;
  [key: string]: unknown;
}

/** The subset of a compiled entity record the live-delivery seams rely on. */
export interface LiveEntityRecord {
  name: string;
  tier?: 'history' | 'live';
  fields?: Record<string, FieldDescriptor>;
  scopeFilter(principal: Principal): { sql: string; params: Readonly<Record<string, unknown>> };
  hydrate?(raw: unknown, principal: Principal): Record<string, unknown> | null | undefined;
  findById?(id: string, principal: unknown): Record<string, unknown> | null | undefined;
  [key: string]: unknown;
}

export type MayVerb = (
  entity: LiveEntityRecord,
  verb: string,
  row: Record<string, unknown> | null | undefined,
  principal: Principal,
) => boolean | Promise<boolean>;

// A row read from the SQLite layer. The optional lastSeq keeps the shape
// compatible with cursor.ts's narrow CursorDatabase contract.
export interface LiveRow extends Record<string, unknown> {
  lastSeq?: number;
}

export interface LiveStatement {
  run(...params: unknown[]): { changes: number | bigint };
  get(...params: unknown[]): LiveRow | undefined;
  all(...params: unknown[]): LiveRow[];
}

export interface LiveDatabase {
  prepare(sql: string): LiveStatement;
  exec(sql: string): void;
}

/** Structural connection contract — the LiveConnection class satisfies it. */
export interface LiveConn {
  readonly id: string;
  readonly closed: boolean;
  readonly principal: Principal | null;
  send(data: unknown): void;
}

export interface LiveSubscriptionSpec {
  fields: Record<string, true> | null;
  pace: PaceProfile | null;
  interest: Record<string, unknown>;
}

// ---- Revocation contract (S5/A5, spec item 4) ------------------------------
//
// `resourceScope` is the NORMALIZED revocation descriptor (category + stable
// key) that subscribers and S4/S6 registrations key on:
//
//   - { category: 'entity', key: 'Note:n1' }   — a resource's access revoked;
//     matches live subscriptions on that exact scope key.
//   - { category: 'principal', key: 'user:u1' } — a principal's access revoked;
//     matches every live subscription whose principal key equals the key.
//
// PUBLISHER: revoke() is the single publish surface. The package calls it from
// the mutation/admission paths where a grant is revoked — a committed deletion
// (terminal removal) and delivery-time reauthorization denial (live-delivery-core),
// plus an app's explicit revocation from a mutation handler (membership removal,
// principal status change) — firing the registered listeners exactly once per
// call and immediately re-authorizing the affected subscriptions (event-driven —
// no wait for the next event batch). The descriptor is normalized/validated at
// the seam (normalizeRevocationScope): a malformed descriptor is rejected
// deterministically (RevocationScopeError) before any listener or registry is
// touched.
//
// BOOTSTRAP: bootstrap/catchup always re-authorize against current state
// BEFORE first delivery, so a subscription registered AFTER a revocation still
// receives the revoked state on first delivery — there is no window where a
// revoked reader keeps a live feed.
export type RevocationResourceScope =
  | { readonly category: 'entity'; readonly key: string }
  | { readonly category: 'principal'; readonly key: string };

export type RevocationListener = (principal: Principal, resourceScope: RevocationResourceScope) => void;

// Deterministic rejection for a malformed revocation descriptor at the publish
// seam (revoke()). A listener can never observe an ambiguous descriptor it
// would half-match.
export class RevocationScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RevocationScopeError';
  }
}

// Normalize + validate a revocation descriptor at the publish seam. Fail closed:
// an unknown category, a non-string/empty key, an entity key that is not valid
// scope syntax (Entity:id), or a principal key that is not the CANONICAL
// principal key of the published principal is rejected deterministically. Both
// the core and the fan-out route every published revocation through this, so the
// two registries agree on exactly which descriptor a key names.
export function normalizeRevocationScope(principal: Principal | null | undefined, input: unknown): RevocationResourceScope {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RevocationScopeError('revoke: resourceScope must be a { category, key } descriptor');
  }
  const { category, key } = input as { category?: unknown; key?: unknown };
  if (category !== 'entity' && category !== 'principal') {
    throw new RevocationScopeError(`revoke: resourceScope.category must be 'entity' or 'principal' (got '${String(category)}')`);
  }
  if (typeof key !== 'string' || key.length === 0) {
    throw new RevocationScopeError('revoke: resourceScope.key must be a non-empty string');
  }
  if (category === 'entity') {
    if (!tryParseScopeKey(key)) {
      throw new RevocationScopeError(`revoke: entity resourceScope.key '${key}' is not valid scope syntax (expected Entity:id)`);
    }
    return { category, key };
  }
  // principal category: the key must be the canonical key of the published
  // principal — a revocation never names an identity the caller did not publish
  // under (an anonymous principal has no key and can never be revoked).
  const canonical = principalKeyOf(principal);
  if (canonical === null || canonical !== key) {
    throw new RevocationScopeError(`revoke: principal resourceScope.key '${key}' is not the canonical key of the published principal (expected '${canonical}')`);
  }
  return { category, key };
}

export interface LiveFanoutHandle {
  addSubscription(scope: string, conn: LiveConn, fields?: Record<string, true> | null, pace?: PaceProfile | null, interest?: Record<string, unknown>): void;
  removeSubscription(scope: string, conn: LiveConn): void;
  removeAll(conn: LiveConn): void;
  subscriptionCount(conn: LiveConn): number;
  collectionSubscriptionCount(conn: LiveConn): number;
  hasSubscription(conn: LiveConn, scopeOrEntity: string, id?: unknown): boolean;
  recipients(scope: string, field: string): Array<[LiveConn, LiveSubscriptionSpec]>;
  hasCaretInterest(conn: LiveConn, scope: string, field: string): boolean;
  setOnCaretInterestChange(callback: ((conn: LiveConn, scope: string, removedFields: string[]) => void) | null): void;
  setOnCaretInterestAdded(callback: ((conn: LiveConn, scope: string, addedFields: string[]) => void) | null): void;
  // Evict affected subscriptions (matching by scope key or principal key) from
  // the fan-out registry. The descriptor is normalized/validated first: a
  // malformed descriptor throws RevocationScopeError before the registry is touched.
  revoke(principal: Principal, resourceScope: RevocationResourceScope): void;
  close(): void;
}

// The ONE subscribe-row admission for delivery re-checks. Delivery-time
// re-authorization (live-delivery-core.ts), the public delivery seam
// (live-delivery-public.ts), and the core's delayed-flush re-check
// consults this function; subscribe-time admission (live-admission.ts) makes the
// same adapter-first decision inline. An injected authorization adapter is the
// authority when present — the same seam REST dispatch uses — otherwise the
// framework row-grant runs, unchanged. This is what keeps a policy adapter in
// charge of BOTH ends of live delivery instead of only one.
// (The core's delayed ephemeral-flush re-check consults this same function.)
export async function admitSubscribeRow(
  entity: LiveEntityRecord,
  row: unknown,
  principal: Principal,
  deps: { mayVerb?: MayVerb | null; authorization?: AuthorizationAdapter | null },
): Promise<boolean> {
  if (!row) return false;
  try {
    if (deps.authorization) {
      const decision = await deps.authorization.admit({
        category: 'entity',
        verb: 'subscribe',
        operation: 'subscribe',
        principal,
        entity: entity as never,
        row,
        resourceId: (row as { id?: unknown } | null | undefined)?.id as string | null | undefined,
      });
      return decision.admitted;
    }
    return await mayRow(entity as never, 'subscribe', row, principal, (deps.mayVerb ?? undefined) as never);
  } catch {
    return false;
  }
}

// ---- Connection registry ----------------------------------------------------

// The { mayVerb, authorization } options are retained for caller compatibility
// (transports construct the fan-out with the delivery deps); delivery-time
// authorization itself lives in the core now, so the registry ignores them.
export function createLiveFanout({ mayVerb: _mayVerb = null, authorization: _authorization = null }: { mayVerb?: MayVerb | null; authorization?: AuthorizationAdapter | null } = {}): LiveFanoutHandle {
  const byScope = new Map<string, Map<LiveConn, LiveSubscriptionSpec>>(); // Map<scopeKey, Map<conn, SubSpec>>
  const connSubs = new Map<LiveConn, Set<string>>();  // Map<conn, Set<scopeKey>>
  let onCaretInterestChange: ((conn: LiveConn, scope: string, removedFields: string[]) => void) | null = null;
  let onCaretInterestAdded: ((conn: LiveConn, scope: string, addedFields: string[]) => void) | null = null;
  function subscriptionCount(conn: LiveConn): number {
    return connSubs.get(conn)?.size ?? 0;
  }

  function collectionSubscriptionCount(conn: LiveConn): number {
    return [...(connSubs.get(conn) ?? [])]
      .filter((scope) => Boolean(byScope.get(scope)?.get(conn)?.interest?.rule)).length;
  }

  // hasSubscription(conn, scopeOrEntity, id?) — two-arg form checks by scope
  // key; three-arg form derives the key via Scope handle.
  function hasSubscription(conn: LiveConn, scopeOrEntity: string, id?: unknown): boolean {
    if (arguments.length >= 3) {
      return connSubs.get(conn)?.has(scopeOf(scopeOrEntity, id).key) ?? false;
    }
    return connSubs.get(conn)?.has(scopeOrEntity) ?? false;
  }

  function addSubscription(a: string, b: LiveConn, c: Record<string, true> | null | undefined = null, d: PaceProfile | null | undefined = null, e: Record<string, unknown> | null = null): void {
    // The legacy positional form is (entity, id, conn, fields, pace): the same
    // `e` slot carries interest for scope-keyed calls and pace for legacy calls.
    if (typeof a === 'string' && (a.includes(':') || e?.rule)) {
      addSubscriptionScope(a, b, c, d, e ?? {});
      return;
    }
    addSubscriptionLegacy(
      a,
      b as unknown,
      c as unknown as LiveConn,
      d as Record<string, true> | null | undefined,
      e as PaceProfile | null | undefined,
    );
  }

  function addSubscriptionScope(scope: string, conn: LiveConn, fields: Record<string, true> | null = null, pace: PaceProfile | null = null, interest: Record<string, unknown> = {}): void {
    let scopeSubs = byScope.get(scope);
    if (!scopeSubs) {
      scopeSubs = new Map();
      byScope.set(scope, scopeSubs);
    }
    const previous = scopeSubs.get(conn);
    if (interest.rule && !previous?.interest?.rule && collectionSubscriptionCount(conn) >= 32) {
      throw new Error('Collection subscription limit exceeded.');
    }
    const nextCarets = (interest.carets as string[] | undefined) ?? [];
    const previousCarets = (previous?.interest?.carets as string[] | undefined) ?? [];
    const removedCarets = previousCarets.filter((field) => !nextCarets.includes(field));
    if (removedCarets.length > 0) onCaretInterestChange?.(conn, scope, removedCarets);
    scopeSubs.set(conn, { fields, pace, interest });
    // A late-joining caret subscriber must learn the CURRENT presence state for
    // the fields it now cares about; the caret module replays existing slots.
    const addedCarets = nextCarets.filter((field) => !previousCarets.includes(field));
    if (addedCarets.length > 0) onCaretInterestAdded?.(conn, scope, addedCarets);
    let mine = connSubs.get(conn);
    if (!mine) { mine = new Set(); connSubs.set(conn, mine); }
    mine.add(scope);
  }

  function addSubscriptionLegacy(entity: string, id: unknown, conn: LiveConn, fields: Record<string, true> | null | undefined = null, pace: PaceProfile | null | undefined = null): void {
    const handle = scopeOf(entity, id);
    addSubscriptionScope(handle.key, conn, fields, pace, { entity: handle.entity, id: handle.id });
  }

  function removeSubscription(a: string, b: LiveConn, c?: unknown): void {
    if (typeof a === 'string' && (a.includes(':') || c === undefined)) {
      removeSubscriptionScope(a, b);
      return;
    }
    removeSubscriptionLegacy(a, b as unknown, c as unknown as LiveConn);
  }

  function removeSubscriptionScope(scope: string, conn: LiveConn): void {
    const subs = byScope.get(scope);
    if (subs) {
      const removedCarets = (subs.get(conn)?.interest?.carets as string[] | undefined) ?? [];
      if (removedCarets.length > 0) onCaretInterestChange?.(conn, scope, removedCarets);
      subs.delete(conn);
      if (subs.size === 0) byScope.delete(scope);
    }
    const mine = connSubs.get(conn);
    if (mine) {
      mine.delete(scope);
      if (mine.size === 0) connSubs.delete(conn);
    }
  }

  function removeSubscriptionLegacy(entity: string, id: unknown, conn: LiveConn): void {
    removeSubscriptionScope(scopeOf(entity, id).key, conn);
  }

  function removeAll(conn: LiveConn): void {
    const mine = connSubs.get(conn);
    if (!mine) return;
    for (const scope of mine) {
      const subs = byScope.get(scope);
      if (subs) {
        const removedCarets = (subs.get(conn)?.interest?.carets as string[] | undefined) ?? [];
        if (removedCarets.length > 0) onCaretInterestChange?.(conn, scope, removedCarets);
        subs.delete(conn);
        if (subs.size === 0) byScope.delete(scope);
      }
    }
    connSubs.delete(conn);
  }

  function recipients(scope: string, field: string): Array<[LiveConn, LiveSubscriptionSpec]> {
    return [...(byScope.get(scope) ?? [])]
      .filter(([conn, spec]) => !conn.closed && ((spec.interest?.carets as string[] | undefined)?.includes(field) ?? false));
  }

  function hasCaretInterest(conn: LiveConn, scope: string, field: string): boolean {
    return ((byScope.get(scope)?.get(conn)?.interest?.carets as string[] | undefined)?.includes(field)) ?? false;
  }

  function setOnCaretInterestChange(callback: ((conn: LiveConn, scope: string, removedFields: string[]) => void) | null): void {
    onCaretInterestChange = callback;
  }

  function setOnCaretInterestAdded(callback: ((conn: LiveConn, scope: string, addedFields: string[]) => void) | null): void {
    onCaretInterestAdded = callback;
  }

  // Evict affected subscriptions from the fan-out registry — matching by scope
  // key (entity scope) or principal key (principal scope) — so a revoked reader
  // receives nothing further without waiting for the next committed batch. The descriptor
  // is normalized/validated first (findings #75-4): a malformed descriptor
  // throws RevocationScopeError before the registry is touched.
  function revoke(principal: Principal, resourceScope: RevocationResourceScope): void {
    const normalized = normalizeRevocationScope(principal, resourceScope);
    if (normalized.category === 'entity') {
      const subs = byScope.get(normalized.key);
      if (subs) {
        for (const conn of [...subs.keys()]) removeSubscription(normalized.key, conn);
      }
      return;
    }
    for (const conn of [...connSubs.keys()]) {
      if (conn.closed) continue;
      if (principalKeyOf(conn.principal) === normalized.key) removeAll(conn);
    }
  }

  function close(): void {
    byScope.clear();
    connSubs.clear();
  }

  return {
    addSubscription,
    removeSubscription,
    removeAll,
    subscriptionCount,
    collectionSubscriptionCount,
    hasSubscription,
    recipients,
    hasCaretInterest,
    setOnCaretInterestChange,
    setOnCaretInterestAdded,
    revoke,
    close,
  };
}
