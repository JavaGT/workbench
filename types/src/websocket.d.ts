import { WebSocketServer, type WebSocket as WsWebSocket, type PerMessageDeflateOptions, type RawData } from 'ws';
export declare const DEFAULT_WS_MAX_PAYLOAD: number;
export declare const DEFAULT_WS_DEFLATE_THRESHOLD = 1024;
export declare const DEFAULT_WS_HEARTBEAT_INTERVAL_MS = 30000;
export type ServerWebSocket = WsWebSocket;
export type { PerMessageDeflateOptions, RawData };
export { WebSocketServer };
export interface CreateWebSocketServerOptions {
    maxPayload?: number;
    perMessageDeflate?: boolean | PerMessageDeflateOptions;
}
/**
 * Create a `noServer` `ws.WebSocketServer` configured with `permessage-deflate`
 * compression (enabled by default with a 1 KiB threshold) and a configurable
 * `maxPayload` cap (default 4 MiB).
 */
export declare function createWebSocketServer(options?: CreateWebSocketServerOptions): WebSocketServer;
