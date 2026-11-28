import { type QueryCursor, type QueryDb, type QuerySnapshotDb, type QueryDependency, type QueryEntity, type QueryFilter, type QueryFilterTermNode, type QueryInvalidationHub, type QueryInvalidationSignal, type QueryOperator, type QueryPage, type QuerySort } from './query-scoped-read.js';
export declare const DYNAMIC_VALUE_TYPES: readonly ["text", "number", "epoch", "boolean", "option"];
export type DynamicValueType = (typeof DYNAMIC_VALUE_TYPES)[number];
export interface QueryFamilyDeclaration {
    readonly name: string;
    readonly host: QueryEntity;
    readonly catalog: QueryEntity;
    readonly elements: QueryEntity;
    readonly hostKey: string;
    readonly fieldKey: string;
    readonly typeField: string;
    readonly valueColumns: Readonly<Record<DynamicValueType, string>>;
    readonly maxPageSize?: number;
}
export interface CompiledQueryFamily {
    readonly name: string;
    readonly host: QueryEntity;
    readonly catalog: QueryEntity;
    readonly elements: QueryEntity;
    readonly hostKey: string;
    readonly fieldKey: string;
    readonly typeField: string;
    readonly valueColumns: Readonly<Record<DynamicValueType, string>>;
    readonly maxPageSize: number;
}
export interface QueryDynamicFilter {
    readonly fieldId: string;
    readonly op: QueryOperator;
    readonly value?: unknown;
}
export interface QueryDynamicSort {
    readonly dynamicFieldId: string;
    readonly direction: 'asc' | 'desc';
}
export type QueryFamilySort = QuerySort | QueryDynamicSort;
export interface QueryFamilyDynamicTermNode {
    readonly kind: 'dynamic';
    readonly fieldId: string;
    readonly op?: QueryOperator;
    readonly value?: unknown;
}
export interface QueryFamilyAndNode {
    readonly kind: 'and';
    readonly children: readonly QueryFamilyFilterExpression[];
}
export interface QueryFamilyOrNode {
    readonly kind: 'or';
    readonly children: readonly QueryFamilyFilterExpression[];
}
export interface QueryFamilyNotNode {
    readonly kind: 'not';
    readonly child: QueryFamilyFilterExpression;
}
export type QueryFamilyFilterExpression = QueryFilterTermNode | QueryFamilyDynamicTermNode | QueryFamilyAndNode | QueryFamilyOrNode | QueryFamilyNotNode;
export interface QueryFamilyRequest {
    readonly fieldId?: string;
    readonly op?: QueryOperator;
    readonly value?: unknown;
    readonly filters?: readonly QueryFilter[];
    readonly dynamicFilters?: readonly QueryDynamicFilter[];
    readonly where?: QueryFamilyFilterExpression | null;
    readonly expression?: QueryFamilyFilterExpression | null;
    readonly sort?: QueryFamilySort;
    readonly sortByDynamicField?: QueryDynamicSort | {
        readonly fieldId: string;
        readonly direction?: 'asc' | 'desc';
    };
    readonly pageSize: number;
    readonly cursor?: QueryCursor | null;
    readonly offset?: number;
    readonly includeCount?: boolean;
    readonly includeTotal?: boolean;
    readonly hydrate?: boolean;
}
export interface ExecuteQueryFamilyOptions {
    readonly maxPageSize?: number;
    readonly maxOffset?: number;
}
export declare function compileQueryFamily(input: unknown): CompiledQueryFamily;
export declare function executeQueryFamily(db: QuerySnapshotDb, family: CompiledQueryFamily, principal: unknown, request: unknown, options?: ExecuteQueryFamilyOptions): QueryPage;
export declare function queryFamilyDependencies(family: CompiledQueryFamily, scope: string, scopeField?: string, hostFields?: readonly string[]): readonly QueryDependency[];
export declare function registerQueryFamilyInvalidation(hub: QueryInvalidationHub, input: {
    id: string;
    family: CompiledQueryFamily;
    principal: unknown;
    db: QueryDb;
    revision: number;
    scope: string;
    scopeField?: string;
    hostFields?: readonly string[];
}): void;
export declare function queryFamilyChangedSince(hub: QueryInvalidationHub, input: {
    id: string;
    family: CompiledQueryFamily;
    principal: unknown;
    sinceRevision: number;
    revision: number;
}): QueryInvalidationSignal;
export interface QueryFamilyRegistry {
    register(declaration: unknown): CompiledQueryFamily;
    execute(name: string, db: QuerySnapshotDb, principal: unknown, request: unknown, options?: ExecuteQueryFamilyOptions): QueryPage;
    get(name: string): CompiledQueryFamily | undefined;
}
export declare function createQueryFamilyRegistry(): QueryFamilyRegistry;
