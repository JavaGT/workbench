import type { DbHandle } from './driver.js';
import { type ContinuousTextFamily } from './annotated-text-continuous.js';
import { type DeleteFact, type StoredAnnotationImage } from './annotated-text-delete-history.js';
import { type RegionDeclaration } from './annotated-text-region-reducer.js';
import { type RegionPlan } from './annotated-text-region-plan.js';
import { type CanonicalRegionEdit } from './annotated-text-operated-event.js';
import { type CompoundContributionEnvelope } from './compound-contribution-fact.js';
export type RegionCompensationNoopCode = 'no-insert' | 'insert-partially-deleted' | 'target-moved' | 'missing-contribution-capture' | 'noop-target' | 'unsupported-target';
export type RegionCompensationResult = Readonly<{
    outcome: 'applied';
    plan: RegionPlan;
    event: {
        version: 16;
        id: string;
        before: unknown;
        after: unknown;
        operation: Record<string, unknown>;
        facts: unknown;
    };
    eventDataText: string;
    capability: {
        nonce: string;
    };
    contribution: DeleteFact | null;
}> | Readonly<{
    outcome: 'noop';
    code: RegionCompensationNoopCode;
    reason: string;
}>;
/** SHA-256 actor for a compensation move (fresh per move action id — like the
 *  native compensation path, so per-actor CRDT local counters never collide
 *  across an undo/redo chain). */
export declare function compensationActor(entity: string, field: string, documentId: string, principalId: string | undefined, scope: string, actionId: string): string;
export interface RegionCompensationContext {
    family: ContinuousTextFamily;
    structureVersion: number;
    annotations: readonly (StoredAnnotationImage & {
        empty?: string;
        cardinality?: string;
    })[];
    declarations: readonly RegionDeclaration[];
    actor: string;
    lamport: number;
    owningScope: string;
    entity: string;
    field: string;
}
/**
 * Load the CURRENT family, affected-annotation views, and compiled declarations
 * for one annotated document inside the move transaction.
 */
export declare function loadRegionCompensationContext(db: DbHandle, handle: {
    entity: string;
    field: string;
}, documentId: string, fieldDescriptor: unknown, principal: {
    type?: string;
    id?: string;
}, scope: string, actionId: string): RegionCompensationContext;
interface TargetInsert {
    opId: readonly [string, number];
    text: string;
    anchor: unknown;
}
/** Extract the target's inserted text + opId from its operated text operations. */
export declare function targetInsertFromEvent(event: CanonicalRegionEdit): TargetInsert | null;
/**
 * Locate the live scalars of the target's inserted run in the CURRENT family,
 * in RGA order. Returns the UTF-16 [from, to) window they occupy, or null when
 * any of the target's elements were deleted/absent (collaborator interference)
 * — which makes the inverse unsafe and the whole move a noop.
 *
 * The walk stays aligned with the family's TEXT materialization: tombstones
 * (deleted elements) contribute NOTHING to offsets, exactly like
 * `materializeText`, so a live target preceded by a deleted collaborator scalar
 * resolves to the same window the text slice verification uses (MAJOR 3).
 */
export declare function liveInsertWindow(family: ContinuousTextFamily, opId: readonly [string, number], text: string): {
    from: number;
    to: number;
} | null;
/**
 * Plan the APPLIED compensation for one compound history move. `target` is the
 * parsed v16 operated event the target receipt applied; `contribution` is that
 * receipt's stored delete contribution (null for insert-only targets). On the
 * rev-2 matrix outcomes: an unsafe-to-compensate target yields `noop` (the
 * caller commits the whole-compound noop); anything malformed throws.
 */
export declare function planRegionCompensation({ target, contribution, context, actionId, }: {
    target: CanonicalRegionEdit;
    contribution: DeleteFact | null;
    context: RegionCompensationContext;
    actionId: string;
}): RegionCompensationResult;
export interface MoveCompensationTarget {
    envelope: CompoundContributionEnvelope;
    event: CanonicalRegionEdit | null;
    contribution: import('./annotated-text-delete-history.js').DeleteFact | null;
    originApplication: Readonly<{
        before: unknown;
        after: unknown;
    }> | null;
}
/**
 * Read the target receipt's compound envelope + operated event and the root
 * origin envelope inside the move transaction.
 */
export declare function readMoveCompensationTarget(db: DbHandle, { scope, entity, field, rootActionId, targetActionId }: {
    scope: string;
    entity: string;
    field: string;
    rootActionId: string;
    targetActionId: string;
}): MoveCompensationTarget;
export {};
