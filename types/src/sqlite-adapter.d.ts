import { type SqliteBackupOptions } from './sqlite-driver.js';
import { type DbAdapter, type DbAdapterConfig, type OpenedDatabase } from './db-adapter.js';
import type { BackupWriteCoordinator } from './backup.js';
import { type RecoveryProbeResult } from './recovery.js';
export { DB_OWNED_ERROR_CODE, DirectoryOwnedError } from './directory-lock.js';
export declare const SQLITE_DATA_FILENAME = "data.sqlite";
export declare const SQLITE_LOCK_FILENAME = "lock.sqlite";
export declare const MANAGED_SUBDIRECTORIES: readonly ["blobs", "staging", "backups", "quarantine", "recycle"];
export declare const WAL_GUARD_INTERVAL_MS = 60000;
export declare const WAL_GUARD_SIZE_THRESHOLD_BYTES: number;
export type { SqliteBackupOptions };
export interface OpenedSqliteDatabase extends OpenedDatabase {
    readonly mode: 'file' | 'memory';
    readonly root: string | null;
    isManagedPath(p: string): boolean;
    backupTo(destPath: string, options?: SqliteBackupOptions): Promise<number>;
    writeCoordinator?: BackupWriteCoordinator;
    probeRecovery(): RecoveryProbeResult;
    teardown(): void;
}
export interface SqliteDbAdapter extends DbAdapter {
    readonly config: DbAdapterConfig;
    readonly root: string | null;
    isManagedPath(p: string): boolean;
    open(): Promise<OpenedDatabase>;
}
export declare function openSqliteAdapter(config?: DbAdapterConfig): OpenedSqliteDatabase;
export declare function openMemoryAdapter(): OpenedSqliteDatabase;
export declare function createSqliteAdapter(config?: DbAdapterConfig): SqliteDbAdapter;
