import { type DbHandle } from './driver.js';
export declare const MIGRATION_LEDGER_TABLE = "_SchemaMigration";
export declare const RESERVED_NAMESPACE = "workbench";
export declare const MIGRATION_DDL = "CREATE TABLE IF NOT EXISTS _SchemaMigration (\n  namespace TEXT NOT NULL,\n  version INTEGER NOT NULL,\n  name TEXT NOT NULL,\n  checksum TEXT NOT NULL,\n  appliedAt TEXT NOT NULL,\n  suppliedBy TEXT,\n  PRIMARY KEY (namespace, version)\n)";
export type Migration = {
    namespace: string;
    name: string;
    version: number;
    /** Explicit cross-namespace dependencies, e.g. `"workbench@5"`. */
    dependencies?: readonly string[];
    /** Pinned fingerprint; when absent the runner derives one from the `up` source. */
    checksum?: string;
    /** The package/app version that supplied this migration. */
    suppliedBy?: string;
    up: (db: DbHandle) => void;
};
export type MigrationRunOptions = {
    now?: () => string;
    /** Default `suppliedBy` recorded for migrations that declare none. */
    suppliedBy?: string;
    /** Receives migrations refused because their work cannot be atomic in this lane. */
    onNonTransactionalMigration?: (error: NonTransactionalMigrationError) => void;
};
/**
 * A migration attempted SQLite work that cannot participate in the ledger's
 * transaction. A6 maintenance work must use its dedicated maintenance surface
 * instead of being recorded as an atomic migration.
 */
export declare class NonTransactionalMigrationError extends Error {
    readonly migration: Pick<Migration, 'namespace' | 'version' | 'name'>;
    readonly operation: string;
    constructor(migration: Migration, operation: string);
}
export type AppliedLedgerRow = Readonly<{
    namespace: string;
    version: number;
    name: string;
    checksum: string;
    appliedAt: string;
    suppliedBy: string | null;
}>;
export type LedgerEntry = Readonly<{
    namespace: string;
    version: number;
}>;
export type MigrationLedgerState = {
    readonly table: typeof MIGRATION_LEDGER_TABLE;
    readonly appliedVersions: readonly LedgerEntry[];
    readonly maxVersion: number;
};
export declare function isReservedNamespace(namespace: string): boolean;
/**
 * Immutable fingerprint of a migration's canonical source.
 *
 * Prefer declaring an explicit `checksum` on every migration (e.g. a SHA-256
 * of canonical SQL or a pinned content identifier): when `checksum` is omitted,
 * this falls back to hashing `migration.up.toString()`, which can differ
 * across runtimes (Node/V8 vs Bun/JavaScriptCore) or bundlers/minifiers.
 */
export declare function checksumOf(migration: Migration): string;
export declare function ensureMigrationTable(db: DbHandle): void;
export declare function ledgerRows(db: DbHandle): AppliedLedgerRow[];
/** Per-namespace applied versions, ascending, as a sorted array per namespace. */
export declare function appliedVersionsByNamespace(db: DbHandle): ReadonlyMap<string, readonly number[]>;
/**
 * The ledger state that exists in a database (a fresh DB starts empty; the
 * table is never created here — capture must not mutate the snapshot).
 */
export declare function migrationLedgerStateOf(db: DbHandle): MigrationLedgerState;
/**
 * Declaration-level validation (no DB): reserved-namespace impersonation,
 * positive versions, duplicates within a namespace, dependency syntax, and the
 * per-namespace contiguity policy. Cross-namespace dependencies that name an
 * undeclared namespace are deferred to the runner (they may already be applied).
 */
export declare function validateMigrations(migrations: readonly Migration[], { allowReserved }?: {
    allowReserved?: boolean;
}): void;
export type LedgerRunnerOptions = MigrationRunOptions & {
    /** Run the whole lane in one transaction (the package lane's Sol-ruling shape). */
    singleTransaction?: boolean;
    /** Allow the reserved `workbench` namespace (package lane only). */
    allowReserved?: boolean;
};
export declare function runLedgerMigrations(db: DbHandle, migrations: readonly Migration[], options?: LedgerRunnerOptions): void;
export declare function runMigrations(db: DbHandle, migrations?: readonly Migration[], options?: MigrationRunOptions): void;
