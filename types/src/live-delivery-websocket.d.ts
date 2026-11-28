import type { Server, IncomingMessage } from 'node:http';
import { type PerMessageDeflateOptions, type ServerWebSocket } from './websocket.js';
import { type TrustedProxies } from './middleware.js';
import type { LiveEntityRecord, LiveFanoutHandle, MayVerb } from './live-fanout.js';
import type { LiveDeliveryCore } from './live-delivery-core.js';
import { LiveConnection } from './live-connection.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import { type Principal } from './principal.js';
import type { FrameworkLog } from './log.js';
import type { LiveDatabase } from './live-fanout.js';
export interface LiveDeliveryWebSocketOptions {
    path?: string;
    core?: LiveDeliveryCore | null;
    principalOf?: (req: IncomingMessage) => Principal | Promise<Principal>;
    resolveEntity?: ((name: string) => LiveEntityRecord | undefined | null) | null;
    mayVerb?: MayVerb | null;
    authorization?: AuthorizationAdapter | null;
    db?: LiveDatabase | null;
    ready?: () => Promise<unknown>;
    log?: FrameworkLog | null;
    maxPayload?: number;
    perMessageDeflate?: boolean | PerMessageDeflateOptions;
    heartbeatIntervalMs?: number | false;
    trustedProxies?: TrustedProxies;
}
export interface LiveDeliveryWebSocket {
    count(): number;
    close(): Promise<void>;
}
export interface LiveTransportResourcesOptions {
    core?: LiveDeliveryCore | null;
    resolveEntity?: ((name: string) => LiveEntityRecord | undefined | null) | null;
    mayVerb?: MayVerb | null;
    authorization?: AuthorizationAdapter | null;
    db?: LiveDatabase | null;
    log?: FrameworkLog | null;
    maxPayload?: number;
}
export interface LiveTransportResources {
    fanout: LiveFanoutHandle;
    connections: Set<LiveConnection>;
    currentSeq(scope: string): number;
    createConnection(ws: ServerWebSocket, id: string, principal: Principal): LiveConnection;
    closeConnections(): Promise<void>;
}
export declare function createLiveTransportResources({ core, resolveEntity, mayVerb, authorization, db, log, maxPayload, }?: LiveTransportResourcesOptions): LiveTransportResources;
export declare function createLiveDeliveryWebSocket(httpServer: Server, { path, core, principalOf, resolveEntity, mayVerb, authorization, db, ready, log, maxPayload, perMessageDeflate, heartbeatIntervalMs, trustedProxies, }?: LiveDeliveryWebSocketOptions): LiveDeliveryWebSocket;
