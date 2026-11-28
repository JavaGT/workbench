import { type DbHandle } from './driver.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { DataTier } from './live-tier.js';
import type { WriteQueue } from './write-queue.js';
import { type PipelineCommitHook } from './pipeline-kernel.js';
import { type PostCommitConsumerErrorHook } from './pipeline-event-core.js';
export declare function commitEvents(db: any, events: any, { now, actionId, principal, payload, pipeline, livePipeline, tierOfEvent, scope, type, authorize, historyCommit, handler, erasureActionContext, authorization, contributionPolicies, writeQueue, commitHook, recheckDedupe, onConsumerError, }: {
    now: string;
    actionId: string;
    principal: unknown;
    payload: unknown;
    pipeline: any;
    livePipeline?: any;
    tierOfEvent?: (handle: any) => DataTier | undefined;
    scope: string;
    type: unknown;
    authorize?: (context: any) => unknown | Promise<unknown>;
    historyCommit?: any;
    handler?: any;
    erasureActionContext?: unknown;
    authorization?: AuthorizationAdapter | null;
    contributionPolicies?: any;
    writeQueue?: WriteQueue | null;
    commitHook?: PipelineCommitHook | null;
    /** Re-runs the caller's dedupe decision inside the write-queue turn and txn, after any concurrent retry may have committed. */
    recheckDedupe?: ((db: DbHandle) => unknown) | null;
    onConsumerError?: PostCommitConsumerErrorHook | null;
}): Promise<any>;
