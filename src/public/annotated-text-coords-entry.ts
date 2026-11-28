// Authored declaration authority for `workbench/annotated-text-coords`.
// The runtime is the JS re-export aggregator in public/; these typed shims are
// the declaration-only projection consumers compile against.

export type { AnnotatedTextStructuralEndpoint } from './annotated-text-entry.ts';

export type AnnotatedTextAffinity = 'left' | 'right';

/** A position in a coordinate space: a text offset plus the affinity that
 * disambiguates a placeholder edge. `affinity` is optional on input and a
 * plain (non-edge) result passes the caller's affinity through. */
export interface AnnotatedTextCoordinatedPosition {
  readonly offset: number;
  readonly affinity?: AnnotatedTextAffinity;
}

/** A recipient redaction marker: zero-width in wire space at `start`, with a
 * placeholder occupying `placeholder.length` display columns. */
export interface AnnotatedTextRedactionMarker {
  readonly start: number;
  readonly end: number;
  readonly placeholder: string;
}

/** An annotation range: anchored endpoints (fully-visible) or UTF-16 offsets (redacted). */
export type AnnotatedTextRange =
  | { readonly annotationId: string; readonly start: number; readonly end: number }
  | {
      readonly annotationId: string;
      readonly start: import('./annotated-text-entry.ts').AnnotatedTextStructuralEndpoint;
      readonly end: import('./annotated-text-entry.ts').AnnotatedTextStructuralEndpoint;
    };

/** The scalar-bounded edit interval from one text to the next. */
export interface AnnotatedTextChangedRange {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/** A display offset classified against the redaction placeholders. */
export type AnnotatedTextDisplayOffsetClassification =
  | { readonly kind: 'left'; readonly offset: number; readonly affinity: AnnotatedTextAffinity }
  | { readonly kind: 'interior'; readonly offset: number }
  | { readonly kind: 'right'; readonly offset: number; readonly affinity: AnnotatedTextAffinity }
  | { readonly kind: 'plain'; readonly offset: number };

export declare function wireToDisplayPosition(
  value: AnnotatedTextCoordinatedPosition,
  redactions?: readonly AnnotatedTextRedactionMarker[],
): AnnotatedTextCoordinatedPosition;

export declare function displayToWirePosition(
  value: AnnotatedTextCoordinatedPosition,
  redactions?: readonly AnnotatedTextRedactionMarker[],
): AnnotatedTextCoordinatedPosition;

export declare function classifyDisplayOffset(
  offset: number,
  redactions?: readonly AnnotatedTextRedactionMarker[],
): AnnotatedTextDisplayOffsetClassification;

export declare function selectionCrossesDisplayRedaction(
  fromOffset: number,
  toOffset: number,
  redactions?: readonly AnnotatedTextRedactionMarker[],
): boolean;

export declare function placeholderDisplayWidth(
  redactions?: readonly AnnotatedTextRedactionMarker[],
): number;

export declare function scalarStart(text: string, offset: number): number;

export declare function scalarEnd(text: string, offset: number): number;

export declare function changedRange(before: string, after: string): AnnotatedTextChangedRange;
