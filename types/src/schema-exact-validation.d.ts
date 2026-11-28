import { type CensusEntry, type OwnerKind } from './schema-census.js';
import { type SqliteSchemaDescription } from './sqlite-schema.js';
export interface ExactSchemaError {
    readonly code: string;
    readonly message: string;
    readonly ownerKind: OwnerKind | 'undeclared';
    readonly owner: string;
    readonly objectKind: 'table' | 'column' | 'index' | 'trigger' | 'virtual-table' | 'shadow-table';
    readonly name: string;
}
export interface ExactSchemaStatement {
    all(...params: unknown[]): Array<Record<string, unknown>>;
    get(...params: unknown[]): Record<string, unknown> | null | undefined;
}
export interface ExactSchemaDb {
    prepare(sql: string): ExactSchemaStatement;
}
export type ExactSchemaOptions = {
    /** Check every declared lifecycle object, not only schema declarations. */
    validateCensus?: boolean;
};
export declare function validateExactSchema(db: ExactSchemaDb, census: ReadonlyMap<string, CensusEntry>, schemas: readonly SqliteSchemaDescription[], options?: ExactSchemaOptions): readonly ExactSchemaError[];
