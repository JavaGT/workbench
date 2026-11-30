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
export type RegionCompensationEvent = Extract<RegionCompensationResult, {
    outcome: 'applied';
}>['event'];
export type RegionCompensationBuildResult = Readonly<{
    outcome: 'applied';
    plan: RegionPlan;
    event: RegionCompensationEvent;
    eventDataText: string;
}> | Readonly<{
    outcome: 'noop';
    code: 'target-moved';
    reason: string;
}>;
/**
 * The single v16 construction seam for history compensation. Both the compound
 * planner and the native delete/replace planner prepare a v10 descriptor against
 * CURRENT state and delegate the plan + v16 emit here, so
 * `constructV16RegionEvent` keeps exactly one owning module (W1b authority gate).
 */
export declare function buildRegionCompensationEvent({ descriptor, context, actionId, }: {
    descriptor: unknown;
    context: RegionCompensationContext;
    actionId: string;
}): RegionCompensationBuildResult;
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
