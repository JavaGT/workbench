import { Readable } from 'node:stream';
import type { ServerResponse } from 'node:http';
import type { AdmissionOperation, AuthorizationAdapter, AuthorizationDb, ResourceEntityLike } from './authorization-adapter.js';
import { type Principal } from './principal.js';
export interface ReadBlobArgs {
    /** The requesting principal — a user principal (S5/A1) or a machine principal (S5/A5). The read is attributed to it. */
    readonly principal: Principal;
    /**
     * The OWNING resource row (the entity whose blob field holds the bytes), in
     * stored cell form. Null/absent when the owning row is gone — admission
     * denies ('no-row-scope'), never a distinguishable "blob missing".
     */
    readonly resource: unknown;
    /** The declared blob field; names the resource registered on the adapter. */
    readonly field: string;
    /** The operation category; defaults to the `blob-read` category. */
    readonly operation?: AdmissionOperation;
    /** Optional half-open byte range `[start, end)`; passed through to `read`. */
    readonly range?: [start?: number, end?: number];
    /** The S5 authorization adapter — the ONE admission engine. */
    readonly authorize: AuthorizationAdapter;
    /** Optional entity metadata for compiled SQL `scopeFilter` evaluation. */
    readonly entity?: ResourceEntityLike;
    /** Optional database handle for compiled SQL `scopeFilter` evaluation. */
    readonly db?: AuthorizationDb;
    /**
     * The claim-gated byte reader the app wires to the byte store / pending-blob
     * claim machinery. It runs only AFTER admission; its own failures (missing
     * bytes, a failed digest attestation) surface as the same generic denial.
     */
    readonly read: (range?: [start?: number, end?: number]) => Buffer;
}
export declare class BlobReadDeniedError extends Error {
    readonly status = 403;
    readonly failure: import("./outcome.js").WorkbenchFailure;
    constructor(reasonCode: string);
}
export declare function readBlob({ principal, resource, field, operation, range, authorize, entity, db, read }: ReadBlobArgs): Promise<Buffer>;
export interface ReadBlobStreamArgs extends Omit<ReadBlobArgs, 'read'> {
    /**
     * The claim-gated byte STREAM reader the app wires to the byte store /
     * pending-blob claim machinery — the streaming counterpart of
     * {@link ReadBlobArgs.read}. It runs only AFTER admission; a synchronous
     * failure constructing the stream (missing bytes → the typed missing-slot
     * error) surfaces as the same generic denial.
     */
    readonly read: (range?: [start?: number, end?: number]) => Readable;
}
export declare function readBlobStream({ principal, resource, field, operation, range, authorize, entity, db, read }: ReadBlobStreamArgs): Promise<Readable>;
export interface ParsedByteRange {
    readonly kind: 'range';
    /** Inclusive start byte offset (0 <= start <= end < totalSize). */
    readonly start: number;
    /** Inclusive end byte offset (0 <= start <= end < totalSize). */
    readonly end: number;
    /** Byte count of the slice (end - start + 1). */
    readonly length: number;
    /** Formatted RFC 9110 Content-Range header value (`bytes start-end/total`). */
    readonly contentRange: string;
}
export type ParsedByteRangeResult = Readonly<{
    kind: 'none';
}> | Readonly<ParsedByteRange> | Readonly<{
    kind: 'unsatisfiable';
    contentRange: string;
}>;
/**
 * Parse an HTTP `Range` header per RFC 9110 §14.1.2 for single byte ranges:
 * `bytes=start-end`, `bytes=start-`, and `bytes=-suffix`.
 *
 * Invalid syntax, non-`bytes` units, multi-range lists, zero-byte suffix
 * (`bytes=-0`), inverted bounds, and out-of-bounds starts return
 * `{ kind: 'unsatisfiable', contentRange: 'bytes *\/<totalSize>' }` so callers
 * respond with `416 Range Not Satisfiable`.
 */
export declare function parseByteRange(rangeHeader: string | string[] | null | undefined, totalSize: number): ParsedByteRangeResult;
export interface BlobMediaMetadata {
    readonly size: number;
    readonly mime?: string | null;
    readonly sha256?: string | null;
    readonly etag?: string | null;
}
export interface ServeAuthorizedBlobArgs {
    readonly req: {
        readonly method?: string;
        readonly headers: Record<string, string | string[] | undefined>;
    };
    readonly res: ServerResponse;
    readonly principal: Principal;
    readonly resource: unknown;
    readonly field: string;
    readonly operation?: AdmissionOperation;
    readonly authorize: AuthorizationAdapter;
    readonly entity?: ResourceEntityLike;
    readonly db?: AuthorizationDb;
    /**
     * Resolve blob metadata (size, mime, sha256/etag) ONLY after admission has
     * succeeded. Returning null/undefined or throwing collapses to opaque 403.
     */
    readonly stat: () => BlobMediaMetadata | null | undefined;
    /**
     * Construct a readable byte stream for half-open `[start, end)` (or full blob
     * when omitted). Called ONLY for `GET` (never `HEAD`, and never before
     * authorization succeeds).
     */
    readonly readStream: (range?: [start?: number, end?: number], options?: {
        signal?: AbortSignal;
    }) => Readable;
}
/**
 * Authorized HTTP media playback handler (`GET` / `HEAD`) with RFC 9110 byte
 * range support (`200`, `206 Partial Content`, `416 Range Not Satisfiable`) and
 * backpressure-safe streaming via `pumpWebStreamToResponse`.
 *
 * Security invariant: authorization ALWAYS runs before `stat()` or `Range`
 * parsing, and every denial, missing row, missing metadata, or missing byte
 * slot collapses to an identical opaque `403` (never leaking existence or size).
 */
export declare function serveAuthorizedBlob({ req, res, principal, resource, field, operation, authorize, entity, db, stat, readStream, }: ServeAuthorizedBlobArgs): Promise<void>;
/** Alias for {@link serveAuthorizedBlob} for HTTP handler ergonomics. */
export declare const handleAuthorizedBlobRequest: typeof serveAuthorizedBlob;
