import type { SnapshotDeclaration } from './snapshot-projection.js';
export interface PatchPlanRelation {
    /** Stable branch identity: the dot-joined relation keys, rooted at 'anchor'. */
    readonly branchId: string;
    /** Output-path segments (declaration keys only; row ids are appended by consumers). */
    readonly path: readonly string[];
    /** Entity that HOLDS this relation key (the parent row in the projected shape). */
    readonly parentEntity: string;
    /** branchId of the parent branch ('anchor' at the root). */
    readonly parentBranchId: string;
    readonly entity: string;
    readonly kind: 'one' | 'many' | 'keyed' | 'count';
    /** Foreign-key column; interpretation depends on `inverse`. */
    readonly fk: string;
    /** true: the CHILD row holds `fk` pointing at its parent row's id. */
    readonly inverse: boolean;
    /** Child selected fields when the relation declares select(...) (flat child rows). */
    readonly selected: readonly string[];
    /** Child's own select(...) when the relation declares include(...) (nested branch). */
    readonly nestedSelect: readonly string[];
    readonly order: {
        readonly field: string;
        readonly direction: string;
    } | null;
    readonly require: {
        readonly entity: string;
        readonly childRef: string;
        readonly fk: string;
    } | null;
    readonly children: readonly PatchPlanRelation[];
}
export interface PatchPlanTombstone {
    readonly entity: string;
    readonly entityId: string;
    readonly scopeId: string | null;
    readonly targetScopeId: string | null;
    readonly kind: string;
    readonly state: string;
    readonly kindValue: string;
    readonly hidden: readonly string[];
}
export interface AnchorPatchPlan {
    /** Anchor (declaration) entity name; composite scopes are `${name}:${id}`. */
    readonly declaration: string;
    readonly anchorSelect: readonly string[];
    /** Flattened depth-first relation branches. */
    readonly relations: readonly PatchPlanRelation[];
    readonly tombstone: PatchPlanTombstone | null;
    /** Declaration-version hash bound into projection tokens (#122 design §8). */
    readonly version: string;
}
/**
 * Derive the patch plan of one compiled snapshot declaration. Pure structural
 * derivation — the compiled declaration remains the sole authority.
 */
export declare function compileAnchorPatchPlan(declaration: SnapshotDeclaration): AnchorPatchPlan;
/** Patch plans for every compiled composite declaration, keyed by anchor name. */
export declare function compilePatchPlans(composites: Iterable<[string, SnapshotDeclaration]>): ReadonlyMap<string, AnchorPatchPlan>;
/**
 * Ledger address key for one delivered fragment (#157): branch identity plus
 * entity plus row id. The value is the fragment's keyed-ancestor member chain
 * — the provable pre-state placement removals under keyed ancestors need.
 * Shared by the projector (writer + reader) so the encoding has one home.
 */
export declare function compositeFragmentAddressKey(branchId: string, entity: string, id: string): string;
