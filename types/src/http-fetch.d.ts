import type { Principal } from './principal.js';
export interface FetchNodeRequest {
    method: string;
    url: string;
    headers: Record<string, string | string[] | undefined>;
    rawHeaders: string[];
    socket: {
        remoteAddress?: string;
    };
    aborted: boolean;
    destroyed: boolean;
    readableEnded: boolean;
    raw: FetchNodeRequest;
    on(event: string, listener: (...args: any[]) => void): FetchNodeRequest;
    off(event: string, listener: (...args: any[]) => void): FetchNodeRequest;
    once(event: string, listener: (...args: any[]) => void): FetchNodeRequest;
    emit(event: string, ...args: any[]): boolean;
    pause(): FetchNodeRequest;
    resume(): FetchNodeRequest;
    destroy(error?: Error): FetchNodeRequest;
}
export interface FetchHandlerOptions {
    /** Derives the request principal. Receives the bridged Node-shaped request. */
    principalOf?: (request: FetchNodeRequest) => Principal;
    db?: any;
    env?: string;
    rateLimiter?: any;
    csp?: string;
    hsts?: boolean;
    cors?: any;
    requestLog?: boolean;
    authorization?: any;
    trustedProxies?: any;
    /** Fallback client IP for rate limiting when `server.requestIP` is unavailable. */
    remoteAddress?: string;
    /** Bun/Node host server; `requestIP(req)` supplies the client IP when present. */
    server?: {
        requestIP?(request: Request): {
            address?: string;
        } | null | undefined;
    } | null;
}
export type FetchHandler = (request: Request, server?: any) => Promise<Response>;
/**
 * The principal source `listen()` wires by default when the app has a db:
 * hydrate the session cookie, then fall back to a Bearer API key. Both live in
 * the one authorization engine — `createFetchHandler`, `listen()`, and the Bun
 * WebSocket adapter all share this resolver, so adding a transport never adds
 * a second auth path. No db → no resolver → `makeRequestHandler`'s fail-closed
 * `anonymous` default stands.
 */
export declare function defaultPrincipalOfForApp(app: any): ((request: any) => Principal) | undefined;
/**
 * Adapt a Workbench application to a `(request: Request[, server]) => Promise<Response>`
 * handler suitable for `Bun.serve({ fetch })`, `Deno.serve`, Cloudflare Workers,
 * or `node:http` users who already hold a Web Request. Every request runs
 * through the same `makeRequestHandler` spine used by `app.listen()`.
 */
export declare function createFetchHandler(app: any, opts?: FetchHandlerOptions): FetchHandler;
