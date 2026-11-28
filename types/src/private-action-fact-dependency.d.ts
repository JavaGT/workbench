import type { DbHandle } from './driver.js';
export interface FactDependency {
    readonly entity: string;
    readonly entityId: string;
}
/**
 * Canonical dependency set of one validated private fact. Only validated v3
 * `annotated-text.delete-contribution` facts carry dependencies today, plus
 * compound envelopes whose nested annotated contributions carry them: every
 * captured annotation prerequisite (the ref rows Undo must find live), plus
 * the owning document itself — transcript retirement must invalidate every
 * delete fact for that document even when the capture carried no ref.
 * Anything else (v2 contributions, barriers, compensations, before/after
 * application facts) depends on nothing.
 */
export declare function factDependencies(canonicalFact: unknown): readonly FactDependency[];
/**
 * Persist one fact's derived dependency rows. Must run in the same
 * transaction that inserts the `_PrivateActionFact` row; rows cascade with
 * the fact's originOrder.
 */
export declare function recordFactDependencies(db: DbHandle, { scope, actionId, canonicalFact }: {
    scope: string;
    actionId: string;
    canonicalFact: unknown;
}): number;
/**
 * Directive-time invalidation: delete every stored private fact that declares
 * a dependency on `{ entity, id }` and return the invalidated (scope,
 * actionId) rows. Dependency rows die through the FK cascade; callers prune
 * history-session cursors from the returned rows so no session frame — in ANY
 * affected scope — can still reference an unrestorable contribution.
 */
export declare function invalidateDependencies(db: DbHandle, subject: FactDependency): ReadonlyArray<Readonly<{
    scope: string;
    actionId: string;
}>>;
/**
 * Explicit sweep keeping the dependency index exactly aligned with
 * `_PrivateActionFact` after a caller deletes fact rows on a connection where
 * the FK pragma cannot be relied upon to cascade. Returns the removed rows.
 */
export declare function sweepFactDependencies(db: DbHandle): number;
