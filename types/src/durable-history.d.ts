import { type LogEvent, type ReceiptMetadata } from './committed-log.js';
import { type DbHandle } from './driver.js';
import type { HistoryContributionPolicyRegistry } from './history-contribution-policy.js';
type WriteCoordinatorLike = {
    run<T>(fn: () => T): Promise<T>;
};
declare const HISTORY_DESCRIPTOR: unique symbol;
interface HistoryAction {
    readonly scope: string;
    readonly order: number;
    readonly actionId: string;
    readonly type: string | null;
    readonly payload: unknown;
    readonly principal: string | null;
    readonly session: string | null;
    readonly operation: string;
    readonly committedAt: string;
    readonly events: readonly LogEvent[];
}
interface AuthorizeContext {
    type?: string | null;
    payload?: unknown;
    principal?: unknown;
    operation?: string;
    scope?: unknown;
    session?: unknown;
    action?: unknown;
}
interface HistoryTranslationContext {
    operation?: 'undo' | 'redo';
    origin?: HistoryAction;
    target?: HistoryAction;
    targetFact?: unknown;
    action?: HistoryAction;
    fact?: unknown;
    principal?: unknown;
    session?: unknown;
}
interface HistoryRule {
    inverse: (context: HistoryTranslationContext) => unknown;
    redo: (context: HistoryTranslationContext) => unknown;
}
export interface DurableHistoryDescriptor {
    readonly [HISTORY_DESCRIPTOR]: boolean;
    readonly authorize: (context: AuthorizeContext) => boolean | Promise<boolean>;
    readonly actions: Readonly<Record<string, HistoryRule>>;
}
export interface DurableHistoryOptions {
    authorize?: (context: AuthorizeContext) => boolean | Promise<boolean>;
    actions?: Readonly<Record<string, HistoryRule>>;
}
export interface HistoryRuntime {
    actions: (args?: Record<string, unknown>) => Promise<readonly HistoryAction[]>;
    events: (args?: Record<string, unknown>) => Promise<readonly LogEvent[]>;
    cursor: (args?: Record<string, unknown>) => Promise<Readonly<{
        undo: number;
        redo: number;
        revision: string;
    }>>;
    undo: (args?: Record<string, unknown>) => Promise<unknown>;
    redo: (args?: Record<string, unknown>) => Promise<unknown>;
    undoToPoint: (args?: Record<string, unknown>) => Promise<unknown>;
    normalCommit: (request: NormalCommitRequest) => {
        metadata: ReceiptMetadata;
        apply?: (dbInTxn: DbHandle) => void;
    };
}
interface NormalCommitRequest {
    type?: string;
    payload?: unknown;
    actions?: ReadonlyArray<{
        type?: string;
        payload?: unknown;
    }>;
    scope?: unknown;
    principal?: {
        type?: unknown;
    };
    history?: {
        session?: unknown;
        identity?: unknown;
    };
    actionId?: string;
}
export declare function durableHistory({ authorize, actions }?: DurableHistoryOptions): Readonly<DurableHistoryDescriptor>;
export declare function createDurableHistoryRuntime({ db, descriptor, generatedActions, dispatch, dispatchBatch, authorize, cursorPolicy, contributionPolicies, writeQueue, }: {
    db: DbHandle;
    descriptor: DurableHistoryDescriptor | null | undefined;
    generatedActions?: Readonly<Record<string, HistoryRule>>;
    dispatch: (request: Record<string, unknown>) => unknown;
    dispatchBatch: (request: Record<string, unknown>) => unknown;
    authorize: (context: AuthorizeContext) => boolean | Promise<boolean>;
    cursorPolicy?: ReadonlyMap<string, 'eligible' | 'excluded'>;
    contributionPolicies?: HistoryContributionPolicyRegistry | null;
    writeQueue?: WriteCoordinatorLike | null;
}): HistoryRuntime;
export {};
