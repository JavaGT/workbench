import type { IncomingMessage, ServerResponse } from 'node:http';
import { type CrudAppLike } from './http-crud-dispatch.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { Principal } from './principal.js';
import type { AutoLoad, RouteHandler } from './router.js';
export interface RunChainOptions {
    principal: Principal;
    params: Record<string, string>;
    body: unknown;
    query: URLSearchParams;
    autoLoad?: AutoLoad;
    app?: CrudAppLike | null;
    authorization?: AuthorizationAdapter | null;
}
export interface RunChainEnv {
    env: string;
}
export declare function runChain(handlers: readonly RouteHandler[], nodeReq: IncomingMessage, nodeRes: ServerResponse, { principal, params, body, query, autoLoad, app, authorization }: RunChainOptions, { env }: RunChainEnv): Promise<void>;
