import { type FieldDescriptor } from './field-strategy.js';
import { type HttpResponseLike } from './http-response.js';
import { type AuthorizationAdapter } from './authorization-adapter.js';
import { type WorkbenchFailure } from './outcome.js';
import { type SendJson } from './http-failure.js';
import type { Principal } from './principal.js';
export interface StatementLike {
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): {
        changes: number | bigint;
    };
}
export interface DbLike {
    prepare(sql: string): StatementLike;
}
export interface CrudEntity {
    name: string;
    fields: Readonly<Record<string, FieldDescriptor>>;
    scopeFilter(principal: Principal): {
        sql: string;
        params: Record<string, unknown>;
    };
    deserializeRow(row: unknown): Record<string, unknown>;
    [key: string]: unknown;
}
export interface KernelResult {
    ok?: boolean;
    failure?: WorkbenchFailure;
    events?: readonly {
        data: Record<string, unknown>;
    }[];
    resultData?: unknown;
}
export interface KernelLike {
    dispatch(action: unknown): Promise<KernelResult>;
}
export interface CrudAppLike {
    db?: DbLike;
    kernel?: KernelLike;
    writeQueue?: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    };
    [key: string]: unknown;
}
export interface RowAuthorization {
    row?: Record<string, unknown>;
    status?: 403 | 404;
    historical?: boolean;
}
export declare function readScopedRow(app: CrudAppLike, entity: CrudEntity, id: string, principal: Principal): Record<string, unknown> | undefined;
export declare function authorizeRow(app: CrudAppLike, entity: CrudEntity, verb: string, id: string, principal: Principal, preRow?: Record<string, unknown> | null, { allowDeletedAnchor, authorization }?: {
    allowDeletedAnchor?: boolean;
    authorization?: AuthorizationAdapter;
}): Promise<RowAuthorization>;
export interface DispatchCrudOptions {
    entity: CrudEntity;
    verb: string;
    fieldName?: string;
    db: DbLike | null | undefined;
    principal: Principal;
    params: Record<string, string>;
    body: unknown;
    actionId?: unknown;
    app: CrudAppLike | null | undefined;
    res: HttpResponseLike;
    sendJson: SendJson;
    committedEventHeaders: (result: unknown, actionId: string, scope: string | null) => Record<string, string>;
    authorization?: AuthorizationAdapter;
}
export declare function dispatchCrud({ entity, verb, fieldName, db, principal, params, body, actionId: requestedActionId, app, res, sendJson, committedEventHeaders, authorization }: DispatchCrudOptions): Promise<void>;
