import type { AnchorPatchPlan } from './composite-patch-plan.js';
import type { CompositeCursorV1, SnapshotPatchOperationV1 } from './composite-patch-envelope.js';
interface CompiledEntityLike {
    readonly name: string;
}
interface CompiledEntryLike {
    readonly key: string;
    readonly kind: 'select' | 'user' | 'one' | 'many' | 'keyed' | 'count';
    readonly entity?: CompiledEntityLike;
    readonly fk?: string;
    readonly inverse?: boolean;
    readonly fields?: readonly string[];
    readonly selected?: readonly string[] | null;
    readonly nested?: CompiledBranchLike | null;
    readonly order?: {
        readonly field: string;
        readonly direction: string;
    } | null;
    readonly require?: {
        readonly entity: CompiledEntityLike;
        readonly childRef: string;
        readonly fk: string;
    } | null;
}
interface CompiledBranchLike {
    readonly entity: CompiledEntityLike;
    readonly entries: ReadonlyArray<CompiledEntryLike>;
}
interface SnapshotDeclarationLike {
    anchor: {
        name: string;
    };
    output: CompiledBranchLike;
    tombstone: unknown;
    tombstones?: readonly unknown[];
}
import type { StoredCompositeChange } from './composite-journal.js';
import type { Principal } from './principal.js';
export interface PatchProjectorInput {
    db: import('./driver.js').DbHandle;
    principal: Principal;
    /** Owning composite scope, e.g. `Project:p1`. */
    scope: string;
    plan: AnchorPatchPlan;
    /** The compiled declaration behind `plan`; capture/authorize/project consume its runtime branches. */
    declaration: SnapshotDeclarationLike;
    mayVerb: unknown;
    authorization: unknown;
    from: CompositeCursorV1;
    to: CompositeCursorV1;
    /** Journal slice (from, to]: the routing evidence for this batch. */
    changes: readonly StoredCompositeChange[];
    includeActionId: boolean;
    /** Proven visibility of THIS recipient before this batch (from the projection ledger). */
    priorVisible: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
    /**
     * Ancestor-instance addresses the ledger proved for THIS recipient before
     * this batch (#157): addressKey -> the id of each ancestor instance, aligned
     * with the branch's ancestor levels. Removals address through this map.
     */
    priorAddresses: ReadonlyMap<string, readonly string[]>;
    /** Re-reads the composite cursor for the stable-read fence check. */
    readCompositeSeq: () => number;
    /**
     * Re-reads the owning scope's _Cursor (anchor fence, FIX 6): a patch
     * projected from an older snapshot must never advance a recipient to a
     * newer anchor — BOTH fences are captured and re-checked before emitting,
     * matching aggregateSnapshot's stable-read discipline.
     */
    readAnchorSeq: () => number;
}
export interface PatchProjection {
    readonly operations: readonly SnapshotPatchOperationV1[];
    /** Actions whose effect is VISIBLE in this patch (put/remove/replace ops). */
    readonly actionIds: readonly string[];
    /**
     * Actions routed through the journal whose committed effect is provably
     * INVISIBLE here (empty-affected entries — cross-exam 6). These, and only
     * these, may settle optimistic state on an empty patch.
     */
    readonly routedInvisibleActionIds: readonly string[];
    /** true: the anchor row is gone — callers run revoke/deleted handling, never a normal patch. */
    readonly revokedAnchor: boolean;
    /** Visibility AFTER this batch, per branch — the successor ledger content. */
    readonly visibleAfter: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
    /**
     * Ancestor-instance addresses AFTER this batch (#157) — the successor ledger
     * addressing content. Untouched fragments keep their prior addresses.
     */
    readonly addressesAfter: ReadonlyMap<string, readonly string[]>;
}
/**
 * Full post-projection visibility, per plan branch: every (branch, entity, id)
 * fragment present in the recipient's fresh authorized projection, PLUS the
 * ancestor-instance address of every fragment (#157). Derived in ONE walk
 * against the plan — never incrementally accumulated, so bootstrap ledger
 * state always equals "what a fresh snapshot contains right now". Steady-state
 * patches update both maps incrementally instead (no walk).
 */
export declare function deriveVisibilityExtended(plan: AnchorPatchPlan, projected: Record<string, unknown>): {
    visible: Map<string, Map<string, Set<string>>>;
    addresses: Map<string, readonly string[]>;
};
/**
 * Compatibility wrapper: bootstrap and legacy callers that only need the
 * visibility map. See deriveVisibilityExtended for the addressed form (#157).
 */
export declare function deriveVisibility(plan: AnchorPatchPlan, projected: Record<string, unknown>): Map<string, Map<string, Set<string>>>;
/**
 * Project one recipient's patch for a journal slice. Throws on any anomaly —
 * callers MUST convert throws into full-snapshot recovery (fail closed).
 */
export declare function projectCompositePatch(input: PatchProjectorInput): Promise<PatchProjection>;
export {};
