import { type AtomicExecution, type AtomicOperationContext } from './atomic-operations.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import { type PipelineCommitHook } from './pipeline-kernel.js';
export declare function successOutcome(events: unknown, deduped?: boolean): Readonly<{
    ok: boolean;
    deduped: boolean;
    events: unknown;
}>;
export declare function deniedOutcome(details?: unknown): import("./outcome.js").FailureOutcome;
export declare function unknownActionOutcome(type: unknown, details?: unknown): import("./outcome.js").FailureOutcome;
export declare function executionFailure(error: unknown, context?: Record<string, unknown>, details?: unknown, commitHook?: PipelineCommitHook | null): import("./outcome.js").FailureOutcome;
export declare const BATCH_HANDLER_FAILURE: unique symbol;
export declare const DEDUPED_IN_TXN: unique symbol;
export declare function batchHandlerFailure(error: unknown, actionIndex: number): Readonly<{
    [BATCH_HANDLER_FAILURE]: boolean;
    error: unknown;
    actionIndex: number;
}>;
export declare function checkHandler(handlers: Record<string, any>, type: string): any;
export declare function checkHandlers(handlers: Record<string, any>, actions: any[]): number;
export declare function atomicOperationsFor(payload: unknown): readonly import('./atomic-operations.js').AtomicOperation[] | null;
export declare function resolveAtomicOperation(handler: any, context: AtomicOperationContext & {
    authorization?: AuthorizationAdapter | null;
}): Promise<AtomicExecution | undefined>;
export declare function authorizedOrDenied(result: unknown, details?: unknown): import("./outcome.js").FailureOutcome | null;
