import type { Anchor, OpId } from './annotated-text.js';
import { resolveOffsetToEndpoint } from './annotated-text-continuous.js';
import type { ContinuousTextFamily } from './annotated-text-continuous.js';
import type { StructuralEndpoint } from './annotated-text-family.js';
export { membershipDigest } from './annotated-text-delete-history-shared.js';
export declare const DELETE_FACT_VERSION = 3;
export declare const DELETE_FACT_KIND = "annotated-text.delete-contribution";
/** Fact-size guards: oversized captures are rejected, never stored. */
export interface DeleteFactLimits {
    maxBytes?: number;
    maxAnnotationImages?: number;
}
export type ScalarOpId = OpId;
/** One contiguous run of element ordinals of a single operation, in the exact canonical shape the forward delete operation carries. */
export type ScalarSpan = readonly [opId: ScalarOpId, firstOrdinal: number, count: number];
/**
 * Annotation range coordinates relative to the deleted window in UNICODE
 * SCALAR indexes (never UTF-16 indexes): Undo binds restored endpoints directly
 * to the fresh insert contribution's scalars, so a collaborator's insertion at
 * the same gap can never be absorbed into a restored range.
 */
export type RelativeRange = Readonly<{
    ordinal: number;
    startScalar: number;
    endScalar: number;
}>;
export type AnnotationDisposition = 'deleted' | 'retained' | 'orphaned';
export type AnnotationPrerequisite = Readonly<{
    entity: string;
    id: string;
}>;
export type AnnotationDeclarationShape = Readonly<{
    annotationName: string;
    fields: Readonly<Record<string, unknown>>;
    kind?: string;
    empty?: string;
    cardinality?: string;
    protects?: string | null;
}>;
/**
 * Immutable image of one annotation affected by the delete. `fields` carries
 * the declaration's canonical SERIALIZED field values (the stored cells), not
 * projected recipient values. For a `deleted` disposition the row is removed
 * by the `empty: 'delete'` policy and `expectedPostDelete` is null; for a
 * `retained` annotation it is the digest of the annotation's COMPLETE
 * post-delete membership set (compare-and-compensate expectation).
 */
export type AnnotationImage = Readonly<{
    id: string;
    family: string;
    fields: Readonly<Record<string, unknown>>;
    protectedTargetIds: readonly string[];
    ranges: readonly RelativeRange[];
    expectedPostDelete: null | string;
    disposition: AnnotationDisposition;
    prerequisites: readonly AnnotationPrerequisite[];
}>;
export type DeleteContribution = Readonly<{
    kind: 'text.delete';
    deletedSpans: readonly ScalarSpan[];
    gapAnchor: Anchor;
    text: string;
    scalarCount: number;
    annotations: readonly AnnotationImage[];
}>;
export type DeleteFact = Readonly<{
    version: typeof DELETE_FACT_VERSION;
    kind: typeof DELETE_FACT_KIND;
    documentId: string;
    declarationFingerprint: string;
    contribution: DeleteContribution;
}>;
/** Storage-side capture view of one annotation (loaded rows, parsed endpoints). */
export interface StoredAnnotationImage {
    empty?: 'delete' | 'orphan';
    cardinality?: 'many' | 'one';
    orphan?: Readonly<{
        savedQuote: string;
        lastRange: readonly [number, number] | null;
    }> | null;
    rangeOffsets?: readonly Readonly<{
        ordinal: number;
        start: number;
        end: number;
    }>[];
    id: string;
    family: string;
    /** Canonical serialized field values keyed by declared field name. */
    fields: Record<string, unknown>;
    protectedTargetIds: readonly string[];
    /** Every membership of the annotation, ordered by ordinal; endpoints are parsed structural endpoints. */
    memberships: readonly StoredMembershipEntry[];
    /** Ref-field identities this image depends on (entity name + row id). */
    prerequisites: readonly AnnotationPrerequisite[];
}
export interface StoredMembershipEntry {
    ordinal: number;
    start: StructuralEndpoint;
    end: StructuralEndpoint;
}
/** Current-state view of one annotation used by applicability planning. */
export interface LiveAnnotationView {
    id: string;
    family: string;
    fields: Readonly<Record<string, unknown>>;
    memberships: readonly StoredMembershipEntry[];
}
export type DeleteUndoBlockerCode = 'missing-anchor' | 'declaration-drift' | 'annotation-id-collision' | 'annotation-changed' | 'prerequisite-missing' | 'protected-target-invalid';
export type DeleteUndoPlan = Readonly<{
    outcome: 'applied';
}> | Readonly<{
    outcome: 'noop';
    code: DeleteUndoBlockerCode;
    reason: string;
}>;
/** SHA-256 identity of the extension-row shape used by affected annotation families. */
export declare function annotationDeclarationFingerprint(declarations: Iterable<AnnotationDeclarationShape>, relevantFamilies: Iterable<string>): string;
/** Convert an absolute UTF-16 offset to a unicode scalar index, rejecting offsets that split a surrogate pair. */
export declare function utf16OffsetToScalarIndex(text: string, offset: number): number;
/** Convert a unicode scalar index to the absolute UTF-16 offset where that scalar starts. */
export declare function scalarIndexToUtf16Offset(text: string, scalarIndex: number): number;
/** Convert a UTF-16 window to scalar-index boundaries; both edges must land between scalars. */
export declare function utf16RangeToScalarWindow(text: string, start: number, end: number): {
    startScalar: number;
    endScalar: number;
};
/**
 * The canonical scalar spans a forward delete over `[fromUtf16, toUtf16)`
 * consumes: every live element fully inside the window, grouped into
 * contiguous per-operation ordinal runs, operations ordered by `compareOpId`.
 * Each RGA element carries exactly one scalar and offsets never split
 * surrogates, so elements are always fully inside or fully outside.
 *
 * The window is in LIVE-text coordinates (the same scalar sequence
 * `materializeText` produces): tombstones (deleted elements) contribute
 * nothing to the running offset, so a window after a deleted collaborator
 * scalar resolves against the exact text it is measured against (hostile
 * review MAJOR 3 — shared-codec twin of the liveInsertWindow fix).
 */
export declare function deleteScalarSpans(family: ContinuousTextFamily, fromUtf16: number, toUtf16: number): ScalarSpan[];
/**
 * Capture the private delete fact for a forward delete over absolute UTF-16
 * offsets. `annotations` are the storage-loaded images of the document's
 * annotations (see `annotated-text-storage.ts`). Every annotation membership
 * INTERSECTING the window is captured — not only annotations emptied by the
 * `empty: 'delete'` policy — because true partial-delete Undo must restore
 * preimage coverage. Document-scoped measurements are intentionally absent:
 * no measurement coupling exists, and one would belong in this same fact.
 *
 * Pure: reads the family and the provided images only; emits no operations.
 */
export declare function captureDeleteContribution({ documentId, family, fromUtf16, toUtf16, annotations, declarations, postDeleteMemberships, limits }: {
    documentId: string;
    family: ContinuousTextFamily;
    fromUtf16: number;
    toUtf16: number;
    annotations?: readonly StoredAnnotationImage[];
    declarations?: Iterable<AnnotationDeclarationShape>;
    postDeleteMemberships?: ReadonlyMap<string, readonly StoredMembershipEntry[]>;
    limits?: DeleteFactLimits;
}): DeleteFact;
/**
 * Validate and restore an exact canonical delete fact. Rejects unknown keys,
 * malformed spans/anchors/ranges, duplicate IDs, non-canonical array ordering,
 * inconsistent dispositions, and facts above the configured size limits.
 * Declaration-aware field/prerequisite validation happens where the compiled
 * declaration is available (`annotated-text-storage.ts`).
 */
export declare function parseDeleteFact(raw: unknown, limits?: DeleteFactLimits): DeleteFact;
/** Canonical serialized bytes of a validated delete fact. */
export declare function serializeDeleteFact(fact: DeleteFact): string;
export declare function isDeleteFact(value: unknown): value is DeleteFact;
/**
 * Evaluate every pure Undo precondition of a delete fact against the CURRENT
 * family and annotation views. Validation finishes before any write is
 * constructed; a failed precondition yields a durable-noop plan, never a
 * partial compensation.
 *
 * Laws enforced here (design §1): compare-and-compensate (a changed annotation
 * blocks the whole move), erasure (absent prerequisites block it), and
 * isolation (the gap anchor must still exist, including as a tombstone).
 * Cardinality-one geometry is judged against the fresh insert at restore time
 * (Phase D), where the restored scalars exist.
 */
export declare function planDeleteUndo({ fact, family, annotations, declarations, prerequisiteLiveness, protectedTargetValidation }: {
    fact: DeleteFact;
    family: ContinuousTextFamily;
    annotations?: readonly LiveAnnotationView[];
    declarations?: Iterable<AnnotationDeclarationShape>;
    /** Required whenever the fact carries a ref prerequisite. */
    prerequisiteLiveness?: (prerequisite: AnnotationPrerequisite) => boolean;
    /** Required whenever the fact carries protected links; validates declaration relationship and target liveness. */
    protectedTargetValidation?: (protector: AnnotationImage, target: AnnotationImage | LiveAnnotationView) => boolean;
}): DeleteUndoPlan;
/**
 * The RGA element keys a restored RelativeRange will cover once Undo's fresh
 * insert contribution (`insertedOpId`) lands. Restored endpoints bind ONLY to
 * these fresh scalars — never to a collaborator's concurrent insertion at the
 * same gap.
 */
export declare function relativeRangeCovers(relative: RelativeRange, insertedOpId: OpId): string[];
/**
 * The structural anchor Undo inserts at: exactly the recorded gap, resolved as
 * the surviving structural neighbor left of the deleted window. Root for
 * offset zero; otherwise the anchor captured in the fact.
 */
export declare function undoInsertAnchor(fact: DeleteFact): Anchor;
/** Visible text of the surviving structural neighbor left of `offset`, for tests and diagnostics. */
export declare function structuralNeighborLeftOf(family: ContinuousTextFamily, offset: number): string | null;
export { resolveOffsetToEndpoint };
