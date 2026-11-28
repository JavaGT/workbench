import { compactTextCheckpoint } from './annotated-text.js';
import type { Anchor, Frontier, TextOp, TextState } from './annotated-text.js';
import type { StructuralEndpoint } from './annotated-text-family.js';
export interface ContinuousTextFamily {
    id: string;
    checkpoint: TextState;
}
export type OffsetEdit = {
    kind: 'text.insert';
    at: {
        offset: number;
        affinity: 'left' | 'right';
    };
    text: string;
} | {
    kind: 'text.delete';
    from: {
        offset: number;
    };
    to: {
        offset: number;
    };
};
export interface StructuralEndpointPair {
    start: StructuralEndpoint;
    end: StructuralEndpoint;
}
/** A continuous family is the document id + the RGA checkpoint. No blocks. */
export declare function restoreTextFamily(familyCheckpoint: unknown): ContinuousTextFamily;
/**
 * Restore an exact serialized durable family with a small process-local LRU.
 * The serialized bytes are the cache key, so a write from this or another
 * process necessarily misses unless it names the identical already-validated
 * immutable checkpoint.
 */
export declare function restoreTextFamilySerialized(serialized: unknown): ContinuousTextFamily;
export declare function createTextFamily(id: string, checkpoint: unknown): ContinuousTextFamily;
/**
 * Seed a continuous family from plain text (one root element; blocks are gone).
 * A single multi-scalar element is the canonical import shape — mid-element
 * offset edits resolve correctly (verified) — so import is O(1), not O(chars).
 */
export declare function importTextToFamily(documentId: string, actor: string, text: string): ContinuousTextFamily;
export declare function textFamilyCheckpoint(family: ContinuousTextFamily): ContinuousTextFamily;
export declare function compactTextFamilyCheckpoint(family: ContinuousTextFamily): {
    readonly id: string;
    readonly checkpoint: ReturnType<typeof compactTextCheckpoint>;
};
export declare function serializeCompactTextFamilyCheckpoint(family: ContinuousTextFamily): string;
export declare function textFamilyBasis(family: ContinuousTextFamily): {
    readonly version: 1;
    readonly id: string;
    readonly frontier: Frontier;
};
/** O(1) max element Lamport clock for a trusted continuous family. */
export declare function textFamilyMaxLamport(family: ContinuousTextFamily): number;
/** O(1) total RGA element count (live + tombstones) for a trusted continuous family. */
export declare function textFamilyElementCount(family: ContinuousTextFamily): number;
export declare function materializeText(family: ContinuousTextFamily): string;
/** Return the cached visible UTF-16 length of a continuous family. */
export declare function textFamilyVisibleLength(family: ContinuousTextFamily): number;
/**
 * Compare two structural endpoints against the current checkpoint. Each keeps
 * its historical basis; both must be dominated by the current frontier.
 */
export declare function compareStructuralEndpoints(family: ContinuousTextFamily, left: StructuralEndpoint, right: StructuralEndpoint): number;
/** Materialize the visible text between two structural endpoints (zero-width allowed). */
export declare function materializeRange(family: ContinuousTextFamily, start: StructuralEndpoint, end: StructuralEndpoint): string;
/**
 * Resolve an ABSOLUTE UTF-16 offset into the whole document to a structural
 * endpoint. The basis must equal the current frontier (offsets are always
 * resolved against the live document).
 */
export declare function resolveOffsetToEndpoint(family: ContinuousTextFamily, utf16Offset: number, basisFrontier: Frontier, affinity: 'left' | 'right'): StructuralEndpoint;
/**
 * The RGA anchor element for an insert AT an absolute offset: the last visible
 * element whose scalar ends at or contains the offset.
 */
export declare function insertAnchorForOffset(family: ContinuousTextFamily, utf16Offset: number): Anchor;
/**
 * Project a HISTORICAL-basis endpoint to an absolute UTF-16 offset in the
 * CURRENT document. The current frontier must dominate the endpoint basis and
 * the anchor must still exist (including as a tombstone).
 */
export declare function projectEndpointToOffset(family: ContinuousTextFamily, endpoint: StructuralEndpoint): number;
/** An absolute-offset insert/delete against the whole document (unique actor per edit). */
export declare function textOperationForOffsetEdit(family: ContinuousTextFamily, edit: OffsetEdit, actor: string, lamport: number): TextOp;
/** Apply a whole-document text operation, returning the next family. */
export declare function applyTextOperation(family: ContinuousTextFamily, operation: unknown): ContinuousTextFamily;
export declare function assertTextEndpointPair(family: ContinuousTextFamily, start: StructuralEndpoint, end: StructuralEndpoint, label?: string): StructuralEndpointPair;
