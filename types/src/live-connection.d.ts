import { type ServerWebSocket } from './websocket.js';
import type { Principal } from './principal.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { FrameworkLog } from './log.js';
import type { LiveConn, LiveDatabase, LiveEntityRecord, LiveFanoutHandle, MayVerb } from './live-fanout.js';
import type { LiveDeliveryCore } from './live-delivery-core.js';
interface CaretLiveHandle {
    update(conn: LiveConn, message: unknown): Promise<unknown>;
    clear(conn: LiveConn, message: unknown): Promise<unknown>;
    removeConnection(conn: LiveConn, scope?: string): Promise<unknown>;
}
export interface LiveConnectionOptions {
    fanout: LiveFanoutHandle;
    core?: LiveDeliveryCore | null;
    resolveEntity: ((name: string) => LiveEntityRecord | undefined | null) | null;
    mayVerb: MayVerb | null;
    authorization?: AuthorizationAdapter | null;
    db: LiveDatabase | null;
    currentSeq: (scope: string) => number;
    onClose: () => void;
    log?: FrameworkLog | null;
    carets?: CaretLiveHandle | null;
    maxPayload?: number;
    maxBufferedBytes?: number;
}
export declare class LiveConnection {
    #private;
    constructor(ws: ServerWebSocket, id: string, { fanout, core, resolveEntity, mayVerb, authorization, db, currentSeq, onClose, log, carets, maxPayload, maxBufferedBytes, }: LiveConnectionOptions);
    get id(): string;
    get closed(): boolean;
    get principal(): Principal | null;
    get isAlive(): boolean;
    markAlive(): void;
    ping(): void;
    close(): Promise<void>;
    terminate(): Promise<void>;
    setPrincipal(p: Principal): void;
    send(data: unknown): void;
    error(workbenchFailure: unknown, requestId?: number | string): void;
}
export {};
