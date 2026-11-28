import type { BackupManifest, BackupMigrationLedgerState } from './backup.js';
import { type RecoveryBlobSeam, type RecoveryMigrationValidator } from './recovery-types.js';
export type RecoveryValidatorDeps = {
    readonly blobs: RecoveryBlobSeam | null;
    readonly validateMigrationLedger: RecoveryMigrationValidator | null;
};
export type BackupValidation = {
    ok: true;
    manifest: BackupManifest;
} | {
    ok: false;
    failures: string[];
};
export type RecoveryValidator = {
    validateBackup(backupDir: string): Promise<BackupValidation>;
    validateManifestShape(manifest: BackupManifest): string[];
    validateLedgerShape(ledger: Partial<BackupMigrationLedgerState>): string[];
    validateBlobAvailability(manifest: BackupManifest, backupDir: string): Promise<string[]>;
};
export declare function createRecoveryValidator(deps: RecoveryValidatorDeps): RecoveryValidator;
