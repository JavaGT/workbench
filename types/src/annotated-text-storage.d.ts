import type { DbHandle } from './driver.js';
export { canonicalEndpointJSON } from './annotated-text-delete-history-shared.js';
type RangeMembershipRow = {
    annotation_id: string;
    ordinal: number;
    range_id: number;
    start_point: string;
    end_point: string;
};
export declare function annotationRangeRows(db: DbHandle, prefix: string, documentId: string): RangeMembershipRow[];
export declare function attachAnnotationRange(db: DbHandle, prefix: string, documentId: string, annotationId: string, start: unknown, end: unknown, ordinal: number): void;
/** Parsed structural endpoints of one membership, keyed by its stored ordinal. */
export interface AnnotationMembershipEntry {
    ordinal: number;
    start: import('./annotated-text-family.js').StructuralEndpoint;
    end: import('./annotated-text-family.js').StructuralEndpoint;
}
/**
 * Load every annotation of one document with complete image material: family,
 * canonical serialized extension fields, protected-target links, memberships
 * (parsed endpoints), and declared ref prerequisites. Field rows default to
 * canonical stored cells; `deserializeFields: true` is only for callers that
 * explicitly need projected values and must not feed those values to restore.
 */
/** Saved orphan state per annotation. Missing side table (pre-orphan schemas,
 * minimal fixtures) means "no orphans" rather than an error. */
export declare function annotationOrphanStates(db: DbHandle, prefix: string, documentId: string): Map<string, {
    savedQuote: string;
    lastRange: readonly [number, number] | null;
}>;
export declare function loadAnnotationImages(db: DbHandle, options: {
    prefix: string;
    documentId: string;
    /** Compiled declaration annotations (`descriptor.annotations`), each carrying `annotationName` and `fields`. */
    declarations: Iterable<{
        annotationName: string;
        fields: Readonly<Record<string, unknown>>;
        empty?: string;
        cardinality?: string;
    }>;
    deserializeFields?: boolean;
    /** Restrict the load to these annotation families. Rows outside the set are
     *  ignored instead of participating in the image. Absent loads every
     *  declared family (the historical behavior). */
    families?: Iterable<string>;
}): Array<{
    id: string;
    family: string;
    fields: Record<string, unknown>;
    protectedTargetIds: string[];
    memberships: AnnotationMembershipEntry[];
    prerequisites: Array<{
        entity: string;
        id: string;
    }>;
    empty?: 'delete' | 'orphan';
    cardinality?: 'many' | 'one';
    orphan?: {
        savedQuote: string;
        lastRange: readonly [number, number] | null;
    } | null;
}>;
/**
 * Canonical digest over a COMPLETE membership set — identity is
 * `(annotation_id, ordinal)`, endpoints enter via canonical endpoint JSON.
 * Delegated to the delete-history module so capture, validation, and CAS
 * checks all hash identically.
 */
export declare function annotationMembershipDigest(memberships: readonly AnnotationMembershipEntry[]): string;
/**
 * Validate an annotation image against its compiled declaration: exact field
 * set, per-field validity through the declaration's own validators, sorted
 * unique protected targets, and forward non-empty relative ranges. Returns the
 * normalized image or throws before any caller writes.
 */
export declare function validateAnnotationImage(image: unknown, options: {
    declaration: {
        annotationName: string;
        fields: Record<string, unknown>;
    };
}): Record<string, unknown>;
/**
 * Restore deleted annotation images in FK-safe order with ORIGINAL identities:
 * base `${prefix}_annotation` row (plain INSERT — same-ID collision and any FK
 * failure abort the whole transaction), family extension row, protected-target
 * links, then memberships reusing interned immutable ranges and original
 * ordinals. Never generates an annotation ID and never uses INSERT OR REPLACE.
 *
 * `document` supplies the current document/project/owner identity; `rows`
 * come from `loadAnnotationImages`-shaped captures (Phase D passes the fact's
 * images mapped back onto these shapes). Returns false, without writing, when
 * any original annotation ID is globally occupied.
 */
export declare function restoreAnnotationImages(db: DbHandle, options: {
    prefix: string;
    documentId: string;
    projectId: string;
    ownerId: string;
    images: ReadonlyArray<{
        id: string;
        family: string;
        fields: Readonly<Record<string, unknown>>;
        protectedTargetIds?: readonly string[];
        memberships?: ReadonlyArray<{
            ordinal: number;
            start: unknown;
            end: unknown;
        }>;
    }>;
    /** Fingerprint captured in the delete fact; checked before the first write. */
    declarationFingerprint: string;
    /** Compiled declaration annotations; image fields are already canonical stored cells. */
    declarations: Iterable<{
        annotationName: string;
        fields: Record<string, unknown>;
        protects?: string | null;
    }>;
}): boolean;
/**
 * CAS-guarded membership patch for an annotation RETAINED through the forward
 * delete: replace only the captured affected memberships when the COMPLETE
 * post-delete membership set still hashes to `expectedDigest`. The base row is
 * never recreated. Ranges may be reused via endpoint equality; membership
 * identity `(annotation_id, ordinal)` is preserved by restoring original
 * ordinals. Throws on expectation mismatch (the compensation handler turns
 * that into a whole-move no-op).
 */
export declare function patchRetainedMemberships(db: DbHandle, options: {
    prefix: string;
    documentId: string;
    annotationId: string;
    expectedDigest: string;
    affected: ReadonlyArray<{
        ordinal: number;
        start: unknown;
        end: unknown;
    }>;
}): void;
