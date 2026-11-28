export declare const QUERY_OPERATORS: readonly ["eq", "in", "gt", "gte", "lt", "lte", "contains", "isEmpty", "isNotEmpty"];
export type QueryOperator = (typeof QUERY_OPERATORS)[number];
export declare const OPERATORS_BY_FIELD_TYPE: Readonly<{
    text: readonly ["eq", "in", "contains", "isEmpty", "isNotEmpty"];
    number: readonly ["eq", "in", "gt", "gte", "lt", "lte", "isEmpty", "isNotEmpty"];
    date: readonly ["eq", "in", "gt", "gte", "lt", "lte", "isEmpty", "isNotEmpty"];
    epoch: readonly ["eq", "in", "gt", "gte", "lt", "lte", "isEmpty", "isNotEmpty"];
    boolean: readonly ["eq", "isEmpty", "isNotEmpty"];
    ref: readonly ["eq", "in", "isEmpty", "isNotEmpty"];
    option: readonly ["eq", "in", "isEmpty", "isNotEmpty"];
}>;
export type QueryFieldType = keyof typeof OPERATORS_BY_FIELD_TYPE;
export declare const QUERY_PAGE_SIZE_MIN = 1;
export declare const QUERY_PAGE_SIZE_MAX = 100;
export declare const QUERY_PAGE_SIZE_CEILING = 500;
export declare const QUERY_OFFSET_MAX = 100000;
export declare const QUERY_EXPRESSION_MAX_DEPTH = 8;
export declare const QUERY_EXPRESSION_MAX_LEAVES = 32;
export declare const QUERY_REGISTRATION_MAX = 32;
export declare const QUERY_REGISTRATION_TTL_MS: number;
export declare class QueryScopedReadError extends Error {
    constructor(message: string);
}
export declare class QueryContentionError extends Error {
    constructor(message?: string);
}
type Statement = {
    get(...args: unknown[]): Record<string, unknown> | undefined | unknown;
    all(...args: unknown[]): unknown[];
};
export type QueryDb = {
    prepare(sql: string): Statement;
    exec?(sql: string): unknown;
    readonly isTransaction?: boolean;
};
export type QuerySnapshotDb = QueryDb & {
    exec(sql: string): unknown;
};
export interface QueryEntity {
    readonly name: string;
    readonly fields: Readonly<Record<string, {
        readonly kind?: string;
        readonly type?: string;
        readonly role?: unknown;
        readonly [property: string]: unknown;
    }>>;
    scopeFilter?(principal: unknown): {
        sql: string;
        params: Record<string, unknown>;
    };
    deserializeRow?(row: Record<string, unknown>): Record<string, unknown>;
    readonly scopeAst?: unknown;
    /**
     * Compiled SQL read scope. Its presence is what makes an entity queryable:
     * a can-only grant (no scope clause) leaves this undefined, and its
     * scopeFilter admits every row for the runtime .can layer to post-filter.
     * The query layer has no such post-filter, so it must reject the entity.
     */
    readonly readScope?: unknown;
}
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
export type QueryFilterExpression = QueryFilterTermNode | QueryFilterAndNode | QueryFilterOrNode | QueryFilterNotNode;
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
export interface CompileQueryContractOptions {
    readonly maxPageSize?: number;
}
export interface QueryCursor {
    readonly queryIdentity: string;
    readonly sortValue: unknown;
    readonly id: string;
}
export interface CompiledQuery {
    readonly entity: string;
    readonly identity: string;
    readonly filters: readonly QueryFilter[];
    readonly where: QueryFilterExpression | null;
    readonly sort: QuerySort;
    readonly pageSize: number;
    readonly maxPageSize: number;
    readonly dependencyFields: readonly string[];
}
export interface ExecuteQueryPageOptions {
    readonly cursor?: QueryCursor | null;
    readonly offset?: number;
    readonly maxOffset?: number;
    readonly includeCount?: boolean;
    readonly includeTotal?: boolean;
    readonly hydrate?: boolean;
}
export interface QueryPage {
    readonly rows: readonly Record<string, unknown>[];
    readonly revision: number;
    readonly hasMore: boolean;
    readonly nextCursor: QueryCursor | null;
    readonly queryIdentity: string;
    /**
     * The raw sort key of each row, parallel to `rows`. HTTP routes use it to
     * rebuild a keyset cursor AFTER an authorization post-filter removes rows;
     * it is internal pagination evidence, never part of the JSON page body.
     */
    readonly sortValues?: readonly unknown[];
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
export interface QueryDependency {
    readonly entity: string;
    readonly fields: readonly string[];
    readonly scope: string;
    readonly scopeField?: string;
}
export interface PendingQueryWrite {
    readonly id: string;
    readonly verb: 'create' | 'update' | 'remove';
    readonly fields?: Readonly<Record<string, unknown>>;
}
export interface OptimisticQueryPage {
    readonly rows: readonly Record<string, unknown>[];
    readonly revision: number;
    readonly membershipUncertain: boolean;
}
export interface FilterExpressionCompileState {
    leaves: number;
    paramIndex: number;
}
export interface CompiledExpressionLeaf {
    readonly sql: string;
    readonly normalized: unknown;
    readonly fields: readonly string[];
}
export interface CustomSortSpec {
    readonly joinSql: string;
    readonly sortColumn: string;
    readonly direction: 'asc' | 'desc';
    readonly params?: Record<string, unknown>;
}
/**
 * A query can only be authorized when the entity carries a compiled SQL row
 * scope. A `.can-only` grant leaves `readScope` undefined and its scopeFilter
 * returns `1=1` — safe for REST/live, which post-filter each row through the
 * runtime grant, but a full-table leak here because the query layer trusts the
 * compiled scope as the whole authorization decision. Fail closed, in one
 * place, for every query entry point.
 */
export declare function assertQueryableEntity(entity: QueryEntity): void;
export declare function resolveMaxPageSize(maxPageSize?: number): number;
export declare function resolveMaxOffset(maxOffset?: number): number;
export declare function queryAuthorizationFields(entity: QueryEntity): string[];
export declare function compileFilterPredicate(input: {
    column: string;
    op: QueryOperator;
    value: unknown;
    fieldType: string;
    params: Record<string, unknown>;
    index: number;
}): string;
export declare function compileHostFilter(filter: unknown, entity: QueryEntity, params: Record<string, unknown>, index: number, options?: {
    allowKind?: boolean;
    label?: string;
}): {
    sql: string;
    field: string;
    op: QueryOperator;
    value: unknown;
};
export declare function compileFilterExpression(node: unknown, compileLeaf: (node: Record<string, unknown>, state: FilterExpressionCompileState) => CompiledExpressionLeaf, state?: FilterExpressionCompileState, depth?: number): CompiledExpressionLeaf;
export declare function compileQueryContract(input: unknown, entity: QueryEntity, options?: CompileQueryContractOptions): CompiledQuery;
export declare function asSafeRevision(value: unknown, label: string): number;
export declare function readCommittedRevision(db: QueryDb): number;
/** Rewrite `:name` placeholders so two compiled grants cannot share a bind key. */
export declare function namespaceSqlParams(sql: string, params: Record<string, unknown>, prefix: string): {
    sql: string;
    params: Record<string, unknown>;
};
export declare function keysetSql(sortColumn: string, direction: 'asc' | 'desc', cursor: QueryCursor, params: Record<string, unknown>): string;
/**
 * Rebuild the keyset cursor that starts AFTER one row of an executed page.
 * `QueryPage.sortValues` carries the raw (pre-hydration) key so a route that
 * post-filters admitted rows can hand the client a cursor anchored on the last
 * row it actually returned, using the same compiled sort key as the page.
 */
export declare function queryCursorForRow(page: QueryPage, index: number): QueryCursor | null;
export declare function selectAuthorizedPage(db: QueryDb, entity: QueryEntity, principal: unknown, input: {
    identity: string;
    extraWhere?: string | null;
    extraParams?: Record<string, unknown>;
    sort?: QuerySort;
    customSort?: CustomSortSpec | null;
    pageSize: number;
    maxPageSize?: number;
    cursor?: QueryCursor | null;
    offset?: number;
    maxOffset?: number;
    includeCount?: boolean;
    includeTotal?: boolean;
    hydrate?: boolean;
}): Omit<QueryPage, 'revision'>;
/**
 * Execute `run` inside a single SQLite read snapshot when not already inside a
 * transaction. An outermost SQLite SAVEPOINT opens a deferred read transaction
 * (identical snapshot semantics to BEGIN DEFERRED, taking no write lock), and
 * nests cleanly if a caller already owns an open transaction without exposing
 * `isTransaction`.
 */
export declare function withReadSnapshot<T>(db: QuerySnapshotDb, run: () => T): T;
export declare function withRevisionFence(db: QuerySnapshotDb, run: () => Omit<QueryPage, 'revision'>): QueryPage;
export declare function executeQueryPage(db: QuerySnapshotDb, entity: QueryEntity, principal: unknown, compiled: CompiledQuery, options?: ExecuteQueryPageOptions): QueryPage;
export declare function acceptQueryPage(heldRevision: number, incomingRevision: number): QueryPageDecision;
export declare function overlayOptimisticQueryPage(page: QueryPage, pending: readonly PendingQueryWrite[], compiled: CompiledQuery): OptimisticQueryPage;
export declare function createQueryInvalidationHub(options?: {
    maxRegistrations?: number;
    ttlMs?: number;
    now?: () => number;
}): {
    register: (input: {
        id: string;
        dependency: QueryDependency;
        principal: unknown;
        entity: QueryEntity;
        db: QueryDb;
        revision: number;
    }) => void;
    registerMany: (inputs: ReadonlyArray<{
        id: string;
        dependency: QueryDependency;
        principal: unknown;
        entity: QueryEntity;
        db: QueryDb;
        revision: number;
    }>) => void;
    unregister: (id: string, principal: unknown) => void;
    notice: (events: readonly unknown[], revision: number) => void;
    changedSince: (input: {
        id: string;
        principal: unknown;
        sinceRevision: number;
        revision: number;
    }) => QueryInvalidationSignal;
    readonly size: number;
};
export type QueryInvalidationHub = ReturnType<typeof createQueryInvalidationHub>;
export interface QueryInvalidationConsumerOptions {
    readonly onError?: (error: unknown, events: readonly unknown[]) => void;
}
export declare function createQueryInvalidationConsumer(hub: QueryInvalidationHub, db: QueryDb, options?: QueryInvalidationConsumerOptions | ((error: unknown, events: readonly unknown[]) => void)): (events: readonly unknown[]) => Promise<void>;
export {};
