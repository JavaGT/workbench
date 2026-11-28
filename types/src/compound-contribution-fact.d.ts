import type { DbHandle } from './driver.js';
export declare const COMPOUND_ORIGIN_KIND = "workbench.compound-origin";
export declare const COMPOUND_COMPENSATION_KIND = "workbench.compound-compensation";
export declare const COMPOUND_ENVELOPE_VERSION = 1;
export declare const COMPOUND_FACT_MAX_UTF8_BYTES: number;
export interface CompoundApplicationTransition<ApplicationFact = unknown> {
    readonly before: ApplicationFact | null;
    readonly after: ApplicationFact | null;
}
export interface CompoundContributionLinkage {
    readonly rootActionId: string;
    readonly targetActionId: string;
    readonly direction: 'undo' | 'redo';
    readonly outcome: 'applied' | 'noop';
}
export interface CompoundOriginEnvelope<ApplicationFact = unknown> {
    readonly version: typeof COMPOUND_ENVELOPE_VERSION;
    readonly kind: typeof COMPOUND_ORIGIN_KIND;
    readonly application: CompoundApplicationTransition<ApplicationFact>;
    readonly contributions: readonly unknown[];
}
export interface CompoundCompensationEnvelope<ApplicationFact = unknown> {
    readonly version: typeof COMPOUND_ENVELOPE_VERSION;
    readonly kind: typeof COMPOUND_COMPENSATION_KIND;
    readonly application: CompoundApplicationTransition<ApplicationFact>;
    readonly contributions: readonly unknown[];
    readonly linkage: CompoundContributionLinkage;
}
export type CompoundContributionEnvelope<ApplicationFact = unknown> = CompoundOriginEnvelope<ApplicationFact> | CompoundCompensationEnvelope<ApplicationFact>;
export interface CompoundApplicationTransitionInput<ApplicationFact = unknown> {
    readonly version: 1;
    readonly expected: ApplicationFact | null;
    readonly replacement: ApplicationFact | null;
}
export declare function canonicalTransitionEqual(left: CompoundApplicationTransition, right: CompoundApplicationTransition): boolean;
export declare function canonicalJsonEqual(left: unknown, right: unknown): boolean;
/**
 * Construct the compound-origin envelope assigned to the internal
 * `commit.privateFact` by the composed-action adapter in `commitEvents`.
 */
export declare function constructCompoundOriginEnvelope<ApplicationFact = unknown>({ application, contributions, }: {
    application: CompoundApplicationTransition<ApplicationFact>;
    contributions: readonly unknown[];
}): CompoundOriginEnvelope<ApplicationFact>;
/**
 * Construct a compound-compensation envelope for an undo/redo link. The
 * application half is the validated canonical transition; contributions are
 * the validated canonical compensation contributions the policy produced.
 */
export declare function constructCompoundCompensationEnvelope<ApplicationFact = unknown>({ application, contributions, linkage, }: {
    application: CompoundApplicationTransition<ApplicationFact>;
    contributions: readonly unknown[];
    linkage: CompoundContributionLinkage;
}): CompoundCompensationEnvelope<ApplicationFact>;
export declare function parseCompoundApplicationTransition(raw: unknown, where: string): CompoundApplicationTransition;
/**
 * Parse the exact package grammar a history translator returns when its
 * compound action supplies handler-only input:
 * `{ version: 1, expected, replacement }`. Unknown keys, a non-1 version, or a
 * `{ before, after }`-shaped application fact (instead of expected/replacement)
 * fail closed.
 */
export declare function parseCompoundApplicationTransitionInput(raw: unknown): CompoundApplicationTransitionInput;
/**
 * The package-owned application transition validator (scope#992 rev 3 Finding 1).
 * Runs inside `coordinatedTxn`, after the document applicability result and
 * handler return, before `_PrivateActionFact` canonicalization and before any
 * projection. Returns the validator's canonical `{ before, after }` — never the
 * raw handler object. A mismatch throws
 * `compound application transition mismatch: <field>` and the caller rolls back
 * everything.
 */
export declare function validateApplicationTransition({ originApplication, targetApplication, translatedInput, returnedApplication, }: {
    originApplication: CompoundApplicationTransition;
    targetApplication: CompoundApplicationTransition;
    translatedInput: CompoundApplicationTransitionInput;
    returnedApplication: CompoundApplicationTransition;
}): CompoundApplicationTransition;
/**
 * Detect a compound envelope by its closed kind. Returns the kind string for
 * `workbench.compound-origin` / `workbench.compound-compensation`, or null.
 */
export declare function compoundKindOf(value: unknown): typeof COMPOUND_ORIGIN_KIND | typeof COMPOUND_COMPENSATION_KIND | null;
/**
 * Exact-key compound envelope parser (scope#992 rev 3/4). Validates the
 * version/kind, the fixed-key application transition, unique contribution
 * handles through the W1 annotated contribution parser, linkage/outcome rules,
 * canonical ordering, and JSON/size limits. Rejects unknown keys, duplicate
 * contribution handles, wrong document/action linkage, a non-JSON application
 * fact, and an `applied` contribution without provenance.
 */
export declare function parseCompoundContributionFact(raw: unknown): CompoundContributionEnvelope;
export declare function isCompoundContributionFact(value: unknown): value is CompoundContributionEnvelope;
/**
 * Application view of a canonical compound fact: the deep-frozen `application`
 * object for compound kinds; the canonical fact unchanged for every other
 * private fact. Application projections and translators receive ONLY this view
 * (scope#992 rev 4).
 */
export declare function applicationPrivateFactView(canonicalFact: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
/**
 * Durable-history read path (scope#992 rev 4): parse a stored compound row
 * before the contribution-policy runtime consumes it. Non-compound rows are
 * returned unchanged. The full deep-frozen canonical envelope is returned.
 */
export declare function privateFactFromReceipt(db: DbHandle, receipt: {
    scope: string;
    actionId: string;
    committedAt: string;
}): Readonly<Record<string, unknown>>;
