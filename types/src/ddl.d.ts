import type { DbHandle } from './driver.js';
interface DdlEntity {
    name: string;
    fields?: unknown;
    schedule?: Record<string, unknown>;
    indexes?: ReadonlyArray<{
        fields: readonly string[];
        unique: boolean;
    }>;
    /** Single-column (or tuple) UNIQUE constraints normalized by the compiler. */
    unique?: ReadonlyArray<readonly string[]>;
}
export declare function generatedIndexNames(entity: DdlEntity): string[];
export declare function generateDDL(entity: DdlEntity): string[];
export declare function generateSideTableDDL(entity: DdlEntity): string[];
export declare function executeDDL(entity: DdlEntity, db: DbHandle): void;
export declare function frameworkCursorSchema(): import("./sqlite-schema.js").SqliteSchemaDescription;
export declare function generateFrameworkDDL(): string[];
export declare function executeFrameworkDDL(db: DbHandle): void;
export {};
