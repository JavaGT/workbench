import { MIGRATION_LEDGER_TABLE, type LedgerEntry } from '../migration-ledger.js';
import type { SqliteDatabase } from '../sqlite-driver.js';
import type { IntegrityReport } from '../db-adapter.js';
export declare const BACKUP_FORMAT_VERSION: 1;
export declare const BACKUP_NAME: RegExp;
export declare function isValidBackupId(value: unknown): value is string;
export declare function formatTimestamp(date: Date): string;
export declare function parseBackupTimestamp(name: string): Date | null;
export declare function isDirectory(p: string): boolean;
export declare function isCompleteBackupDir(dir: string): boolean;
type ManifestLike = {
    readonly formatVersion?: unknown;
    readonly status?: unknown;
};
export declare function readCompleteManifest<M extends ManifestLike>(dir: string): M | null;
export type CompleteBackupListing<M> = Readonly<{
    readonly backupId: string;
    readonly directory: string;
    readonly manifest: M;
    readonly createdAt: string;
}>;
export declare function listCompleteBackups<M extends ManifestLike & {
    readonly createdAt: string;
}>(backupsDir: string): readonly CompleteBackupListing<M>[];
export type SafetyDiagnostic = Readonly<{
    readonly at: string;
    readonly stage: string;
    readonly error: string;
    readonly detail?: Record<string, unknown>;
}>;
export declare function writeDiagnostic(dir: string, diagnostic: SafetyDiagnostic): void;
export declare function createQuarantineMover(quarantineDir: string): (dir: string) => string;
export type QuarantineSweepOptions = Readonly<{
    readonly backupsDir: string;
    readonly diagnosticError: string;
    readonly moveToQuarantine: (dir: string) => string;
    readonly now: () => Date;
    readonly onFailure: (err: unknown, dir: string) => void;
}>;
export declare function quarantineIncompleteBackups(options: QuarantineSweepOptions): string[];
export type QuickCheckOptions = Readonly<{
    readonly describeError?: (err: unknown) => string;
}>;
export declare function quickCheckOf(db: SqliteDatabase, options?: QuickCheckOptions): IntegrityReport;
export type SchemaIdentity = Readonly<{
    platformSchemaIdentity: string;
    appSchemaIdentity: string[];
}>;
export declare function schemaIdentityOf(db: SqliteDatabase): SchemaIdentity;
export declare function readMigrationLedger(db: SqliteDatabase, table?: typeof MIGRATION_LEDGER_TABLE): {
    readonly table: typeof MIGRATION_LEDGER_TABLE;
    readonly appliedVersions: readonly LedgerEntry[];
    readonly maxVersion: number;
};
export declare function compareLedgerEntry(a: LedgerEntry, b: LedgerEntry): number;
export type MaterializedBlobFile = Readonly<{
    readonly name: string;
    readonly size: number;
}>;
export type MaterializationVerification = Readonly<{
    ok: true;
} | {
    ok: false;
    reason: string;
}>;
export type VerifyMaterializationOptions = Readonly<{
    readonly directoryLabel?: string;
}>;
export declare function verifyMaterialization(generation: string, destBlobDir: string, report: readonly MaterializedBlobFile[] | undefined, options?: VerifyMaterializationOptions): MaterializationVerification;
export declare function createMessageSanitizer(maxLength: number): {
    readonly sanitizeMessage: (value: string) => string;
    readonly sanitizeError: (err: unknown) => string;
};
export {};
