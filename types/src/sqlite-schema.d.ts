import { type DbHandle } from './driver.js';
export declare function quoteIdent(name: string): string;
interface SqliteSchemaInput {
    name?: unknown;
    tables?: unknown;
    externalTables?: unknown;
    externalTriggers?: unknown;
    externalIndexes?: unknown;
    adoptTables?: unknown;
    migrations?: unknown;
    virtualTables?: unknown;
}
/** The read-only slice of a database handle adoption needs (PRAGMAs + sqlite_schema). */
export interface AdoptableDb {
    prepare(sql: string): {
        all(...params: unknown[]): Array<Record<string, unknown>>;
    };
}
/** Declaration-only knowledge produced by adoption. Nothing here is created. */
export interface AdoptedExternalTables {
    readonly externalTables: readonly {
        name: string;
        columns: readonly string[];
    }[];
    readonly externalIndexes: readonly {
        name: string;
        table?: string;
    }[];
}
export interface AdoptExternalTablesOptions {
    /**
     * Compile a full schema description instead of returning raw declarations.
     * With `name` supplied, `tables` may add Workbench-owned tables to that schema.
     */
    name?: string;
    tables?: readonly SqliteTableSpec[];
}
export interface AdoptTablesInput {
    db: AdoptableDb;
    tables: readonly string[];
}
/**
 * Adopt existing app-owned tables as declaration-only knowledge for the
 * Workbench startup census. The tables and their non-SQLite indexes are read
 * from the live schema; this function never mutates it. With `options.name`,
 * returns a complete compiled schema (optionally with `options.tables`); by
 * default returns `{ externalTables, externalIndexes }` for `defineSqliteSchema`.
 */
export declare function adoptExternalTables(db: AdoptableDb, tableNames: readonly string[], options?: AdoptExternalTablesOptions): AdoptedExternalTables | SqliteSchemaDescription;
export interface SqliteColumnSpec {
    name: string;
    type: string;
    primaryKey?: boolean;
    notNull?: boolean;
    default?: number | string;
    defaultExpression?: string;
    collation?: string;
    check?: string;
}
export interface SqliteForeignKeySpec {
    columns: readonly string[];
    references: {
        table: string;
        columns: readonly string[];
    };
    onDelete?: string;
    onUpdate?: string;
}
export interface SqliteIndexSpec {
    name: string;
    unique?: boolean;
    columns?: readonly string[];
    expression?: readonly string[];
    where?: string;
}
export interface SqliteUniqueConstraintSpec {
    name?: string;
    columns: readonly string[];
}
export interface SqliteCheckConstraintSpec {
    name?: string;
    expression: string;
}
export interface SqliteTriggerSpec {
    name: string;
    timing: 'before' | 'after' | 'instead of';
    event: 'insert' | 'update' | 'delete';
    columnNames?: readonly string[];
    when?: string;
    body: string;
}
export interface SqliteVirtualTableSpec {
    name: string;
    module: string;
    options: readonly string[];
    ownerPluginId: string;
    shadowTables: readonly string[];
}
export interface SqliteTableSpec {
    name: string;
    columns: readonly SqliteColumnSpec[];
    primaryKey?: readonly string[];
    foreignKeys?: readonly SqliteForeignKeySpec[];
    indexes?: readonly SqliteIndexSpec[];
    unique?: readonly SqliteUniqueConstraintSpec[];
    check?: readonly SqliteCheckConstraintSpec[];
    strict?: boolean;
    withoutRowid?: boolean;
    triggers?: readonly SqliteTriggerSpec[];
}
export interface SqliteMigrationSpec {
    namespace: string;
    name: string;
    version: number;
    dependencies?: readonly string[];
    up: (db: DbHandle) => void;
}
export interface SqliteSchemaSpec {
    name: string;
    tables: readonly SqliteTableSpec[];
    externalTables?: readonly {
        name: string;
        columns: readonly string[];
    }[];
    externalTriggers?: readonly {
        name: string;
    }[];
    externalIndexes?: readonly (string | {
        name: string;
        table?: string;
    })[];
    adoptTables?: AdoptTablesInput;
    virtualTables?: readonly SqliteVirtualTableSpec[];
    migrations?: readonly SqliteMigrationSpec[];
}
export interface SqliteSchemaDescription {
    name: string;
    tableNames: readonly string[];
    tables: readonly SqliteTableSpec[];
    /** Tables supplied outside this schema's lifecycle, retained for startup census validation. */
    externalTables: readonly {
        name: string;
        columns: readonly string[];
    }[];
    /** Triggers supplied outside this schema's lifecycle, retained for startup census validation. */
    externalTriggers: readonly {
        name: string;
    }[];
    /** Indexes supplied outside this schema's lifecycle, retained for startup census validation. */
    externalIndexes: readonly {
        name: string;
        table?: string;
    }[];
    virtualTables: readonly SqliteVirtualTableSpec[];
    triggers: readonly SqliteTriggerSpec[];
    migrations: readonly SqliteMigrationSpec[];
    ddl: readonly string[];
    virtualTableDdl: readonly string[];
    triggerDdl: readonly string[];
    prepare(db: DbHandle, options?: {
        skipMigrations?: boolean;
        skipIndexes?: boolean;
        now?: () => string;
    }): void;
}
export declare function defineSqliteSchema(spec: SqliteSchemaInput): SqliteSchemaDescription;
export {};
