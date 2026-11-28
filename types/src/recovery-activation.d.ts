import type { BackupManifest } from './backup.js';
import { type RecoveryBlobSeam, type RecoveryResult, type RecoveryCensus } from './recovery-types.js';
export type RecoveryActivatorDeps = {
    readonly blobs: RecoveryBlobSeam | null;
    readonly quarantineDir: string;
    readonly root: string;
    readonly dataFilename: string;
    readonly now: () => Date;
};
export type RecoveryActivator = {
    quarantineDatabaseFiles(): string | null;
    quarantineFailedAttempt(backupId: string, stagePath: string, phase: 'stage' | 'activation', quarantinedSoFar: readonly string[], err: unknown): RecoveryResult;
    materializeRestoredBlobs(manifest: BackupManifest, backupDir: string, targetRoot: string): Promise<void>;
    runCensus(dbFilePath: string, manifest: BackupManifest, targetRoot: string): Promise<RecoveryCensus>;
    schemaCensusOf(dbFilePath: string, manifest: BackupManifest): RecoveryCensus['schema'];
    quickCheckFile(filePath: string): {
        ok: true;
    } | {
        ok: false;
        reason: string;
    };
};
export declare function createRecoveryActivator(deps: RecoveryActivatorDeps): RecoveryActivator;
