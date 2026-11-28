import type { ReadMirrorDescription } from './db-adapter.js';
export type DbStatement = {
    run(...args: unknown[]): {
        changes: number;
    };
    get(...args: unknown[]): Record<string, unknown> | undefined;
    all(...args: unknown[]): Record<string, unknown>[];
};
export type DbHandle = {
    prepare(sql: string): DbStatement;
    exec(sql: string): unknown;
    txn?: (fn: () => Promise<unknown> | unknown) => Promise<unknown>;
    exclusiveTxn?: (fn: () => unknown) => unknown;
    readSnapshotTxn?: (fn: () => Promise<unknown> | unknown) => Promise<unknown>;
    begin?: () => void;
    commit?: () => void;
    rollback?: () => void;
    upsert?: (opts: UpsertOptions) => void;
    /** Live transaction-state flag. `node:sqlite` exposes this directly; a raw
     *  `bun:sqlite` handle exposes `inTransaction` and gets a live alias below. */
    readonly isTransaction?: boolean;
    readonly inTransaction?: boolean;
};
export type UpsertOptions = {
    table: string;
    keyColumns: string[];
    columns?: string[];
    values: Record<string, unknown>;
};
export declare function prepareCached<Statement>(db: {
    prepare(sql: string): Statement;
}, sql: string): Statement;
export declare function txn(db: DbHandle, fn: () => unknown): Promise<unknown>;
export declare function exclusiveTxn(db: DbHandle, fn: () => unknown): unknown;
export declare function readSnapshotTxn(db: DbHandle, fn: () => unknown): Promise<unknown>;
export declare function begin(db: DbHandle): void;
export declare function commit(db: DbHandle): void;
export declare function rollback(db: DbHandle): void;
export declare function upsert(db: DbHandle, opts: UpsertOptions): void;
export type ConnectionPragmaOptions = {
    /**
     * WAL durability level. Defaults to 'FULL': every commit fsyncs the WAL, so a
     * power loss cannot lose an acknowledged durable mutation. 'NORMAL' is an
     * explicit opt-out for callers that accept losing the last transactions on
     * power loss in exchange for throughput. Never a silent fallback.
     */
    synchronous?: 'FULL' | 'NORMAL';
};
export declare function connectionPragmaSql({ synchronous }?: ConnectionPragmaOptions): readonly string[];
export declare const CONNECTION_PRAGMA_SQL: readonly string[];
export declare function applyConnectionPragmas(db: {
    exec(sql: string): unknown;
}, options?: ConnectionPragmaOptions): void;
export declare function walCheckpointRestart(db: {
    prepare(sql: string): {
        get(): unknown;
    };
    exec(sql: string): unknown;
}): {
    busy?: number;
} | undefined;
export declare function attachDriverHelpers(dbOrDriver: DbHandle): DbHandle;
export declare function wrapDriver(dbOrDriver: DbHandle | null | undefined): DbHandle | null | undefined;
export declare function buildReadMirrorDescription(dbFile: string): ReadMirrorDescription;
export declare function setForeignKeys(db: DbHandle, enabled: boolean): void;
export declare function withForeignKeysDisabled<T>(db: DbHandle, fn: () => T | Promise<T>): T | Promise<T>;
