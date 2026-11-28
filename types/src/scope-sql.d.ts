import type { FieldDescriptor as StrategyFieldDescriptor } from './field-strategy.js';
export declare const PRINCIPAL_ID_PARAM = "principalId";
export declare const PRINCIPAL_ATTR_PARAM = "principalAttrToken";
export declare const MEMBER_COLUMN = "member_id";
export declare const membershipTable: (entityName: string, fieldName: string) => string;
export declare const membershipOwnerCol: (entityName: string) => string;
export declare const PRINCIPAL_ID_TOKEN: unique symbol;
export declare const PRINCIPAL_ATTR_TOKEN: unique symbol;
export { isSnapshotFieldHandle } from './snapshot.js';
export declare class NonCompilableError extends Error {
    where: string | null;
    constructor(message: string, { where }?: {
        where?: string;
    });
}
export interface AstNode {
    readonly node: string;
    readonly and: (other: AstNode) => AstNode;
    readonly not: () => AstNode;
    readonly [key: string]: unknown;
}
export declare function isNode(x: unknown): x is AstNode;
export declare function makeNode(props: Record<string, unknown>): AstNode;
type InheritPredicate = (ctx: {
    is: unknown;
    fields: unknown;
}) => unknown;
type InheritCan = (ctx: {
    is: unknown;
    entity: unknown;
}, defaults?: unknown) => unknown;
export interface InheritDirective {
    readonly inherit: unknown;
    readonly via?: unknown;
    /** Harvested child scope predicate (set by `.where(...)`). */
    readonly childWhere?: InheritPredicate;
    /** Child capability body (set by `.can(...)`). */
    readonly childCan?: InheritCan;
}
export interface InheritHandle extends InheritDirective {
    where(predicate: InheritPredicate): InheritHandle;
    can(fn: InheritCan): InheritHandle;
}
export declare function inherit(parent: unknown, { via }?: {
    via?: unknown;
}): InheritHandle;
export declare const everyone: () => AstNode;
export declare const never: () => AstNode;
export declare const anyOf: (...nodes: AstNode[]) => AstNode;
export interface FieldHandle {
    fieldName: string;
    entityName?: string | undefined;
    readonly __value?: unknown;
    readonly __mode?: 'required' | 'optional';
    is: (value: unknown) => AstNode;
    in: (values: Iterable<unknown>) => AstNode;
    isNull: () => AstNode;
    gte: (value: unknown) => AstNode;
    lte: (value: unknown) => AstNode;
    has?: (value: unknown) => AstNode;
    matches?: (query: unknown) => AstNode;
    nearest?: (query: unknown, k: number) => AstNode;
    [key: string]: unknown;
}
type FieldDescriptor = StrategyFieldDescriptor;
export declare function fieldHandle(name: string, descriptor: FieldDescriptor | undefined, entityName?: string, resolveEntity?: (target: unknown) => unknown): FieldHandle;
export declare function harvest(predicate: (ctx: {
    is: unknown;
    fields: unknown;
}) => unknown, { fields, where, registry, entityName }: {
    fields: Record<string, unknown>;
    where: string;
    registry: Record<string, unknown>;
    entityName?: string;
}): AstNode;
export interface LowerContext {
    alias?: string;
    state?: {
        n: number;
    };
    params?: Record<string, unknown>;
    where?: string;
}
export interface NearestScope {
    entity: string;
    field: string;
    query: unknown;
    k: number;
}
export declare function lowerToSql(ast: AstNode, ctx?: LowerContext): {
    sql: string;
    params: Record<string, unknown>;
    nearest: NearestScope | null;
};
export interface ReadScopeTemplate {
    sql: string;
    params: Record<string, unknown>;
    nearest: NearestScope | null;
    ast: AstNode;
}
export declare function compileReadScope(predicate: (ctx: {
    is: unknown;
    fields: unknown;
}) => unknown, { fields, where, registry, entityName }: {
    fields: Record<string, unknown>;
    where: string;
    registry: Record<string, unknown>;
    entityName?: string;
}): ReadScopeTemplate;
export declare function compileInheritScope(directive: InheritDirective, { where, fields, registry, entityName }: {
    where: string;
    fields?: Record<string, unknown>;
    registry?: Record<string, unknown>;
    entityName?: string;
}): ReadScopeTemplate;
export { cosineSimilarity, nearest } from './vector.js';
export declare function bindReadScope(readScope: ReadScopeTemplate | undefined, principal: unknown): {
    sql: string;
    params: Record<string, unknown>;
} | undefined;
export declare function rowMatchesScope(template: ReadScopeTemplate, row: Record<string, unknown>, principal: unknown): boolean;
