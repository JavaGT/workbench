import { type CensusEntry } from './schema-census.js';
interface FieldDescriptor {
    kind?: string;
    mode?: string;
    type?: string;
    cells?: Record<string, unknown>;
    nullable?: boolean;
    optional?: boolean;
}
interface EntityRecord {
    name: string;
    fields?: Record<string, FieldDescriptor>;
}
interface Statement {
    all(...params: unknown[]): Array<Record<string, unknown>>;
}
interface DbLike {
    prepare(sql: string): Statement;
}
interface ColumnDeclaration {
    name: string;
    type?: string;
    notNull?: boolean;
    primaryKey?: boolean;
    defaultExpression?: string;
    default?: string | number;
}
interface ForeignKeyDeclaration {
    references: {
        table: string;
        columns: string[];
    };
    columns: string[];
    onDelete?: string;
    onUpdate?: string;
}
interface IndexDeclaration {
    name: string;
    unique?: boolean;
    columns: string[];
}
interface TableDeclaration {
    name: string;
    columns: ColumnDeclaration[];
    primaryKey?: string[];
    foreignKeys?: ForeignKeyDeclaration[];
    indexes?: IndexDeclaration[];
    triggers?: {
        name: string;
    }[];
}
export interface SchemaOwnedEntityOptions {
    readonly schemaName?: string;
    readonly census?: ReadonlyMap<string, CensusEntry>;
}
export declare function validateSchemaOwnedEntityTable(db: DbLike, entity: EntityRecord, declaration: TableDeclaration, options?: SchemaOwnedEntityOptions): void;
export {};
