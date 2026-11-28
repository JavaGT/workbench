import { type HandlerPolicy } from './pipeline.js';
/**
 * Attach the handler's capability record as one typed policy under HANDLER_POLICY.
 * The pipeline reads that symbol through readHandlerPolicy; the own-property
 * mirror keeps legacy readers (the annotated-text kernel seam, app shims, tests)
 * working unchanged.
 */
export declare function attachHandlerPolicy(handler: any, policy: HandlerPolicy): any;
export declare const POST_COMMIT_CONSUMER_KINDS: readonly string[];
export declare function buildKernel(app: any): {
    dispatch: ({ actionId, type, payload, principal, scope }: any) => import("./outcome.js").FailureOutcome | Readonly<{
        ok: boolean;
        deduped: boolean;
        events: unknown;
    }>;
    dispatchBatch: ({ actionId, actions, principal, scope }: {
        actionId: any;
        actions?: any[];
        principal: any;
        scope?: any;
    }) => import("./outcome.js").FailureOutcome | Readonly<{
        ok: boolean;
        deduped: boolean;
        events: unknown;
    }>;
    log: any[];
} | {
    dispatch: (request: any) => Promise<any>;
    dispatchBatch: (request: any) => Promise<any>;
    history: import("./durable-history.js").HistoryRuntime | undefined;
    db: any;
    writeQueue: import("./write-queue.js").WriteQueue;
    log: never[];
};
