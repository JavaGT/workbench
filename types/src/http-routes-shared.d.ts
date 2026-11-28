import { type HttpResponseLike } from './http-response.js';
import type { CrudAppLike, CrudEntity } from './http-crud-dispatch.js';
import type { BlobStore } from './blob-store.js';
import { type AuthorizationAdapter } from './authorization-adapter.js';
import type { Principal } from './principal.js';
import { type Gate } from './route-gate.js';
export interface FrameworkRequest {
    url?: string;
    method?: string;
    headers: Record<string, string | undefined>;
    on(event: string, listener: (...args: never[]) => void): unknown;
    off(event: string, listener: (...args: never[]) => void): unknown;
    pause(): unknown;
    resume(): unknown;
    aborted?: boolean;
    destroyed?: boolean;
    raw?: FrameworkRequest;
    principal?: Principal;
}
export interface FrameworkJobs {
    registerWorker(secret: unknown): unknown;
    authenticate(bearer: string | null): string | null;
    claim(workerId: string, options?: {
        kind?: string;
        scope?: string;
    }): unknown;
    heartbeat(jobId: string, workerId: string): boolean | Promise<boolean>;
    updateProgress(options: {
        jobId: string;
        workerId: string;
        progress: unknown;
        stage: unknown;
    }): unknown;
    submitResult(jobId: string, workerId: string, body: unknown): unknown;
    cancelJob(options: {
        jobId: string;
        workerId: string;
    }): unknown;
    [key: string]: unknown;
}
export interface ScopeAnchor {
    entity: string;
    id: string;
    row?: Record<string, unknown>;
}
export interface ScopeAccess {
    status?: 403 | 404;
    direct: boolean;
    anchor?: ScopeAnchor;
}
export interface FrameworkApp extends CrudAppLike {
    entities?: ReadonlyMap<string, CrudEntity>;
    resolveScope?: (scope: string) => unknown | Promise<unknown>;
    scopeSnapshot?: (scope: string, principal: Principal, anchor: ScopeAnchor) => unknown | Promise<unknown>;
    jobs?: FrameworkJobs;
    blobs?: Partial<BlobStore> & {
        upload?: (options: {
            bytes: Buffer;
            mime: string;
        }) => unknown;
        maxBytes?: number;
    };
    blobMaxBytes?: number;
    writeCoordinator?: {
        run<T>(fn: () => T | Promise<T>): Promise<T>;
    };
    [key: string]: unknown;
}
export declare function reject(res: HttpResponseLike, status: number, message: string, details?: unknown): void;
export declare function routeAuthorization(app: FrameworkApp): AuthorizationAdapter | null;
export declare function firstHeaderString(value: string | string[] | undefined): string;
export declare function toUint8ArrayChunk(chunk: unknown): Uint8Array;
export declare function requestBodyAsyncIterable(req: FrameworkRequest): {
    stream: AsyncIterable<Uint8Array>;
    drain: () => void;
};
export declare const DEFAULT_QUERY_AUTHORIZATION: AuthorizationAdapter;
export declare function queryAuthorization(app: FrameworkApp): AuthorizationAdapter;
export declare function admitQueryGate(authorization: AuthorizationAdapter, gate: Gate, principal: Principal): Promise<boolean>;
export declare function admitQueryRows(authorization: AuthorizationAdapter, entity: CrudEntity, rows: readonly Record<string, unknown>[], principal: Principal): Promise<Record<string, unknown>[]>;
export declare function entityReadGate(entity: CrudEntity): Gate;
export declare function readJsonObjectBody(req: FrameworkRequest, res: HttpResponseLike): Promise<Record<string, unknown> | null>;
