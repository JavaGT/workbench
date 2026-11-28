import type { BackupWriteCoordinator, BackupManifest, BackupMigrationLedgerState } from './backup.js';
import type { MaterializedBlobFile } from './backup/safety.js';
export declare const RECOVERY_DATA_FILENAME = "data.sqlite";
export declare const BACKUPS_DIR = "backups";
export declare const QUARANTINE_DIR = "quarantine";
export declare const RECOVERY_MANAGED_SUBDIRECTORIES: readonly ["blobs", "staging", "backups", "quarantine", "recycle"];
export declare const STAGE_PREFIX = "data.sqlite.recovering-";
export declare const MIGRATION_LEDGER = "_SchemaMigration";
export declare const MAX_RECOVERY_DIAGNOSTIC_ERROR_LENGTH = 500;
export type RecoveryBlobSeam = {
    verifyBackupGeneration?(generation: string, backupBlobsDir: string): Promise<void> | void;
    materializeRestoreGeneration?(generation: string, backupBlobsDir: string, destBlobDir: string): Promise<readonly MaterializedBlobFile[]> | readonly MaterializedBlobFile[];
    censusAfterRestore?(generations: readonly string[], targetRoot: string): Promise<void> | void;
};
export type RecoveryMigrationValidator = (ledger: BackupMigrationLedgerState, manifest: BackupManifest) => void | Promise<void>;
export type RecoverySource = {
    readonly root: string;
    readonly dataFilename?: string;
    readonly writeCoordinator?: BackupWriteCoordinator;
    probeRecovery?(): RecoveryProbeResult;
};
export type RecoveryManagerOptions = {
    readonly source: RecoverySource;
    readonly writeCoordinator: BackupWriteCoordinator;
    readonly blobs?: RecoveryBlobSeam | null;
    readonly validateMigrationLedger?: RecoveryMigrationValidator | null;
    readonly now?: () => Date;
    readonly faults?: RecoveryFaultInjection;
};
export type RecoveryFaultInjection = {
    readonly beforeStage?: () => void;
    readonly beforeQuarantine?: () => void;
    readonly beforeRename?: () => void;
};
export type RecoveryProbeResult = Readonly<{
    ok: true;
    checkedAt: string;
}> | Readonly<{
    ok: false;
    reason: string;
    findings: readonly string[];
}>;
export type RecoveryListing = Readonly<{
    readonly backupId: string;
    readonly directory: string;
    readonly manifest: BackupManifest;
    readonly createdAt: string;
}>;
export type RecoveryState = Readonly<{
    ok: true;
    checkedAt: string;
}> | Readonly<{
    ok: false;
    state: 'recovery-required';
    reason: string;
    findings: readonly string[];
    interruptedRecovery: boolean;
    backups: readonly RecoveryListing[];
}>;
export type RecoveryCensus = {
    readonly schema: Readonly<{
        ok: boolean;
        findings: readonly string[];
    }>;
    readonly blobs: Readonly<{
        ok: boolean;
        reason?: string;
    }>;
};
export type RecoveryResult = Readonly<{
    ok: true;
    status: 'restored';
    backupId: string;
    directory: string;
    quarantinedDatabase: string | null;
    census: RecoveryCensus;
}> | Readonly<{
    ok: false;
    status: 'rejected' | 'failed';
    backupId: string;
    reason: string;
    validation?: readonly string[];
    quarantined?: readonly string[];
    census?: RecoveryCensus;
}>;
export type FreshRecoveryResult = Readonly<{
    ok: true;
    status: 'restored';
    backupId: string;
    directory: string;
    census: RecoveryCensus;
}> | Readonly<{
    ok: false;
    status: 'rejected' | 'failed';
    backupId: string;
    reason: string;
    validation?: readonly string[];
    census?: RecoveryCensus;
}>;
export type RecoveryManager = {
    probe(): RecoveryState;
    list(): readonly RecoveryListing[];
    reconcile(): Readonly<{
        quarantined: readonly string[];
    }>;
    recover(options: {
        backupId: string;
    }): Promise<RecoveryResult>;
    recoverIntoFreshDirectory(options: {
        backupId: string;
        directory: string;
    }): Promise<FreshRecoveryResult>;
    readonly root: string;
};
export type RecoveryCliAction = Readonly<{
    action: 'probe';
}> | Readonly<{
    action: 'list';
}> | Readonly<{
    action: 'recover';
    backupId: string;
}>;
export type RecoveryCliArgs = Readonly<{
    dir?: string;
    action: RecoveryCliAction;
    help: boolean;
}>;
