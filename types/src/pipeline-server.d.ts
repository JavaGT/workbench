import type { WriteQueue } from './write-queue.js';
import type { DataTier } from './live-tier.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import { type PipelineCommitHook } from './pipeline-kernel.js';
import type { PostCommitConsumerErrorHook } from './pipeline-event-core.js';
export declare function createServer({ handlers, authorize, db, pipeline, livePipeline, tierOfEvent, history, historyActions, cursorPolicy, contributionPolicies, authorization, writeQueue, commitHook, onConsumerError }?: {
    handlers?: Record<string, any>;
    authorize?: (context: any) => any;
    db?: any;
    pipeline?: any;
    livePipeline?: any;
    tierOfEvent?: (handle: any) => DataTier | undefined;
    history?: any;
    historyActions?: Record<string, any>;
    cursorPolicy?: any;
    contributionPolicies?: any;
    authorization?: AuthorizationAdapter | null;
    /** Optional platform WriteQueue; when omitted on a durable server, the handle's attached queue is reused (or one is created and attached). */
    writeQueue?: WriteQueue | null;
    /** Optional domain-kind commit hook wired by the kernel seam. */
    commitHook?: PipelineCommitHook | null;
    /** Optional consumer-failure observability hook; never changes the committed outcome. */
    onConsumerError?: PostCommitConsumerErrorHook | null;
}): {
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
    writeQueue: WriteQueue;
    log: never[];
};
