import { type Principal } from './principal.js';
import { type AuthorizationAdapter } from './authorization-adapter.js';
import { type TrustedProxies } from './middleware.js';
export declare function makeRequestHandler(source: any, { principalOf, db, env, rateLimiter, csp, hsts, cors, requestLog, authorization, trustedProxies }?: {
    principalOf?: (req: any) => Principal;
    db?: any;
    env?: string;
    rateLimiter?: any;
    csp?: string;
    hsts?: boolean;
    cors?: any;
    requestLog?: boolean;
    authorization?: AuthorizationAdapter;
    trustedProxies?: TrustedProxies;
}): (req: any, res: any) => unknown;
export declare function listen(app: any, port: any, optionsOrCallback?: any): any;
export { createFetchHandler } from './http-fetch.js';
export { createBunServerHandlers, createBunWebSocketAdapter } from './live-delivery-bun-ws.js';
