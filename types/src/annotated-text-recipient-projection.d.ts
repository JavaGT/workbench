import type { OffsetInterval } from './annotated-text-ranges.js';
export declare function authoringRedactionsForRecipient(recipient: any): any;
export interface AuthoringRedaction {
    visibleStart: number;
    start: number;
    end: number;
}
/**
 * Map a redacted recipient's WIRE offset (an index into the projected
 * recipient text, where every denied interval is a zero-width marker at its
 * `visibleStart`) to the canonical offset that offset edits. A collapsed
 * offset AT a marker is the non-editable-gap boundary: affinity selects the
 * visible neighbor ('left' → the interval's canonical start, 'right' → its
 * end). A RANGE endpoint pins to the boundary facing the range's interior
 * (`side` 'right' for a range starting at a marker, 'left' for one ending
 * there), so a selection adjacent to a placeholder deletes visible text only.
 */
export declare function mapVisibleOffsetToCanonical(offset: number, affinity: 'left' | 'right', redactions: readonly AuthoringRedaction[], side?: 'left' | 'right' | null): number;
/**
 * The one protector-activation policy, shared by canonical snapshot projection
 * and recipient projection. A protecting annotation is active only when it is
 * not orphaned, owns at least one range, and either covers the whole document
 * or intersects a protected target's range. A whole-document protector covers
 * every target; a rangeless protector or target can never activate.
 *
 * Stale protectedTargetIds are invalid canonical state and fail closed through
 * `onUnknownTarget`. All targets are validated before the result is returned,
 * so an early activating target cannot hide a later stale one.
 */
export declare function isProtectorActive({ protectedTargetIds, ownRanges, knownTargetIds, rangesForTarget, textLength, orphan, onUnknownTarget, }: {
    protectedTargetIds: readonly string[] | null | undefined;
    ownRanges: readonly OffsetInterval[];
    knownTargetIds: ReadonlySet<string>;
    rangesForTarget: (targetId: string) => readonly OffsetInterval[] | undefined;
    textLength: number;
    orphan?: boolean;
    onUnknownTarget?: (targetId: string) => void;
}): boolean;
export interface AnnotatedTextRecipientAnnotation {
    id: string;
    family: string;
    fields: Record<string, any>;
    owner?: string;
    protectedTargetIds?: string[];
}
export interface AnnotatedTextRecipientRange {
    annotationId: string;
    start: number;
    end: number;
    anchoredStart?: unknown;
    anchoredEnd?: unknown;
}
export interface AnnotatedTextRecipientMeasurement {
    id: string;
    family: string;
    formatVersion: number;
    payload: any;
}
export interface AnnotatedTextRecipientOrphan {
    id: string;
    family: string;
    fields: Record<string, any>;
    savedQuote: string;
    savedRange: [number, number];
    owner?: string;
}
interface CanonicalAnnotatedText {
    kind: string;
    version: number;
    text: string;
    annotations: AnnotatedTextRecipientAnnotation[];
    ranges: AnnotatedTextRecipientRange[];
    measurements: AnnotatedTextRecipientMeasurement[];
    capabilityHints: string[];
    orphans?: AnnotatedTextRecipientOrphan[];
}
export interface AnnotatedTextRecipientDecisions {
    version: number;
    protectors: Array<{
        protectorId: string;
        outcome: string;
    }>;
    capabilityHints: string[];
}
export interface AnnotatedTextRecipientSource {
    readonly version: 1;
    readonly text: string;
    readonly rangeFormat: 'offset' | 'anchored';
    readonly annotations: readonly AnnotatedTextRecipientAnnotation[];
    readonly ranges: readonly AnnotatedTextRecipientRange[];
    readonly measurements: readonly AnnotatedTextRecipientMeasurement[];
    readonly orphans: readonly AnnotatedTextRecipientOrphan[];
}
/** Mint the only source capability accepted by the recipient policy. */
export declare function createAnnotatedTextRecipientSource(source: AnnotatedTextRecipientSource): AnnotatedTextRecipientSource;
export declare function projectAnnotatedTextRecipient({ source, descriptor, decisions }: {
    source: AnnotatedTextRecipientSource;
    descriptor: any;
    decisions: AnnotatedTextRecipientDecisions;
}): any;
/** Canonical-array adapter retained for caret projection and existing package tests. */
export declare function projectAnnotatedTextForRecipient(canonical: CanonicalAnnotatedText, descriptor: any, decisions: AnnotatedTextRecipientDecisions): any;
export {};
