import type { FrameworkLog } from './log.js';
import { type BlobCensus } from './blob-census.js';
import { type BlobRetentionPolicies } from './blob-retention.js';
import type { BlobReapOptions } from './blob-store.js';
import type { LiveEntityRecord } from './live-fanout.js';
export declare const DEFAULT_LOW_DISK_HEADROOM_BYTES: number;
export interface RuntimeMaintenance {
    blobReapIntervalMs: number;
    /**
     * Back-compat alias for the named 'abandoned-upload' policy (S6/A5): kept on
     * the surface so legacy configs keep working, but it is the SAME knob as
     * `blobRetention.abandonedUploadTtlMs` — validateMaintenanceOptions folds an
     * explicit scalar into the policy and the returned value always mirrors the
     * policy (the two can never diverge).
     */
    blobReapTtlMs: number;
    logRetentionDays: number;
    logRetentionIntervalMs: number;
    /**
     * Age cutoff (days) for receipt `resultData` compaction: a receipt past the
     * cutoff keeps its commit acknowledgement but loses the stored result payload
     * (mixed-tier replay envelopes are never compacted). 0 — the default — never
     * compacts.
     */
    resultDataRetentionDays: number;
    /**
     * Minimum serialized size (UTF-8 bytes) at which `_Log.eventData` and
     * `_ActionReceipt.resultData` payloads are stored as gzip envelopes
     * (storage-envelope.ts): heavy transcript-style payloads compress ~20x.
     * Reads decode transparently across mixed plain/envelope histories, so the
     * knob is safe to enable and disable at any time. 0 — the default — writes
     * every payload exactly as before (byte-parity).
     */
    payloadCompressionMinBytes: number;
    /** Named blob retention policies (S6/A5) — the single TTL source; no scattered literals. */
    blobRetention: Readonly<BlobRetentionPolicies>;
    /** Low-disk upload guard (S6/A5 #5): refuse new uploads below this many free bytes (0 disables). */
    blobLowDiskHeadroomBytes: number;
}
interface RuntimeDatabase {
    prepare(sql: string): {
        run(...params: unknown[]): unknown;
        get(...params: unknown[]): unknown;
        all(...params: unknown[]): unknown[];
    };
    exec(sql: string): unknown;
}
interface KernelHistory {
    cursor: (args: unknown) => Promise<unknown>;
    undo: (args: unknown) => unknown;
    redo: (args: unknown) => unknown;
}
interface RuntimeKernel {
    dispatch: (args: unknown) => unknown;
    dispatchBatch: (request: unknown) => unknown;
    history?: KernelHistory;
}
interface RuntimeClock {
    add(spec: {
        name: string;
        intervalMs: number;
        fn: () => void;
    }): unknown;
    stop?(): unknown;
    _schedule(): void;
}
/** The structural shape of a read-only recovery health probe result. */
interface RuntimeRecoveryProbeResult {
    readonly ok: boolean;
    readonly reason?: string;
    readonly findings?: readonly string[];
    readonly checkedAt?: string;
}
interface RuntimeApp {
    _runtimeShutdownInstalled?: boolean;
    _transportReady: Promise<unknown>;
    _shutdownStarted?: boolean;
    _startFailed?: boolean;
    _startPromise?: Promise<RuntimeApp>;
    _startupMode?: 'http' | 'headless';
    _transportAttached?: boolean;
    _maintenance: RuntimeMaintenance;
    log: FrameworkLog;
    writeQueue: {
        run<T>(operation: () => T): Promise<T>;
    };
    kernel: RuntimeKernel;
    history?: unknown;
    dispatch: (args: unknown) => unknown;
    batch: (actions: unknown, options?: {
        principal?: unknown;
        clientId?: unknown;
        scope?: unknown;
    }) => Promise<unknown>;
    entities: ReadonlyMap<string, LiveEntityRecord>;
    db?: RuntimeDatabase | null;
    /** The DB lifecycle owner; a file-mode adapter knows its path before its lazy open. */
    _dbAdapter?: {
        root?: string | null;
    } | null;
    prepareSchema(): Promise<unknown>;
    resolveRoutes(): Promise<unknown>;
    clock: RuntimeClock;
    jobs?: {
        stop?(): unknown;
        startReaper?(): unknown;
    };
    blobs?: {
        reap(options: BlobReapOptions): unknown;
    };
    blobCensus?: BlobCensus;
    pendingBlobLifecycle?: {
        reap(): unknown;
        reconcile(): unknown;
    };
    /** S1/A6 recycle seam (S6/A5): the reaper routes replaced/dangling generations through it before removing live bytes. */
    blobRecycleSeam?: {
        bin(deletion: {
            generations: readonly string[];
        }): Promise<unknown>;
    } | null;
    /**
     * App-owned S1/A6 recycle assembly (S6/A5): when present, bootApplication
     * materializes `blobRecycleSeam` once the compiled census exists (the
     * recycle manager resolves backup blob names over it).
     */
    assembleBlobRecycleSeam?(): unknown;
    reconcileBlobFinalize?(db: unknown): unknown;
    reconcileEmailDelivery?(db: unknown): unknown;
    reconcileOperationalConsumers?(): unknown;
    reconcileSearchStaleness?(): unknown;
    durableEffectsRegistry?: unknown;
    httpServer?: {
        address(): {
            port?: number;
        } | null;
    };
    simulation?: unknown;
    sweepBlobs?: () => Promise<unknown>;
    sweepPendingBlobs?: () => Promise<unknown>;
    sweepLog?: () => Promise<unknown>;
    sweepReceiptResultData?: () => Promise<unknown>;
    ready?: Promise<unknown>;
    onShutdown(name: string, hook: () => void | Promise<void>, options?: {
        timeoutMs?: number;
    }): void;
    _shutdownFromStartFailure?(): Promise<unknown>;
    /**
     * Optional read-only recovery/backup health probe (the sqlite adapter's
     * `probeRecovery` or a backup/recovery manager's `probe`). When configured,
     * bootApplication runs it before any writer is admitted so a corrupt
     * database fails closed instead of serving a broken committed log.
     */
    probeRecovery?(): RuntimeRecoveryProbeResult | Promise<RuntimeRecoveryProbeResult>;
}
export declare function startApplication(app: RuntimeApp): Promise<RuntimeApp>;
export declare const maintenanceDefaults: Readonly<RuntimeMaintenance>;
export declare function validateMaintenanceOptions(options: RuntimeMaintenance): Readonly<RuntimeMaintenance>;
export {};
