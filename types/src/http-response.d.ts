import type { ServerResponse } from 'node:http';
export declare const DEFAULT_COMPRESSION_THRESHOLD = 1024;
export type ContentEncoding = 'br' | 'gzip';
export interface HttpResponseLike {
    headersSent?: boolean;
    writableEnded?: boolean;
    destroyed?: boolean;
    req?: {
        method?: string;
        url?: string;
        headers?: Record<string, string | string[] | undefined>;
    } | null;
    getHeader?(name: string): unknown;
    writeHead(status: number, ...rest: unknown[]): unknown;
    end(...args: unknown[]): unknown;
}
export declare function responseHasStarted(res: HttpResponseLike): boolean;
export declare function warnLateResponse(res: HttpResponseLike, operation: string, cause?: Error | unknown): void;
export declare function canWriteResponse(res: HttpResponseLike, operation: string, cause?: Error | unknown): boolean;
/**
 * Negotiate `br` or `gzip` from a client's `Accept-Encoding` header per RFC 9110.
 * Respects q-values (`q=0` disables an encoding) and prefers `br` over `gzip`
 * on equal quality.
 */
export declare function negotiateEncoding(acceptEncoding: string | string[] | undefined): ContentEncoding | null;
/**
 * Merge a Vary token into an existing Vary header value without duplicates.
 */
export declare function mergeVaryHeader(existing: unknown, token: string): string;
export interface CompressPayloadOptions {
    threshold?: number;
}
export interface CompressedPayload {
    body: Buffer;
    encoding: ContentEncoding | null;
}
export declare function compressPayloadSync(data: Buffer | string, acceptEncoding: string | string[] | undefined, options?: CompressPayloadOptions): CompressedPayload;
export declare function compressPayloadAsync(data: Buffer | string, acceptEncoding: string | string[] | undefined, options?: CompressPayloadOptions): Promise<CompressedPayload>;
export interface SendJsonHeaders {
    [key: string]: unknown;
}
export interface SendJsonOptions {
    operation?: string;
    cause?: Error | unknown;
    compress?: boolean;
    compressionThreshold?: number;
}
export declare function sendJson(res: HttpResponseLike, status: number, body: unknown, headers?: SendJsonHeaders, options?: SendJsonOptions): boolean;
export interface StreamSourceLike {
    body?: {
        getReader(): {
            read(): Promise<{
                done: boolean;
                value?: Uint8Array;
            }>;
            cancel(reason?: unknown): Promise<void>;
        };
    } | null;
    headers?: {
        entries(): Iterable<[string, string]>;
    };
    status?: number;
}
export interface PumpWebStreamOptions {
    buffering?: boolean;
    defaultStatus?: number;
    defaultContentType?: string;
    onEnd?: () => void;
}
/**
 * Shared backpressure-aware stream pump used by `res.stream()` in both
 * `serve.ts` (`app.use` prefix handlers) and `http-handler-chain.ts`
 * (`router()` handlers).
 *
 * - Respects `nodeRes.write(chunk)` backpressure by awaiting `'drain'` with
 *   `'close'` / `'error'` abort safety.
 * - Cancels the upstream reader on client disconnect or error.
 * - Sets `x-accel-buffering: no` when `buffering === false` (the default).
 */
export declare function pumpWebStreamToResponse(nodeRes: ServerResponse, webResponse: unknown, options?: PumpWebStreamOptions): Promise<void>;
interface CommittedEvent {
    scope?: string;
    seq?: number;
}
export declare function committedEventHeaders(result: {
    events?: readonly CommittedEvent[];
} | null | undefined, actionId: string, scope?: string | null): Record<string, string>;
export declare function projectedCursorHeaders(cursors: readonly {
    field: string;
    lastSeq: number;
}[] | null | undefined): Record<string, string>;
export {};
