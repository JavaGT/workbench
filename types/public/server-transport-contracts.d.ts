import type { Principal, WorkbenchDatabase } from './core-contracts.js';
import type { LiveDeliveryEntity } from './server-contracts.js';
interface WorkbenchApp {
    db?: WorkbenchDatabase;
}
interface FetchHandlerServer {
    requestIP?(request: Request): {
        address?: string;
    } | null | undefined;
}
interface AuthorizationAdapter {
    admit(input: never): Promise<{
        readonly admitted: boolean;
    }>;
    registerResource?(input: never): void;
}
export interface FetchAdapterRequest {
    readonly method: string;
    readonly url: string;
    readonly headers: Record<string, string | string[] | undefined>;
    readonly rawHeaders: readonly string[];
    readonly socket: {
        readonly remoteAddress?: string;
    };
    readonly aborted: boolean;
    readonly destroyed: boolean;
    readonly readableEnded: boolean;
    readonly raw: FetchAdapterRequest;
    on(event: string, listener: (...args: unknown[]) => void): FetchAdapterRequest;
    off(event: string, listener: (...args: unknown[]) => void): FetchAdapterRequest;
    once(event: string, listener: (...args: unknown[]) => void): FetchAdapterRequest;
    emit(event: string, ...args: unknown[]): boolean;
    pause(): FetchAdapterRequest;
    resume(): FetchAdapterRequest;
    destroy(error?: Error): FetchAdapterRequest;
}
export interface FetchHandlerOptions {
    principalOf?: (request: FetchAdapterRequest) => Principal;
    db?: WorkbenchDatabase;
    env?: string;
    rateLimiter?: import('../src/rate-limit.js').KeyedRateLimiter;
    csp?: string;
    hsts?: boolean;
    cors?: {
        origins: readonly string[];
    };
    requestLog?: boolean;
    authorization?: AuthorizationAdapter;
    trustedProxies?: boolean | readonly string[] | ((ip: string) => boolean);
    remoteAddress?: string;
    server?: FetchHandlerServer | null;
}
export type FetchHandler = (request: Request, server?: FetchHandlerServer | null) => Promise<Response>;
export interface BunServerLike {
    upgrade(request: unknown, options?: {
        data?: unknown;
    }): boolean;
    requestIP?(request: unknown): {
        address?: string;
    } | null | undefined;
}
export interface BunWebSocketLike {
    send(data: string): number;
    close(code?: number, reason?: string): void;
    terminate(): void;
    ping?(): void;
    pong?(): void;
    readyState?: number;
    getBufferedAmount?(): number;
    bufferedAmount?: number;
    data?: unknown;
    remoteAddress?: string;
}
export interface BunServerHandlersOptions {
    path?: string;
    core?: unknown;
    principalOf?: (request: FetchAdapterRequest) => Principal | Promise<Principal>;
    resolveEntity?: ((name: string) => LiveDeliveryEntity | undefined | null) | null;
    mayVerb?: ((entity: LiveDeliveryEntity, verb: string, row: Record<string, unknown>, principal: Principal) => boolean | Promise<boolean>) | null;
    authorization?: AuthorizationAdapter | null;
    log?: unknown;
    ready?: () => Promise<unknown>;
    trustedProxies?: boolean | readonly string[] | ((ip: string) => boolean);
    heartbeatIntervalMs?: number | false;
    maxPayload?: number;
    fetchOptions?: FetchHandlerOptions;
}
export interface BunServerHandlers {
    fetch(request: Request, server?: BunServerLike): Promise<Response | undefined>;
    websocket: {
        open(ws: BunWebSocketLike): void;
        message(ws: BunWebSocketLike, message: unknown): void;
        close(ws: BunWebSocketLike, code?: number, reason?: string): void;
        drain(ws: BunWebSocketLike): void;
    };
    close(): Promise<void>;
    readonly core: unknown;
}
export declare function createFetchHandler(app: WorkbenchApp, options?: FetchHandlerOptions): FetchHandler;
export declare function createBunServerHandlers(app: WorkbenchApp, options?: BunServerHandlersOptions): BunServerHandlers;
export declare const createBunWebSocketAdapter: typeof createBunServerHandlers;
export {};
