import { type Migration, type MigrationRunOptions } from './migration-ledger.js';
import type { DbHandle } from './driver.js';
export declare const WORKBENCH_SUPPLIED_BY = "workbench@0.1.3";
export declare const WORKBENCH_MIGRATIONS: readonly Migration[];
export declare function ensureWorkbenchMigrationTable(db: DbHandle): void;
export declare function appliedWorkbenchVersion(db: DbHandle): number;
export declare function runWorkbenchMigrations(db: DbHandle, options?: MigrationRunOptions): void;
