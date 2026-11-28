import { type FrameworkOwnedObject } from './schema-table-census.js';
import type { OwnedObjectSet } from './framework-table-names.js';
export type ObjectKind = 'table' | 'index' | 'trigger' | 'virtual-table';
export type OwnerKind = 'framework' | 'entity' | 'schema' | 'plugin' | 'sqlite-artifact';
export interface CensusEntry {
    readonly kind: OwnerKind;
    readonly owner: string;
    readonly objectKind: ObjectKind | 'shadow-table';
    readonly name: string;
}
export interface FrameworkDeclaration {
    readonly tables?: readonly string[];
    readonly indexes?: readonly string[];
    readonly triggers?: readonly string[];
    readonly virtualTables?: readonly string[];
}
export interface EntityDeclaration {
    readonly name: string;
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly schedule?: Readonly<Record<string, unknown>>;
    readonly indexes?: readonly {
        fields: readonly string[];
    }[];
}
export interface SchemaColumnDeclaration {
    readonly name: string;
    readonly type?: string;
    readonly primaryKey?: boolean;
}
export interface SchemaForeignKeyDeclaration {
    readonly columns: readonly string[];
    readonly references: {
        readonly table: string;
        readonly columns: readonly string[];
    };
}
export interface SchemaTableDeclaration {
    readonly name: string;
    readonly columns: readonly SchemaColumnDeclaration[];
    readonly primaryKey?: readonly string[];
    readonly foreignKeys?: readonly SchemaForeignKeyDeclaration[];
    readonly indexes?: readonly {
        name: string;
    }[];
    readonly triggers?: readonly {
        name: string;
    }[];
}
export interface SchemaVirtualTableDeclaration {
    readonly name: string;
    readonly ownerPluginId: string;
    readonly shadowTables?: readonly string[];
}
export interface SchemaMigrationDeclaration {
    readonly namespace: string;
    readonly name: string;
    readonly version: number;
}
export interface SchemaExternalTableDeclaration {
    readonly name: string;
    readonly columns: readonly string[];
}
export interface SchemaExternalIndexDeclaration {
    readonly name: string;
}
export interface SchemaDeclaration {
    readonly name: string;
    readonly tables?: readonly SchemaTableDeclaration[];
    readonly externalTables?: readonly SchemaExternalTableDeclaration[];
    readonly externalTriggers?: readonly {
        name: string;
    }[];
    readonly externalIndexes?: readonly SchemaExternalIndexDeclaration[];
    readonly virtualTables?: readonly SchemaVirtualTableDeclaration[];
    readonly migrations?: readonly SchemaMigrationDeclaration[];
}
export interface PluginDeclaration {
    readonly id: string;
    readonly ownedObjects?: readonly {
        kind: ObjectKind;
        name: string;
    }[];
}
export interface ObservedObject {
    readonly type: 'table' | 'index' | 'trigger' | 'virtual-table';
    readonly name: string;
}
export interface CensusError {
    readonly code: string;
    readonly message: string;
    readonly objectKind?: string;
    readonly name?: string;
    readonly participants?: readonly string[];
}
export interface CensusInput {
    readonly framework?: FrameworkDeclaration;
    readonly schemaDeclarations?: readonly SchemaDeclaration[];
    readonly entities?: readonly EntityDeclaration[];
    readonly plugins?: readonly PluginDeclaration[];
    readonly observed?: readonly ObservedObject[];
    readonly db?: never;
}
export interface CensusResult {
    readonly census: ReadonlyMap<string, CensusEntry>;
    readonly errors: readonly CensusError[];
    readonly objectCount: number;
}
export declare function censusKey(objectKind: ObjectKind | 'shadow-table', name: string): string;
export declare function buildOwnershipCensus(input: CensusInput): CensusResult;
export type Observation = {
    readonly kind: 'owned';
    readonly owner: CensusEntry;
} | {
    readonly kind: 'undeclared';
    readonly object: ObservedObject;
};
export declare function classifyObservedObject(observed: ObservedObject, census: ReadonlyMap<string, CensusEntry>): Observation;
export declare function classifyObservedObjects(observed: readonly ObservedObject[], census: ReadonlyMap<string, CensusEntry>): readonly Observation[];
export type { FrameworkOwnedObject, OwnedObjectSet };
