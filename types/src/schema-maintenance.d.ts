import type { DbHandle } from './driver.js';
import type { WriteQueue } from './write-queue.js';
export declare const SCHEMA_MAINTENANCE_TABLE = "_SchemaMaintenance";
export type SchemaMaintenanceStep = {
    readonly id: string;
    readonly description: string;
    readonly run: (context: SchemaMaintenanceContext) => void | Promise<void>;
};
export type SchemaMaintenanceContext = Readonly<{
    db: DbHandle;
    progress: unknown;
    checkpoint(progress: unknown): void;
    withForeignKeysDisabled<T>(fn: () => T | Promise<T>): Promise<T>;
}>;
export type SchemaMaintenanceState = Readonly<{
    id: string;
    description: string;
    state: 'running' | 'completed' | 'failed';
    progress: unknown;
    attempts: number;
    lastError: string | null;
}>;
export type SchemaMaintenanceRunner = Readonly<{
    run(): Promise<readonly SchemaMaintenanceState[]>;
    states(): readonly SchemaMaintenanceState[];
}>;
export declare function createSchemaMaintenanceRunner({ db, steps, writeCoordinator, }: {
    readonly db: DbHandle | (() => DbHandle | null | undefined);
    readonly steps: readonly SchemaMaintenanceStep[];
    readonly writeCoordinator: WriteQueue;
}): SchemaMaintenanceRunner;
