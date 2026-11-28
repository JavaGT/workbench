import { Readable } from 'node:stream';
export interface FsBlobSlotOptions {
    pending?: boolean;
}
export type ByteStoreDurability = 'durable' | 'ephemeral';
export type ByteStoreConsistency = 'single-node-strong';
export interface ByteStoreCapabilities {
    readonly durability: ByteStoreDurability;
    readonly atomicPromotion: boolean;
    readonly rangeSupport: boolean;
    readonly deleteVerification: boolean;
    readonly consistency: ByteStoreConsistency;
}
export declare class BlobSlotNotFoundError extends Error {
    constructor(message?: string);
}
export declare class BlobTooLargeError extends Error {
    readonly limit: number;
    readonly received: number;
    constructor(limit: number, received?: number);
}
export interface ByteStore {
    /** Queryable, honest capability declaration. A backend must not overstate it. */
    readonly capabilities: ByteStoreCapabilities;
    /**
     * Write `bytes` to the pending slot for `id`. Atomic enough that a crash
     * mid-write leaves NO partial FINAL blob — a torn pending write is fine (the
     * reaper sweeps it); a torn final write is not. Callers normalize strings to
     * Buffers before calling.
     */
    writePending(id: string, bytes: Uint8Array): void;
    /**
     * Stream `bytes` into the pending slot WITHOUT materializing the whole
     * payload (#738 W2): chunks flow to storage under natural backpressure while
     * md5/sha256 are computed on the way past. Resolves with the attested
     * byteLength + digests of EXACTLY what landed — the values a conforming
     * caller records as its digest attestation. `maxBytes`, when given, aborts
     * MID-STREAM once exceeded (the typed `BlobTooLargeError`); every chunk must
     * be a Uint8Array (TypeError). A failed or aborted write removes the torn
     * pending slot (best-effort; residue is reaper-benign) — only a COMPLETED
     * write leaves a pending slot behind.
     */
    writePendingStream(id: string, bytes: AsyncIterable<Uint8Array>, options?: {
        maxBytes?: number;
    }): Promise<{
        byteLength: number;
        sha256: string;
        md5: string;
    }>;
    /**
     * Promote the pending slot to the final slot. The durability MUST is scoped
     * by `capabilities.durability`: on a `durable` backend, after this returns
     * the bytes MUST survive a process restart (an adopted blob's final bytes are
     * the product of a committed dispatch). An `ephemeral` backend (memoryBlobs)
     * conforms structurally — atomic promotion, idempotence, readable final
     * bytes — and documents that its bytes live only in the owning process;
     * losing them at a process boundary is the declared price of `ephemeral`.
     * Idempotent: a missing pending slot (already finalized, or never uploaded)
     * is a no-op — the reaper and the post-commit finalize consumer both rely on
     * that.
     */
    finalizePending(id: string): string;
    /**
     * Return the FINAL-slot bytes in `[start, end)` as a Buffer. There is NO
     * fallback to the pending slot (S6/A4): an unclaimed blob id must never
     * serve bytes. `end` clamps to the byte length; `Infinity` (or an
     * absent/null `end`) is the accepted EOF sentinel — an open-ended range
     * reads to EOF. `start` stays strictly validated: negative / non-finite /
     * inverted bounds throw, never handed to the underlying store to misbehave
     * with. A slot with no bytes throws `BlobSlotNotFoundError` (message is
     * backend-specific — consumers branch on the type, never the text).
     */
    readRange(id: string, range?: [start?: number, end?: number]): Buffer;
    /**
     * Return the PENDING-slot bytes in `[start, end)` as a Buffer. The ONLY path
     * to pending bytes — its only caller is the pending-blob claim machinery
     * after its durable state transition selected a claimed generation. A claim
     * is the admission; there is no generic pending read. Same strict bounds as
     * readRange, and the same missing-slot signal (`BlobSlotNotFoundError`).
     */
    readPending(id: string, range?: [start?: number, end?: number]): Buffer;
    /**
     * Stream the FINAL-slot range `[start, end)` as a Node Readable, for large
     * media. Cancellable: an AbortSignal abort destroys the stream instead of
     * delivering the rest. Same strict bounds as readRange. A conforming backend
     * may serve the range as one chunk (memory) or stream it from real storage
     * (fs); the guarantee is the same bytes + cancellation.
     */
    readRangeStream(id: string, range?: [start?: number, end?: number], options?: {
        signal?: AbortSignal;
    }): Readable;
    /**
     * Stream the PENDING-slot range `[start, end)` as a Node Readable — the
     * streaming counterpart of readPending for large-media downloads in the
     * claimed window (#738 W1). Its only caller is the pending-blob claim
     * machinery after its durable state transition selected a claimed generation;
     * there is no generic pending stream. Same strict bounds as readPending; a
     * missing pending slot throws the typed `BlobSlotNotFoundError` BEFORE any
     * stream exists (so a claim-gated caller can collapse it before piping).
     * Cancellable via an AbortSignal exactly like readRangeStream.
     */
    readPendingStream(id: string, range?: [start?: number, end?: number], options?: {
        signal?: AbortSignal;
    }): Readable;
    /**
     * Delete the pending (`pending: true`) or final (`pending: false`) slot.
     * Idempotent: a missing slot is a no-op (ENOENT-equivalent swallowed). Any
     * OTHER failure MUST throw — a delete-verification-capable backend never
     * reports success for an erasure that did not happen (#16).
     */
    remove(id: string, options: {
        pending: boolean;
    }): void;
    /**
     * True iff the pending / final slot has bytes. Used by the reaper to
     * reconcile (an adopted blob whose pending slot still exists needs
     * finalizing) and by tests.
     */
    exists(id: string, options: {
        pending: boolean;
    }): boolean;
    /**
     * OPTIONAL: return the stored byte length of a pending or final slot without
     * reading its bytes into memory, or `null` when the slot does not exist.
     */
    statSlot?(id: string, options?: FsBlobSlotOptions): {
        size: number;
    } | null;
    /**
     * OPTIONAL: default upload byte cap configured on this byte store.
     */
    readonly maxBytes?: number;
    /**
     * The free bytes available to this process on the backend's storage, or
     * `null` when the backend cannot declare it (S6/A5 low-disk guard). A
     * `durable` backend is expected to implement it — the upload guard refuses
     * new uploads when free space falls below the configured headroom, and
     * FAILS CLOSED when a durable backend cannot declare free space at all.
     * An `ephemeral` backend (memoryBlobs) has no disk to guard and returns
     * `null` (or omits the member).
     */
    freeBytes?(): number | null;
}
export interface ByteStoreTestDebugHandle {
    pathFor(id: string, options?: FsBlobSlotOptions): string;
}
/** True when a byte store still exposes the retired test/debug path handle. */
export declare function hasPathFor(store: ByteStore): store is ByteStore & ByteStoreTestDebugHandle;
declare function abortError(): Error;
export { abortError };
export interface FsBlobsOptions {
    /**
     * Root for FINAL slots: `<root>/<id>`. For the framework-managed default
     * (S6/A2) this is the owned directory's `blobs/` subdirectory; for a
     * back-compat explicit `blobs: { root }` it is the caller's own root.
     */
    root: string;
    /**
     * Root for PENDING slots (the S1/A2 managed `staging/` vocabulary). Only the
     * framework-managed default sets it; an explicit root omits it and keeps the
     * legacy single-root `<root>/<id>.pending` layout so existing deployments
     * keep their on-disk files.
     */
    stagingRoot?: string;
    /**
     * Optional default maximum upload size in bytes for streaming uploads.
     */
    maxBytes?: number;
}
export declare function validateBlobRange(size: number, [start, end]: [start?: number, end?: number]): {
    start: number;
    end: number;
    length: number;
};
export declare function fsBlobs({ root, stagingRoot, maxBytes: defaultMaxBytes }: FsBlobsOptions): ByteStore & ByteStoreTestDebugHandle;
