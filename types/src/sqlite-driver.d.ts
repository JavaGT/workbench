export type SqliteRuntime = 'bun' | 'node';
export declare const SQLITE_RUNTIME: SqliteRuntime;
export interface SqliteOpenOptions {
    readonly readOnly?: boolean;
    readonly open?: boolean;
    readonly enableForeignKeyConstraints?: boolean;
    readonly allowExtension?: boolean;
    readonly timeout?: number;
    readonly defensive?: boolean;
}
export interface SqliteBackupOptions {
    readonly source?: string;
    readonly target?: string;
    readonly rate?: number;
    readonly progress?: (info: {
        totalPages: number;
        remainingPages: number;
    }) => void;
}
export interface SqliteRunResult {
    changes: number;
    lastInsertRowid: number | bigint;
}
export interface SqliteStatement {
    run(...params: unknown[]): SqliteRunResult;
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Array<Record<string, unknown>>;
    iterate(...params: unknown[]): IterableIterator<Record<string, unknown>>;
    setReturnArrays(enabled: boolean): void;
}
export type SqliteAuthorizerCallback = (actionCode: number, arg1: string | null, arg2: string | null, dbName: string | null, triggerOrView: string | null) => number;
export interface SqliteDatabase {
    readonly isOpen: boolean;
    readonly isTransaction: boolean;
    location(dbName?: string): string | null;
    exec(sql: string): void;
    prepare(sql: string): SqliteStatement;
    close(): void;
    enableLoadExtension?(allow: boolean): void;
    setAuthorizer?(callback: SqliteAuthorizerCallback | null): void;
}
export declare function openSqliteDatabase(location: string, options?: SqliteOpenOptions): SqliteDatabase;
/**
 * WAL-safe online snapshot of `db` into `destination`.
 *
 * On Node: delegates to `node:sqlite`'s `backup()`.
 * On Bun: the atomic `VACUUM INTO` path below.
 */
export declare function backupDatabase(db: SqliteDatabase, destination: string, options?: SqliteBackupOptions): Promise<number>;
/**
 * The Bun `VACUUM INTO` backup path, separated from runtime detection so its
 * atomicity contract is directly testable on any runtime. `VACUUM INTO` captures
 * a consistent online snapshot including committed WAL frames; the snapshot is
 * written to a sibling temp path and published with one atomic rename, so a
 * pre-existing destination is either the old complete file or the new complete
 * file — never deleted, truncated, or half-written.
 */
export declare function backupDatabaseViaVacuum(db: SqliteDatabase, destination: string, options?: SqliteBackupOptions): Promise<number>;
