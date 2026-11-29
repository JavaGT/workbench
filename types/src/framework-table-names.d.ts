export declare const RETIRED_FRAMEWORK_TABLE_NAMES: readonly ["_V16CapabilityClaim"];
export declare const FRAMEWORK_DDL_BEFORE_CURSORS: readonly string[];
export declare const FRAMEWORK_CURSOR_SCHEMA_SPEC: {
    name: string;
    tables: {
        name: string;
        columns: ({
            name: string;
            type: string;
            notNull: boolean;
            default?: undefined;
        } | {
            name: string;
            type: string;
            notNull: boolean;
            default: number;
        })[];
        primaryKey: string[];
    }[];
};
export declare const FRAMEWORK_CURSOR_TABLE_NAMES: readonly string[];
export declare const FRAMEWORK_DDL_AFTER_CURSORS: readonly string[];
export declare function frameworkDdlDeclarations(cursorDdl?: readonly string[]): string[];
export declare function frameworkDeclarationEntries(): DdlEntry[];
export type ObjectKind = 'table' | 'index' | 'trigger' | 'virtual-table';
export interface OwnedObjectSet {
    tables: string[];
    indexes: string[];
    triggers: string[];
    virtualTables: string[];
}
export declare function collectObjectNamesFromDdl(entries: readonly DdlEntry[], kinds?: {
    tables?: boolean;
    indexes?: boolean;
    triggers?: boolean;
    virtualTables?: boolean;
}): OwnedObjectSet;
export declare function stripSqlComments(sql: string): string;
export interface DdlEntry {
    source: string;
    sql: string;
}
export declare function collectTableNamesFromDdl(entries: DdlEntry[]): string[];
export declare const frameworkTableNamesWithoutAuthCompile: readonly string[];
export declare const frameworkReservedNamesWithoutAuthCompile: ReadonlySet<string>;
