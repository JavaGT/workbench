import type { DbHandle } from './driver.js';
export type OperationalRetryReason = 'canonical-unavailable' | 'invalid-event' | 'invariant-violation' | 'consumer-error' | 'retry';
export interface OperationalConsumerMetadata {
    committedEventId: string;
    actionId: string;
    scopeId: string;
    eventType: string;
    committedAt: string;
}
export interface OperationalConsumerPartial {
    metadata: OperationalConsumerMetadata;
    payload: unknown;
    idempotencyKey?: string;
}
export interface OperationalConsumerAck {
    kind: 'ack';
}
export interface OperationalConsumerRetry {
    kind: 'retry';
    afterMs?: number;
    /** Stable, non-content reason code for operator inventory. */
    code?: string;
    detail?: string;
}
export interface OperationalConsumerTerminal {
    kind: 'terminal';
    code: string;
    detail: string;
}
export type OperationalConsumerResult = OperationalConsumerAck | OperationalConsumerRetry | OperationalConsumerTerminal;
export interface OperationalConsumerEvent {
    eventType: string;
    fields: readonly string[];
    project(fields: Readonly<Record<string, unknown>>, metadata: OperationalConsumerMetadata): unknown;
}
export interface OperationalConsumer {
    name: string;
    declarationVersion: string;
    event: OperationalConsumerEvent;
    projectionId: string;
    effectId: string;
    idempotencyKey(partial: OperationalConsumerPartial): string;
    handle(partial: OperationalConsumerPartial): Promise<OperationalConsumerResult>;
}
export declare function defineOperationalEvent(spec: OperationalConsumerEvent): OperationalConsumerEvent;
export declare function operationalConsumer(consumer: unknown): OperationalConsumer;
export interface OperationalConsumersOptions {
    writeQueue?: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    } | null;
    onShutdown?: (name: string, hook: () => void | Promise<void>, options?: {
        timeoutMs?: number;
    }) => void | unknown;
    now?: () => number;
}
export interface OperationalConsumers {
    engage(db: DbHandle): void;
    consumer(events: readonly unknown[], context: {
        db: DbHandle;
    }): Promise<void>;
    reconcile(db: DbHandle): Promise<void>;
    declared: readonly OperationalConsumer[];
    stop(): void;
}
export declare function createOperationalConsumers(consumers?: readonly unknown[], { writeQueue, onShutdown, now, }?: OperationalConsumersOptions): OperationalConsumers;
export interface OperationalConsumerAdminWorkbench {
    db: DbHandle;
    writeQueue?: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    } | null;
    reconcileOperationalConsumers?: (() => unknown) | null;
}
export declare function operationalConsumerAdmin(workbench: OperationalConsumerAdminWorkbench): {
    listFailures(consumer: string): Promise<Record<string, unknown>[]>;
    listRetries(consumer: string): Promise<{
        code: OperationalRetryReason;
    }[]>;
    retryFailure(failure: {
        consumer: string;
        scopeId: string;
        committedEventId: string;
    }): Promise<void>;
};
