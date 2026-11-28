import type { Principal } from './principal.js';
import { type FailureOutcome, type WorkbenchFailure } from './outcome.js';
interface Statement {
    run(...args: unknown[]): {
        changes: number;
    };
    get(...args: unknown[]): any;
    all(...args: unknown[]): any[];
}
interface DbHandle {
    prepare(sql: string): Statement;
    exec(sql: string): unknown;
}
interface CompiledAnnotationDeclaration {
    readonly annotationName: string;
    readonly fields: Readonly<Record<string, unknown>>;
    readonly empty?: string;
    readonly cardinality?: string;
}
interface AnnotatedField {
    readonly entity: string;
    readonly field: string;
    readonly prefix: string;
    readonly declarations: readonly CompiledAnnotationDeclaration[];
}
/** Exact UTF-16 wording of one projected active membership range. `text` is the
 *  visible slice covered by the range, in membership-ordinal order.
 *  Offsets are a snapshot and do not participate in change detection. */
export interface AnnotationWording {
    readonly ordinal: number;
    readonly start: number;
    readonly end: number;
    readonly text: string;
}
interface AnnotationImage {
    readonly id: string;
    readonly family: string;
    readonly fields: Record<string, unknown>;
    readonly protectedTargetIds: readonly string[];
    readonly memberships: readonly unknown[];
    readonly prerequisites: readonly unknown[];
    readonly empty?: 'delete' | 'orphan';
    readonly cardinality?: 'many' | 'one';
    readonly orphan?: {
        readonly savedQuote: string;
        readonly lastRange: readonly [number, number] | null;
    } | null;
    /** Present only when the registration opts in with `includeWording: true`.
     *  Stored orphan state stays in `orphan`, never folded into this wording. */
    readonly wording?: readonly AnnotationWording[];
}
interface AdmittedEvent {
    handle?: {
        kind?: string;
        entity?: string;
        field?: string;
    };
    data?: unknown;
    scope?: unknown;
}
/** One annotation whose stored image changed in this commit. `before` is null
 *  for a create and `after` is null for a removal. */
export interface AnnotatedTextMutationChange {
    readonly entity: string;
    readonly field: string;
    readonly documentId: string;
    /** Owning document scope (for a project-owned document, `Project:<id>`). */
    readonly scope: string;
    readonly actionId: string;
    /** Committing action type (`Transcript.annotatedText.operation`, ...). */
    readonly actionType: string;
    readonly principal: Principal | null | undefined;
    readonly family: string;
    readonly annotationId: string;
    readonly before: Readonly<AnnotationImage> | null;
    readonly after: Readonly<AnnotationImage> | null;
}
/** What an admission callback may return. `false` keeps the original refusal
 *  shorthand; a `WorkbenchFailure` (or a `{ ok: false, failure }` outcome) is a
 *  typed refusal whose category and message reach the caller instead of being
 *  sanitized into a generic internal failure. `void`/`undefined`/`true` admit. */
export type AnnotatedTextAdmissionResult = boolean | void | WorkbenchFailure | FailureOutcome;
/**
 * Return false, a typed failure, or reject to refuse the whole commit. A thrown
 * `WorkbenchFailure` (or an error carrying one) is recognized and propagated
 * unchanged; a plain `Error` keeps the legacy sanitized-internal path. A typed
 * refusal leaves no log row, projected row, or receipt.
 */
export type AnnotatedTextAdmission = (change: AnnotatedTextMutationChange) => AnnotatedTextAdmissionResult | Promise<AnnotatedTextAdmissionResult>;
export interface AnnotatedTextAdmissionDeclaration {
    /** Annotation families this application cares about. Other families are
     *  never loaded. Absent means every declared family. */
    readonly families?: readonly string[];
    /** Off by default: keep the before/after images structural-only. Opt in to
     *  also capture each annotation's projected active-range wording, so interior
     *  text edits that leave structural memberships unchanged still reach `admit`. */
    readonly includeWording?: boolean;
    readonly admit: AnnotatedTextAdmission;
}
export interface PendingTarget {
    readonly field: AnnotatedField;
    readonly documentId: string;
    readonly scope: string;
    readonly images: ReadonlyMap<string, Readonly<AnnotationImage>>;
}
export interface AnnotatedTextMutationAdmission {
    before(context: {
        db: DbHandle;
        events: readonly AdmittedEvent[];
        actionId: string;
        actionType: unknown;
        scope: unknown;
        principal: unknown;
        payload: unknown;
        now: string;
    }): readonly PendingTarget[] | null;
    after(context: {
        db: DbHandle;
        events: readonly AdmittedEvent[];
        state: readonly PendingTarget[] | null;
        actionId: string;
        actionType: unknown;
        scope: unknown;
        principal: unknown;
        payload: unknown;
        now: string;
    }): Promise<void>;
}
/**
 * Every authored action type that can reach the admission hook for this
 * application: generated annotated operations/compensations, declared
 * annotation actions, and registered actions that declare an annotated-text
 * composition. This is the census a test freezes; a new generated annotated
 * action appears here without a matching expectation and fails review.
 * Create/remove lifecycle events also reach the hook but are generated by the
 * ordinary entity lifecycle, not listed as annotated action types.
 */
export declare function annotatedTextActionCensus({ entities, actions, }: {
    entities: ReadonlyMap<string, any>;
    actions?: readonly {
        type?: unknown;
        operations?: readonly unknown[];
    }[];
}): readonly string[];
/**
 * Compile the declaration into the two in-transaction passes the pipeline
 * calls. Returns null when the application registered no admission, so the
 * default commit path stays byte-identical.
 */
export declare function createAnnotatedTextMutationAdmission({ entities, registration, }: {
    entities: ReadonlyMap<string, any>;
    registration: AnnotatedTextAdmissionDeclaration | undefined;
}): AnnotatedTextMutationAdmission | null;
export {};
