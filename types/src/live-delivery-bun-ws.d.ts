import type { LiveDeliveryCore } from './live-delivery-core.js';
import { type Principal } from './principal.js';
import { type TrustedProxies } from './middleware.js';
import type { FetchHandlerOptions } from './http-fetch.js';
import type { LiveDatabase, LiveEntityRecord, MayVerb } from './live-fanout.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { FrameworkLog } from './log.js';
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
    /** Real Bun sockets expose a method, not a property. */
    getBufferedAmount?(): number;
    /** Fake/legacy sockets may expose a plain property instead. */
    bufferedAmount?: number;
    data?: unknown;
    remoteAddress?: string;
}
export interface BunServerHandlersOptions {
    /** WebSocket path; HTTP requests on this path still run the normal fetch spine. */
    path?: string;
    /** An existing core (app-integrated delivery) is reused, never duplicated. */
    core?: LiveDeliveryCore | null;
    principalOf?: (request: any) => Principal | Promise<Principal>;
    resolveEntity?: ((name: string) => LiveEntityRecord | undefined | null) | null;
    mayVerb?: MayVerb | null;
    authorization?: AuthorizationAdapter | null;
    db?: LiveDatabase | null;
    log?: FrameworkLog | null;
    ready?: () => Promise<unknown>;
    trustedProxies?: TrustedProxies;
    /** Bun manages socket liveness; enable only with a peer that answers pongs. */
    heartbeatIntervalMs?: number | false;
    maxPayload?: number;
    /** Options forwarded to the Web Fetch HTTP adapter. */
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
    /** The one committed authority these handlers present. */
    readonly core: LiveDeliveryCore;
}
/**
 * Build `Bun.serve({ ...handlers })` handlers for a Workbench app.
 *
 * Call this BEFORE `app.start()` so the app's Kernel registers this delivery's
 * committed consumer. HTTP requests go through `createFetchHandler`; WebSocket
 * upgrades on `path` run the listen() principal/origin admission and attach a
 * LiveConnection over the app's one LiveDeliveryCore.
 */
export declare function createBunServerHandlers(app: any, { path, core: injectedCore, principalOf: injectedPrincipalOf, resolveEntity: injectedResolveEntity, mayVerb: injectedMayVerb, authorization: injectedAuthorization, db: injectedDb, log: injectedLog, ready, trustedProxies, heartbeatIntervalMs, maxPayload, fetchOptions, }?: BunServerHandlersOptions): BunServerHandlers;
/** Alias for hosts that only need the WebSocket side of the Bun.serve handlers. */
export declare const createBunWebSocketAdapter: typeof createBunServerHandlers;
