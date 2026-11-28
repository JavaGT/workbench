import type { DbHandle } from './driver.js';
export declare const DERIVED_RESOURCE_TABLE = "_DerivedResource";
export type DerivedResourceStatus = 'absent' | 'preparing' | 'current' | 'stale' | 'rebuilding' | 'failed';
export type DerivedResourceState = Readonly<{
    id: string;
    state: DerivedResourceStatus;
    attempts: number;
    lastError: string | null;
    updatedAt: string;
}>;
export type DerivedResourceStatement = Readonly<{
    sql: string;
    params?: readonly unknown[];
}>;
export type DerivedResourceContext = Readonly<{
    state: DerivedResourceState;
    query(statement: DerivedResourceStatement): readonly Record<string, unknown>[];
    write(statement: DerivedResourceStatement): {
        changes: number;
    };
}>;
export type DerivedResource = Readonly<{
    id: string;
    ownedObjects: readonly string[];
    prepare?: (context: DerivedResourceContext) => void | Promise<void>;
    rebuild: (context: DerivedResourceContext) => void | Promise<void>;
    onTransition?: (state: DerivedResourceState) => void;
}>;
export type DerivedResourceRegistry = Readonly<{
    register(resource: DerivedResource): void;
    engage(): Promise<void>;
    stateOf(id: string): DerivedResourceState;
    states(): readonly DerivedResourceState[];
    markStale(id: string): Promise<DerivedResourceState>;
    prepareAll(): Promise<readonly DerivedResourceState[]>;
    reconcileBatches(options?: {
        readonly batchSize?: number;
    }): Promise<Readonly<{
        processed: number;
        remaining: number;
    }>>;
}>;
export declare function createDerivedResourceRegistry({ db, writeCoordinator, batchSize, now, }: {
    readonly db: DbHandle | (() => DbHandle | null | undefined);
    readonly writeCoordinator: {
        run<T>(fn: () => T | Promise<T>): Promise<T>;
    };
    readonly batchSize?: number;
    readonly now?: () => string;
}): DerivedResourceRegistry;
