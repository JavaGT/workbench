import type { Principal } from '../principal.js';
import { type EntityRecord } from '../row-grant.js';
type Row = Record<string, unknown>;
type HydrateFn = (row: Row, principal?: unknown, dispatch?: unknown) => Row;
type DeserializeFn = (row: Row) => Row;
type Statement = {
    run(...args: unknown[]): {
        changes: number;
    };
    get(...args: unknown[]): Row | undefined;
    all(...args: unknown[]): Row[];
};
type Db = {
    prepare(sql: string): Statement;
};
type ProjectRead = (entity: EntityRecord, row: Row, principal: Principal) => Promise<Row>;
type FieldHandle = {
    fieldName: string;
};
type RawRowDb = {
    prepare(sql: string): {
        get(...args: unknown[]): unknown;
    };
};
export declare function rawRow(db: RawRowDb | null | undefined, entity: {
    name: string;
} | string, id: unknown): Row | undefined;
export declare function makeQueryBuilder({ name, predicate, hydrate, defaultLimit, db }: {
    name: string;
    predicate: unknown;
    hydrate: HydrateFn;
    defaultLimit?: number | null;
    db: Db;
}): {
    sort(field: FieldHandle, dir?: string): /*elided*/ any;
    limit(n: number): /*elided*/ any;
    select(...handles: FieldHandle[]): /*elided*/ any;
    then(resolve: (rows: Row[]) => unknown, reject: (err: unknown) => unknown): void;
};
export declare function installEntityQueries(record: {
    [key: string]: unknown;
}, { name, hydrate, deserializeStoredCells, db, projectRead }: {
    name: string;
    hydrate: HydrateFn;
    deserializeStoredCells: DeserializeFn;
    db: Db;
    projectRead: ProjectRead;
}): void;
export {};
