import { type DbHandle } from './driver.js';
interface EmailPayload {
    to: unknown;
    subject: unknown;
    body: unknown;
}
type Transport = (payload: EmailPayload) => unknown;
interface EventRecord {
    type?: string;
    data?: Record<string, unknown>;
    scope?: string;
    seq?: number;
}
interface AppLike {
    jobs?: {
        enqueue(opts: {
            id: string;
            kind: string;
            payload: Record<string, unknown>;
        }): unknown;
    };
    _emailConsumer?: unknown;
    _reconcileEmailDelivery?: unknown;
}
interface EmailSeam {
    install(app: AppLike): void;
    consumer(events: EventRecord[], opts?: {
        db?: DbHandle;
    }): Promise<void>;
    reconcileEmailDelivery(db: DbHandle): Promise<{
        delivered: number;
    }>;
    send(app: AppLike, payload: EmailPayload): void;
    transport: Transport;
}
export declare const noopTransport: Transport;
export declare function emailSeam({ transport }?: {
    transport?: Transport;
}): EmailSeam;
export {};
