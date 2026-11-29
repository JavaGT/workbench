import { type QueryEntity, type QueryFilter, type QueryFilterExpression, type QuerySnapshotDb } from '../query-scoped-read.js';
export declare const QUERY_AGGREGATE_OPERATIONS: readonly ["count", "countDistinct", "sum", "avg", "min", "max"];
export type QueryAggregateOperation = (typeof QUERY_AGGREGATE_OPERATIONS)[number];
export declare const QUERY_AGGREGATE_MAX_DIMENSIONS = 4;
export declare const QUERY_AGGREGATE_MAX_MEASURES = 8;
export declare const QUERY_AGGREGATE_MAX_SORTS = 4;
export declare const QUERY_AGGREGATE_MAX_LIMIT = 500;
export declare const QUERY_AGGREGATE_MAX_OFFSET = 100000;
export type QueryAggregateMeasure = {
    readonly op: 'count';
    readonly alias: string;
    readonly field?: never;
} | {
    readonly op: 'countDistinct' | 'min' | 'max';
    readonly alias: string;
    readonly field: string;
} | {
    readonly op: 'sum' | 'avg';
    readonly alias: string;
    readonly field: string;
};
export interface QueryAggregateSort {
    readonly key: string;
    readonly direction: 'asc' | 'desc';
}
export interface QueryAggregateContract {
    readonly entity: string;
    readonly filters?: readonly QueryFilter[];
    readonly where?: QueryFilterExpression | null;
    readonly expression?: QueryFilterExpression | null;
    readonly groupBy: readonly string[];
    readonly measures: readonly QueryAggregateMeasure[];
    readonly sort?: readonly QueryAggregateSort[];
    readonly limit: number;
    readonly offset?: number;
    readonly includeTotal?: boolean;
}
export interface CompiledQueryAggregate {
    readonly entity: string;
    readonly identity: string;
    readonly filters: readonly QueryFilter[];
    readonly where: QueryFilterExpression | null;
    readonly groupBy: readonly string[];
    readonly measures: readonly QueryAggregateMeasure[];
    readonly sort: readonly QueryAggregateSort[];
    readonly limit: number;
    readonly offset: number;
    readonly includeTotal: boolean;
    readonly dependencyFields: readonly string[];
}
export interface QueryAggregateResult {
    readonly rows: readonly Record<string, unknown>[];
    readonly revision: number;
    readonly queryIdentity: string;
    readonly offset: number;
    readonly limit: number;
    readonly totalGroups?: number;
    readonly hasMore?: boolean;
}
export declare function compileQueryAggregate(input: unknown, entity: QueryEntity): CompiledQueryAggregate;
export declare function executeQueryAggregate(db: QuerySnapshotDb, entity: QueryEntity, principal: unknown, compiled: CompiledQueryAggregate): QueryAggregateResult;
