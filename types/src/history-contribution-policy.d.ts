import type { DbHandle } from './driver.js';
import type { CompoundContributionEnvelope } from './compound-contribution-fact.js';
export type ContributionPolicyFilter = 'eligible' | 'barrier' | 'excluded';
export interface ContributionHandle {
    readonly entity: string;
    readonly fieldName: string;
}
/**
 * A compiled contribution policy for one outer action type. The policy owns
 * ordering (which checks run in which phase) but never grant decisions; every
 * authorization requirement is resolved by the central authorization seam.
 */
export interface HistoryContributionPolicy {
    readonly actionType: string;
    readonly handle: ContributionHandle;
    /**
     * Compiled annotated-text field declaration (descriptor carrying the
     * `annotations` config), supplied by the kernel for compound actions so the
     * transaction-bound compensation planner can derive the compiled metadata.
     * Undefined for native-insert policies (their compensation flows through the
     * existing generated handler).
     */
    readonly fieldDeclaration?: unknown;
    /**
     * Classify a canonical outer payload into cursor/move eligibility. A native
     * insert is eligible only when it is a text insert; a registered compound
     * action whose payload no longer carries an operable document is a barrier.
     */
    readonly classify: (payload: unknown) => ContributionPolicyFilter;
    /** Parse the complete origin envelope from a stored receipt row. */
    readonly parseOriginFact: (fact: Readonly<Record<string, unknown>>) => CompoundContributionEnvelope;
    /** Parse the complete target envelope from a stored receipt row. */
    readonly parseTargetFact: (fact: Readonly<Record<string, unknown>>) => CompoundContributionEnvelope;
    /**
     * Select and parse the target fact for a contribution chain, validating the
     * linkage (root/target/direction/outcome) and the document/action identity.
     * This is the registry-owned replacement for the retired hardcoded
     * annotated-move target-fact selection (#145 MAJOR 2): durable-history calls
     * it on every contribution move (first undo, redo-of-undo, later undo) and
     * never selects the target itself.
     */
    readonly selectAndParseTargetFact: (ctx: {
        origin: {
            actionId: string;
            payload: unknown;
        };
        target: {
            actionId: string;
            historyTargetActionId: string | null;
        };
        operation: 'undo' | 'redo';
        rootActionId: string;
        originFact: CompoundContributionEnvelope;
        targetFact: CompoundContributionEnvelope;
        receipt: {
            actionId: string;
            operation: string;
        };
    }) => CompoundContributionEnvelope;
    /**
     * Validate a compound history translation target: same outer action type,
     * scope, and canonical origin payload, with handler-only input, and never a
     * native annotated target. The registry owns this decision; durable-history
     * calls it instead of action-name tests.
     */
    readonly validateTranslation: (ctx: {
        translated: readonly {
            type: string;
        }[];
        origin: {
            type: string | null;
            payload: unknown;
            scope: string;
        };
        operation: 'undo' | 'redo';
        scope: string;
    }) => void;
    /**
     * Policy-owned authorization sequencing. Phase is 'authorize' (before private
     * material is loaded) during first moves and deduped retries.
     */
    readonly authorizationRequirements: (phase: {
        phase: 'authorize';
        origin: unknown;
        target: unknown;
    }) => 'outer' | 'outer-field' | 'none';
}
export interface NativeInsertPolicyOptions {
    readonly entity: string;
    readonly fieldName: string;
}
/** Compile a native annotated text contribution policy. */
export declare function compileNativeInsertContributionPolicy(handle: NativeInsertPolicyOptions, actionType: string, fieldDeclaration?: unknown): HistoryContributionPolicy;
/** Compile a registered compound action's contribution policy. */
export declare function compileCompoundContributionPolicy(handle: ContributionHandle, actionType: string, fieldDeclaration?: unknown): HistoryContributionPolicy;
export interface HistoryContributionPolicyRegistry {
    readonly policies: ReadonlyMap<string, HistoryContributionPolicy>;
    /** Return the compiled policy for an outer action type, or null. */
    readonly policyFor: (actionType: string | null | undefined) => HistoryContributionPolicy | null;
    /** True when any policy is registered. */
    readonly hasAny: boolean;
    /** Classify a payload through its action type's policy. */
    readonly classify: (context: {
        type: string | null | undefined;
        payload: unknown;
    }) => ContributionPolicyFilter | null;
    /** The frozen declaration-derived read-privacy scope set (for actions()/events() only). */
    readonly privateHistoryScopes: ReadonlySet<string>;
}
/**
 * Assemble a contribution-policy registry. `privateHistoryScopes` is the
 * declaration-derived set of annotation entity names used ONLY by the
 * history `actions()`/`events()` read boundary (rev 3 §3) — it has no
 * eligibility, barrier, target-selection, retry, or compensation role.
 */
export declare function createHistoryContributionPolicyRegistry({ policies, privateHistoryScopes, }: {
    policies: readonly HistoryContributionPolicy[];
    privateHistoryScopes: ReadonlySet<string> | readonly string[];
}): HistoryContributionPolicyRegistry;
export type { DbHandle };
