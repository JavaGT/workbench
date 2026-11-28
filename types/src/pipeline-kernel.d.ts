import type { DbHandle } from './driver.js';
export declare const HANDLER_POLICY: unique symbol;
export interface HandlerPolicy {
    readonly inTransaction?: boolean;
    readonly ownedResources?: boolean;
    readonly ownedResourcePlans?: readonly any[];
    readonly batchForbidden?: boolean;
    readonly erasureCapable?: boolean;
    readonly erasurePrepare?: any;
    readonly erasurePreparationTables?: readonly string[];
    readonly erasurePreparationReadTables?: readonly string[];
    readonly protectedArtefactTables?: readonly string[];
    readonly privateFactProjection?: boolean;
    readonly compoundContributionPolicy?: any;
    readonly dedupeReceiptMatches?: ((receipt: any, request: any) => boolean) | undefined;
    readonly atomicOperation?: any;
}
export declare function readHandlerPolicy(handler: any): HandlerPolicy;
/**
 * Optional domain-kind commit hook wired by the kernel seam (e.g., composed
 * annotated-text registered actions) so `pipeline.ts` stays free of field-kind
 * specific commit/compensation logic.
 */
export interface PipelineCommitHook {
    transformCommit?: (args: {
        db: DbHandle;
        handler: any;
        commit: any;
        type: unknown;
        payload: unknown;
        principal: unknown;
        scope: string;
        actionId: string;
        historyCommit?: any;
        contributionPolicies?: any;
    }) => Promise<any>;
    requiresPrivateFact?: (handler: any) => boolean;
    projectionPrivateFactView?: (privateFact: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>;
    isConflictCode?: (code: unknown) => boolean;
}
export declare function action(type: string): Readonly<{
    brand: "action";
    type: string;
}>;
export declare function event(type: string | {
    brand: 'event-handle';
    type: string;
}, reduce: (state: unknown, payload: unknown) => unknown): Readonly<{
    brand: "event";
    handle: {
        brand: 'event-handle';
        type: string;
    } | undefined;
    type: string;
    reduce: (state: unknown, payload: unknown) => unknown;
}>;
