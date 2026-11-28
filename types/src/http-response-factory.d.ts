import type { ServerResponse } from 'node:http';
export interface ResponseFacadeOptions {
    onEnd?: () => void;
}
export interface ResponseFacade {
    status(code: number): ResponseFacade;
    json(value: unknown): ResponseFacade;
    send(value?: unknown): ResponseFacade;
    sendStatus(code: number): ResponseFacade;
    readonly headersSent: boolean;
    writeHead(...args: Parameters<ServerResponse['writeHead']>): unknown;
    end(...args: Parameters<ServerResponse['end']>): ResponseFacade;
    setHeader(...args: Parameters<ServerResponse['setHeader']>): unknown;
    raw: ServerResponse;
    readonly _pendingStatus: number;
}
/**
 * Creates an Express-style response facade wrapping a Node.js ServerResponse.
 * All response-ending methods are chainable (return `res`).
 *
 * `onEnd` is called after every response-ending method (json, send, sendStatus,
 * end). serve.mjs uses this to flip its `handled` flag in the `app.use`
 * intercept.
 */
export declare function createResponseFacade(nodeRes: ServerResponse, { onEnd }?: ResponseFacadeOptions): ResponseFacade;
