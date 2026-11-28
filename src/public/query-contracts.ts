// Authored public contract vocabulary consumed by the client and root entries.
//
// Moved verbatim from the formerly hand-written root `index.d.ts` so the client
// declaration can be generated from authored TypeScript. A later B1 slice
// re-points these at the implementation modules they mirror.

export type QueryOperator = (typeof QUERY_OPERATORS)[number];

export type QueryFieldType = keyof typeof OPERATORS_BY_FIELD_TYPE;

export interface QueryFilter {
  readonly field: string;
  readonly op: QueryOperator;
  readonly value?: unknown;
}

export interface QueryFilterTermNode {
  readonly kind: 'term';
  readonly field: string;
  readonly op?: QueryOperator;
  readonly value?: unknown;
}

export interface QueryFilterAndNode {
  readonly kind: 'and';
  readonly children: readonly QueryFilterExpression[];
}

export interface QueryFilterOrNode {
  readonly kind: 'or';
  readonly children: readonly QueryFilterExpression[];
}

export interface QueryFilterNotNode {
  readonly kind: 'not';
  readonly child: QueryFilterExpression;
}

export type QueryFilterExpression =
  | QueryFilterTermNode
  | QueryFilterAndNode
  | QueryFilterOrNode
  | QueryFilterNotNode;

export interface QuerySort {
  readonly field: string;
  readonly direction: 'asc' | 'desc';
}

export interface QueryContract {
  readonly entity: string;
  readonly filters?: readonly QueryFilter[];
  readonly where?: QueryFilterExpression | null;
  readonly expression?: QueryFilterExpression | null;
  readonly sort: QuerySort;
  readonly pageSize: number;
}

export interface QueryCursor {
  readonly queryIdentity: string;
  readonly sortValue: unknown;
  readonly id: string;
}

export interface QueryPage<Row extends Record<string, unknown> = Record<string, unknown>> {
  readonly rows: readonly Row[];
  readonly revision: number;
  readonly hasMore: boolean;
  readonly nextCursor: QueryCursor | null;
  readonly queryIdentity: string;
  readonly offset?: number;
  readonly count?: number;
  readonly filteredTotal?: number;
  readonly total?: number;
}

export type QueryPageDecision = 'accept' | 'reject-stale';

export type QueryInvalidationKind = 'unchanged' | 'changed' | 'resync' | 'denied';

export interface QueryInvalidationSignal {
  readonly kind: QueryInvalidationKind;
  readonly revision: number;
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

export type QueryFamilyFilterExpression =
  | QueryFilterTermNode
  | QueryFamilyDynamicTermNode
  | QueryFamilyAndNode
  | QueryFamilyOrNode
  | QueryFamilyNotNode;

export interface QueryFamilyRequest {
  readonly fieldId?: string;
  readonly op?: QueryOperator;
  readonly value?: unknown;
  readonly filters?: readonly QueryFilter[];
  readonly dynamicFilters?: readonly QueryDynamicFilter[];
  readonly where?: QueryFamilyFilterExpression | null;
  readonly expression?: QueryFamilyFilterExpression | null;
  readonly sort?: QueryFamilySort;
  readonly sortByDynamicField?:
    | QueryDynamicSort
    | { readonly fieldId: string; readonly direction?: 'asc' | 'desc' };
  readonly pageSize: number;
  readonly cursor?: QueryCursor | null;
  readonly offset?: number;
  readonly includeCount?: boolean;
  readonly includeTotal?: boolean;
  readonly hydrate?: boolean;
}

export declare const QUERY_OPERATORS: readonly ['eq', 'in', 'gt', 'gte', 'lt', 'lte', 'contains', 'isEmpty', 'isNotEmpty'];

export declare const OPERATORS_BY_FIELD_TYPE: Readonly<{
  readonly text: readonly ['eq', 'in', 'contains', 'isEmpty', 'isNotEmpty'];
  readonly number: readonly ['eq', 'in', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'];
  readonly date: readonly ['eq', 'in', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'];
  readonly epoch: readonly ['eq', 'in', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'];
  readonly boolean: readonly ['eq', 'isEmpty', 'isNotEmpty'];
  readonly ref: readonly ['eq', 'in', 'isEmpty', 'isNotEmpty'];
  readonly option: readonly ['eq', 'in', 'isEmpty', 'isNotEmpty'];
}>;
