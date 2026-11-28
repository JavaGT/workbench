import type { DbHandle } from './driver.js';
import type { IntegrityReport } from './db-adapter.js';
import type { MIGRATION_LEDGER_TABLE, LedgerEntry } from './migration-ledger.js';
import { BACKUP_FORMAT_VERSION, type MaterializedBlobFile } from './backup/safety.js';
export { BACKUP_FORMAT_VERSION };
export type { MaterializedBlobFile };
export type BackupRetentionConfig = {
    readonly daily: number;
    readonly hourly: number;
};
export declare const DEFAULT_RETENTION: Readonly<BackupRetentionConfig>;
export type BackupBlobSource = {
    census(): Promise<readonly string[]> | readonly string[];
    materialize(generation: string, destBlobDir: string): Promise<readonly MaterializedBlobFile[]> | readonly MaterializedBlobFile[];
};
export type BackupMigrationLedgerState = {
    readonly table: typeof MIGRATION_LEDGER_TABLE;
    readonly appliedVersions: readonly LedgerEntry[];
    readonly maxVersion: number;
};
export type BackupBinnedGeneration = Readonly<{
    readonly generation: string;
    readonly name: string;
    readonly size: number;
    readonly binnedAt: string;
    readonly purgedAt?: string;
}>;
export type BackupManifest = {
    readonly formatVersion: typeof BACKUP_FORMAT_VERSION;
    readonly platformSchemaIdentity: string;
    readonly appSchemaIdentity: readonly string[];
    readonly migrationLedgerState: BackupMigrationLedgerState;
    readonly integrityResult: IntegrityReport;
    readonly blobGenerations: readonly string[];
    readonly createdAt: string;
    readonly completedAt: string;
    readonly status: 'complete' | 'partial';
    readonly encryption: 'none';
    readonly binnedGenerations?: readonly BackupBinnedGeneration[];
};
export type BackupDiagnostic = {
    readonly at: string;
    readonly stage: 'creation' | 'snapshot' | 'capture' | 'blob-copy' | 'manifest' | 'quarantine';
    readonly error: string;
    readonly detail?: Record<string, unknown>;
};
export type BackupResult = Readonly<{
    readonly ok: true;
    readonly status: 'complete';
    readonly backupId: string;
    readonly directory: string;
    readonly manifest: BackupManifest;
}> | Readonly<{
    readonly ok: false;
    readonly status: 'partial' | 'failed';
    readonly backupId: string;
    readonly directory: string;
    readonly quarantined: boolean;
    readonly manifest?: BackupManifest;
    readonly diagnostic: BackupDiagnostic;
}>;
export type BackupListing = Readonly<{
    readonly backupId: string;
    readonly directory: string;
    readonly manifest: BackupManifest;
    readonly createdAt: string;
}>;
export type TrimResult = Readonly<{
    readonly retained: number;
    readonly removed: readonly string[];
}>;
export type BackupSource = {
    readonly root: string | null;
    readonly handle: Pick<DbHandle, 'prepare'>;
    backupTo(destPath: string): Promise<number>;
    readonly writeCoordinator?: BackupWriteCoordinator;
};
export type BackupWriteCoordinator = {
    run<T>(fn: () => Promise<T> | T): Promise<T>;
};
export type BackupManagerOptions = {
    readonly source: BackupSource;
    readonly writeCoordinator: BackupWriteCoordinator;
    readonly blobs?: BackupBlobSource | null;
    readonly retention?: Partial<BackupRetentionConfig>;
    readonly now?: () => Date;
};
export type BackupManager = {
    backup(): Promise<BackupResult>;
    list(): readonly BackupListing[];
    trim(): Promise<TrimResult>;
    reconcile(): Readonly<{
        quarantined: readonly string[];
    }>;
    readonly retention: Readonly<BackupRetentionConfig>;
    readonly root: string;
};
export declare const MAX_DIAGNOSTIC_ERROR_LENGTH = 500;
export declare function createBackupManager(options: BackupManagerOptions): BackupManager;
