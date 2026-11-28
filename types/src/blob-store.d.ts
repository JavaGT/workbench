import type { Readable } from 'node:stream';
import { type ByteStore, type ByteStoreCapabilities } from './fs-blobs.js';
import type { BlobCensus } from './blob-census.js';
import type { DbHandle } from './driver.js';
/** Default maximum upload size in bytes for streaming uploads (50 MiB). */
export declare const DEFAULT_BLOB_MAX_BYTES: number;
export interface BlobUploadOptions {
    bytes: string | Uint8Array;
    mime?: string;
    id?: string;
}
export interface UploadedBlob {
    id: string;
    md5: string;
    sha256: string;
    size: number;
    mime: string | null;
}
export interface BlobStoreRow {
    id: string;
    status: string;
    md5: string;
    sha256: string;
    size: number;
    mime: string | null;
    createdAt: string;
    /** The generation id that replaced this generation (status 'replaced'). */
    replacedBy?: string | null;
    /** ISO instant the owning reference switched to the replacement generation. */
    replacedAt?: string | null;
    /** Durable cleanup state: last failure message while removing this generation's bytes. */
    cleanupError?: string | null;
    /** Durable cleanup state: how many byte-removal attempts failed so far. */
    cleanupAttempts?: number;
}
/**
 * The S1/A6 recycle seam consumed by the reaper (S6/A5). When present, a
 * replaced/dangling generation is routed to the recycling bin BEFORE its live
 * bytes are removed, so every retained backup holding the generation moves its
 * copy into the recoverable bin (bin() is idempotent per generation). The
 * concrete implementation is the S6/A6 `RecycleBlobSeam`-backed recycle
 * manager; `createRecycleManager({ blobs })` in src/backup/recycle.ts satisfies
 * this shape.
 */
export interface BlobRecycleSeam {
    bin(deletion: {
        generations: readonly string[];
    }): Promise<unknown>;
}
export interface BlobReapOptions {
    ttl: number;
    /** Compiled blob-reference census (S6/A3) — the refcount sweep's ONLY column source. */
    census: BlobCensus;
    /**
     * Replaced-generation retention in ms (named policy 'replaced-generation',
     * S6/A5). A replaced generation is reclaimed only when the owning reference
     * switched away AND this retention window has elapsed. Absent or 0 → the
     * sweep never reclaims replaced generations (fail closed: retention must
     * explicitly permit).
     */
    replacedRetentionMs?: number;
    /** S1/A6 recycle seam (see BlobRecycleSeam). Optional; without it the reaper removes live bytes but never routes backup copies to the bin. */
    recycle?: BlobRecycleSeam;
}
export interface BlobStore {
    safeId(id: unknown): void;
    upload(options?: BlobUploadOptions): UploadedBlob;
    adopt(dbOrTxn: Pick<DbHandle, 'prepare'>, id: string): {
        adopted: number;
    };
    finalize(id: string): string;
    /**
     * FINAL-slot bytes only (S6/A4): an unclaimed blob id never serves bytes.
     * Pending bytes are reachable ONLY through the pending-blob claim machinery
     * (readPending), never through this generic read.
     */
    readRange(id: string, range?: [start?: number, end?: number]): Buffer;
    /**
     * Pending-slot bytes, reachable ONLY through the pending-blob claim
     * machinery after its durable state transition selected a claimed
     * generation. Not an application escape hatch.
     */
    readPending(id: string, range?: [start?: number, end?: number]): Buffer;
    /**
     * Stream a FINAL-slot range as a Node Readable (large media), cancellable via
     * an AbortSignal. Same strict bounds as readRange.
     */
    readRangeStream(id: string, range?: [start?: number, end?: number], options?: {
        signal?: AbortSignal;
    }): Readable;
    /**
     * Stream a PENDING-slot write WITHOUT materializing the bytes (#738 W2):
     * chunks flow to the byte store under natural backpressure while md5/sha256
     * are computed on the way past. Resolves with the attested byteLength +
     * digests of EXACTLY what landed; `maxBytes` aborts MID-STREAM (the typed
     * `BlobTooLargeError`) and no readable pending slot survives a failed or
     * aborted write. When `coordinate` is supplied, ONLY the SQLite metadata
     * insert runs inside it so streaming disk I/O never holds the write queue.
     */
    writePendingStream(id: string, bytes: AsyncIterable<Uint8Array>, options?: {
        maxBytes?: number;
        mime?: string;
        coordinate?: <T>(fn: () => T | Promise<T>) => Promise<T>;
    }): Promise<{
        byteLength: number;
        sha256: string;
        md5: string;
    }>;
    /**
     * Stream bytes into the pending byte-store slot WITHOUT touching SQLite.
     * Callers pair this with {@link BlobStore.recordPending} inside the write
     * coordinator and {@link BlobStore.removePendingSlot} if metadata registration
     * fails or aborts, so large streaming uploads never hold the write queue.
     */
    stagePendingStream(id: string, bytes: AsyncIterable<Uint8Array>, options?: {
        maxBytes?: number;
    }): Promise<{
        byteLength: number;
        sha256: string;
        md5: string;
    }>;
    /**
     * Record the 'pending' BlobStore metadata row for bytes already staged via
     * {@link BlobStore.stagePendingStream}. Must be invoked inside the caller's
     * write-coordinator turn.
     */
    recordPending(id: string, attested: {
        byteLength: number;
        sha256: string;
        md5: string;
    }, options?: {
        mime?: string | null;
    }): UploadedBlob;
    /**
     * Remove ONLY the pending byte-store slot (no SQLite mutation). Used to
     * clean up staged bytes when a coordinated metadata insert fails or aborts.
     */
    removePendingSlot(id: string): void;
    /** Configured default upload byte cap (defaults to 50 MiB). */
    readonly maxBytes: number;
    /**
     * Stream a PENDING-slot range as a Node Readable (large media), cancellable
     * via an AbortSignal (#738 W1). Same strict bounds and missing-slot signal
     * (BlobSlotNotFoundError) as readPending; the ONLY caller is the pending-blob
     * claim machinery after its durable state transition selected a claimed
     * generation.
     */
    readPendingStream(id: string, range?: [start?: number, end?: number], options?: {
        signal?: AbortSignal;
    }): Readable;
    discardPending(id: string): void;
    discard(id: string): void;
    /**
     * Generation replacement (S6/A5): stage NEW bytes for an existing adopted
     * generation, validate the previous generation (exists, adopted, readable),
     * then switch atomically via switchReplacement in the caller's coordinated
     * turn. A failure at any point (stage, validation, adopt, or switch) leaves
     * the old generation readable and authoritative — nothing is reaped until
     * the switch committed and the named 'replaced-generation' retention elapsed.
     */
    replace(previousId: string, options: BlobUploadOptions): BlobReplacementStage;
    /**
     * Atomically switch the generation inside the CALLER'S transaction: the
     * replacement generation is adopted (pending → adopted) AND the previous
     * generation is marked 'replaced' (with its replacement + switch instant
     * recorded). One metadata pair in the caller's turn — a failed switch throws
     * and rolls back, leaving the old generation authoritative.
     *
     * OWNING-REFERENCE INVARIANT: the switch pair AND the caller's UPDATE of the
     * owning reference to the new generation id MUST share this same coordinated
     * transaction — all three commit together or roll back together, so the new
     * generation can never be authoritative-but-unreferenced and the old one can
     * never be marked replaced while still referenced.
     */
    switchReplacement(dbOrTxn: Pick<DbHandle, 'prepare'>, previousId: string, newId: string): BlobSwitchResult;
    reap(options: BlobReapOptions): Promise<{
        orphans: number;
        danglers: number;
    }>;
    stat(id: string): BlobStoreRow | undefined;
    /** Durable cleanup state for one generation (S6/A5), or undefined when the row is gone / never failed. */
    cleanupState(id: string): BlobCleanupState | undefined;
    /** Ids currently carrying durable cleanup state (a failed byte deletion awaiting retry). */
    pendingCleanups(): readonly string[];
    /** The injected byte store's honest capability declaration, surfaced. */
    readonly capabilities: ByteStoreCapabilities;
}
export interface BlobReplacementStage {
    /** The new generation id (staged as 'pending', switchable via switchReplacement). */
    id: string;
    /** The generation this staged replacement replaces. */
    previousId: string;
    md5: string;
    sha256: string;
    size: number;
    mime: string | null;
}
export interface BlobSwitchResult {
    /** 1 when the replacement generation transitioned pending → adopted. */
    adopted: number;
    /** 1 when the previous generation transitioned adopted → replaced. */
    replaced: number;
}
export interface BlobCleanupState {
    id: string;
    status: string;
    replacedBy: string | null;
    replacedAt: string | null;
    cleanupError: string | null;
    cleanupAttempts: number;
}
export interface BlobStoreInternalHandle {
    _pathFor?(id: string, options?: {
        pending?: boolean;
    }): string;
}
export interface BlobStoreOptions {
    root?: string;
    /**
     * Managed staging root for pending slots (S6/A2). Only the framework-managed
     * default (the owned directory's `blobs/` + `staging/` pair) sets it; an
     * explicit root omits it and keeps the legacy single-root layout.
     */
    stagingRoot?: string;
    db: DbHandle;
    bytes?: ByteStore;
    /**
     * Low-disk guard (S6/A5): the minimum free bytes a durable byte store must
     * declare before a new upload is accepted. 0 (the store-level default)
     * disables the guard here — the application's `maintenanceDefaults` policy
     * supplies the real headroom. Fail-closed: a durable byte store that cannot
     * declare free space refuses uploads.
     */
    lowDiskHeadroomBytes?: number;
    /**
     * Maximum streaming upload size in bytes (defaults to 50 MiB). Enforced
     * mid-stream by stagePendingStream / writePendingStream and POST /blobs.
     */
    maxBytes?: number;
}
export declare const BLOB_STORAGE_UNDER_DISK_LIMIT = "BLOB_STORAGE_UNDER_DISK_LIMIT";
export declare function createBlobStore({ root, stagingRoot, db, bytes, lowDiskHeadroomBytes, maxBytes }: BlobStoreOptions): BlobStore;
