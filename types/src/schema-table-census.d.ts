import { type DdlEntry, type ObjectKind, type OwnedObjectSet } from './framework-table-names.js';
export declare function collectTableNamesFromDdl(entries: DdlEntry[]): readonly string[];
export declare function declaredTableNames(entities: readonly {
    name: string;
}[]): readonly string[];
export declare const frameworkTableNames: readonly string[];
export interface FrameworkOwnedObject {
    readonly kind: ObjectKind;
    readonly name: string;
    readonly fromAuthEntity?: string;
}
export declare function collectEntityObjects(entity: {
    name: string;
}): OwnedObjectSet;
export declare const frameworkObjects: readonly FrameworkOwnedObject[];
export declare const frameworkReservedNames: ReadonlySet<string>;
/**
 * App-lint helper: reject SQL that references a framework-owned table by name.
 * Matches FROM/JOIN/INTO/UPDATE/TABLE/USING table refs (quoted or bare).
 * Does not execute SQL. String literals and comments are ignored.
 */
export declare function assertNoFrameworkTableSql(sql: unknown): void;
