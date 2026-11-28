// Authored public annotated-text contract vocabulary.
//
// Moved verbatim from the formerly hand-written root `index.d.ts` so the
// public option contract has a TypeScript source authority. `scripts/generate-dts.mjs`
// emits the published declarations from this module. A later B1 slice
// re-points these at the implementation modules instead of restating them.

import type { FailureOutcome, Principal, WorkbenchDatabase, WorkbenchFailure } from './core-contracts.ts';

/** Exact UTF-16 wording of one projected active membership range. `text` is
 *  the visible slice covered by the range, in membership-ordinal order.
 *  Offsets are a snapshot and do not participate in change detection. */
export interface AnnotatedTextAnnotationWording {
  readonly ordinal: number;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** One stored annotation image as commit-time admission sees it. `before` is
 *  null for a create; `after` is null for a removal. */
export interface AnnotatedTextAnnotationImage {
  readonly id: string;
  readonly family: string;
  readonly fields: Record<string, unknown>;
  readonly protectedTargetIds: readonly string[];
  readonly memberships: readonly Readonly<Record<string, unknown>>[];
  readonly prerequisites: readonly Readonly<{ entity: string; id: string }>[];
  readonly empty?: 'delete' | 'orphan';
  readonly cardinality?: 'many' | 'one';
  readonly orphan?: Readonly<{ savedQuote: string; lastRange: readonly [number, number] | null }> | null;
  /** Present only when the registration opts in with `includeWording: true`.
   *  Stored orphan state stays in `orphan`, never folded into this wording. */
  readonly wording?: readonly AnnotatedTextAnnotationWording[];
}

/** One annotation whose stored image changed in the committing transaction.
 *  The old and new images carry the declared annotation fields (for Scope's
 *  `speakers` family, the `speaker` profile id) and range memberships. */
export interface AnnotatedTextMutationChange {
  readonly entity: string;
  readonly field: string;
  readonly documentId: string;
  /** Owning document scope (`Project:<id>` for a project-owned document). */
  readonly scope: string;
  readonly actionId: string;
  readonly actionType: string;
  readonly principal: Principal | null | undefined;
  readonly family: string;
  readonly annotationId: string;
  readonly before: AnnotatedTextAnnotationImage | null;
  readonly after: AnnotatedTextAnnotationImage | null;
}

/** What an admission callback may return. `false` keeps the original refusal
 *  shorthand; a `WorkbenchFailure` (or a `{ ok: false, failure }` outcome) is a
 *  typed refusal whose category and message reach the caller instead of being
 *  sanitized into a generic internal failure. `void`/`undefined`/`true` admit. */
export type AnnotatedTextAdmissionResult =
  | boolean
  | void
  | WorkbenchFailure
  | FailureOutcome;

/** Return false, a typed failure, or reject to refuse the whole commit. A thrown
 *  `WorkbenchFailure` (or an error carrying one) is recognized and propagated
 *  unchanged; a plain `Error` keeps the legacy sanitized-internal path. The
 *  callback runs inside the committing SQLite transaction after projection and
 *  before the receipt, so a refusal leaves no log row, annotation row, or
 *  `_ActionReceipt`. */
export type AnnotatedTextAdmission = (
  change: AnnotatedTextMutationChange,
) => AnnotatedTextAdmissionResult | Promise<AnnotatedTextAdmissionResult>;

/** Register a commit-time guard for every annotated-text mutation. `families`
 *  limits which annotation families are loaded; absent loads every declared
 *  family. The same hook covers generated operations, declared annotation
 *  actions, composed registered actions, undo/redo, and document create/remove
 *  (initial annotation capture and retirement). */
export interface AnnotatedTextAdmissionDeclaration {
  readonly families?: readonly string[];
  /** Off by default: keep the before/after images structural-only. Opt in to
   *  also capture each annotation's projected active-range wording, so interior
   *  text edits that leave structural memberships unchanged still reach `admit`. */
  readonly includeWording?: boolean;
  readonly admit: AnnotatedTextAdmission;
}

/** One post-edit range, measured in UTF-16 offsets relative to the region start. */
export interface AnnotatedTextRegionRelativeRange {
  readonly start: number;
  readonly end: number;
}

export type AnnotatedTextRegionEditTransition =
  | {
      readonly kind: 'range.set';
      readonly annotationId: string;
      readonly ranges: readonly AnnotatedTextRegionRelativeRange[];
    }
  | {
      readonly kind: 'remove';
      readonly annotationId: string;
    }
  | {
      readonly kind: 'create';
      readonly annotation: {
        readonly id: string;
        readonly family: string;
        readonly fields: Readonly<Record<string, unknown>>;
        readonly protectedTargetIds: readonly string[];
      };
      readonly ranges: readonly AnnotatedTextRegionRelativeRange[];
    };

/** Closed v10 public `region.edit` descriptor. Sole parser: `parseRegionEditDescriptor`. */
export interface AnnotatedTextRegionEditDescriptor {
  readonly version: 10;
  readonly kind: 'region.edit';
  readonly id: string;
  readonly basis: {
    readonly version: 1;
    readonly id: string;
    readonly frontier: unknown;
  };
  readonly from: number;
  readonly to: number;
  readonly coveredTextDigest: string;
  readonly affectedClosureDigest: string;
  readonly expectedCoveredAnnotationIds: readonly string[];
  readonly replacement: string;
  readonly transitions: readonly AnnotatedTextRegionEditTransition[];
}

export interface AnnotatedTextRegionBuildInput {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly replacement: string;
  readonly transitions: readonly unknown[];
  /** Optional immutable wording check used by server-side review commits. */
  readonly expectedText?: string;
}

export interface AnnotatedTextOperationRegion {
  (descriptor: unknown): AnnotatedTextRegionEditDescriptor;
  readonly build: (db: WorkbenchDatabase, input: AnnotatedTextRegionBuildInput) => AnnotatedTextRegionEditDescriptor;
}

export interface AnnotatedTextOperationHandle {
  readonly __brand: 'annotatedTextOperation';
  readonly entity: string;
  readonly field: string;
  readonly region: AnnotatedTextOperationRegion;
}
