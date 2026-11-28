import type { ContinuousTextFamily } from './annotated-text-continuous.js';
import type { StructuralEndpoint } from './annotated-text-family.js';
/** A blockless annotation record (the block-free shape reused from the block era). */
export interface Annotation {
    id: string;
    family: string;
    empty: 'delete' | 'orphan';
    protectedTargetIds?: readonly string[];
}
/** Validate and freeze an annotation record. */
export declare function assertAnnotation(annotation: any): Annotation;
export interface AnnotationRange {
    annotationId: string;
    start: StructuralEndpoint;
    end: StructuralEndpoint;
}
/**
 * Validate a character range over a continuous family. Endpoints must be
 * dominated by the current frontier; start must not be after end (zero-width
 * ranges are allowed and handled by the empty policy).
 */
export declare function assertAnnotationRange(family: ContinuousTextFamily, range: unknown, label?: string): AnnotationRange;
/** Project a range to absolute offsets in the current document. */
export declare function projectRangeToOffsets(family: ContinuousTextFamily, range: AnnotationRange): {
    start: number;
    end: number;
};
/** The visible text covered by a range. */
export declare function rangeText(family: ContinuousTextFamily, range: AnnotationRange): string;
/** The visible UTF-16 width of a range. */
export declare function rangeWidth(family: ContinuousTextFamily, range: AnnotationRange): number;
/** A range that has lost all visible width needs its empty policy run. */
export declare function rangeIsEmpty(family: ContinuousTextFamily, range: AnnotationRange): boolean;
/** True when an absolute document offset falls inside the range. */
export declare function rangeContainsOffset(family: ContinuousTextFamily, range: AnnotationRange, offset: number): boolean;
/** Two ranges overlap (used for protector activation). */
export declare function rangesIntersect(family: ContinuousTextFamily, left: AnnotationRange, right: AnnotationRange): boolean;
/**
 * Decide what happens to a range that became empty, per its annotation's
 * declared policy. `'delete'` removes the annotation; `'orphan'` keeps a
 * zero-width marker so a later insertion can re-open it.
 */
export declare function emptyPolicy(annotation: any): 'delete' | 'orphan';
/**
 * A protector range is active only where it intersects one of its protected
 * targets' ranges. Whole-document (start/end at the doc root and end) counts as
 * covering everything.
 */
export declare function protectorIsActive(family: ContinuousTextFamily, protectorRange: AnnotationRange, targetRanges: AnnotationRange[]): boolean;
/** An absolute canonical [start, end) offset interval. */
export interface OffsetInterval {
    start: number;
    end: number;
}
/** The canonical interval plus the wire position of its zero-width marker. */
export interface CanonicalWireInterval extends OffsetInterval {
    visibleStart: number;
}
/** True when any interval in `left` overlaps any interval in `right`. */
export declare function offsetIntervalsIntersect(left: readonly OffsetInterval[], right: readonly OffsetInterval[]): boolean;
/** True when a protector's interval collection covers the whole document. */
export declare function coversWholeDocument(intervals: readonly OffsetInterval[], textLength: number): boolean;
/**
 * Sort denied intervals by start (longest first at an equal start) and merge
 * overlaps into a disjoint, canonical-order list. Extra fields carried by the
 * first interval of each run (for example a placeholder) survive the merge.
 * The input array is sorted in place, matching the historical projection.
 */
export declare function sortAndMergeIntervals<T extends OffsetInterval>(intervals: T[]): T[];
/**
 * Map merged canonical intervals to recipient-visible coordinates: the marker's
 * wire `visibleStart` is its canonical start minus the hidden width of every
 * interval before it. This is the single forward half of the canonical↔wire
 * coordinate table used by both redaction rendering and authoring frames.
 */
export declare function canonicalToWireIntervals(merged: readonly OffsetInterval[]): CanonicalWireInterval[];
