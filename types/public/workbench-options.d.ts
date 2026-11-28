import type { AnyWorkbenchEntity, BlobLifecycleOptions, DurableHistoryDescriptor, OperationalConsumer, Principal, RegisteredAction, RegisteredProjection, WorkbenchDatabase } from './core-contracts.js';
import type { AnnotatedTextAdmissionDeclaration } from './annotated-text-contracts.js';
import type { SqliteSchemaDescription } from '../src/sqlite-schema.js';
export interface WorkbenchOptions {
    db?: string | WorkbenchDatabase;
    /** Declares physical SQLite tables. Named entity main tables are never generated. */
    schema?: SqliteSchemaDescription;
    entities?: readonly AnyWorkbenchEntity[];
    actions?: readonly RegisteredAction<any, RegisteredProjection>[];
    port?: number;
    env?: string;
    requireEnv?: readonly string[];
    session?: {
        durationMs?: number;
    };
    viewsDir?: string;
    /** Map a coarse recovery scope to the entity row that owns its authorization. */
    resolveScope?: (scope: string) => {
        entity: string;
        id: string | number;
    } | null | Promise<{
        entity: string;
        id: string | number;
    } | null>;
    /** Build a coarse snapshot after its resolved anchor row has been authorized. */
    scopeSnapshot?: (scope: string, principal: Principal, anchor: {
        entity: string;
        id: string;
        row: Record<string, unknown>;
    }) => unknown | Promise<unknown>;
    history?: DurableHistoryDescriptor;
    migrations?: readonly Readonly<{
        /** Per-namespace migration ledger identity (S2/A4 namespaced ledger, #90). */
        namespace: string;
        /** Human-readable migration name, unique per namespace. */
        name: string;
        /** Positive version; identity is the (namespace, version) pair. */
        version: number;
        /** Cross-namespace dependencies, e.g. `"workbench@5"`. */
        dependencies?: readonly string[];
        /** Pinned immutable fingerprint; when absent the runner derives one from `up`. */
        checksum?: string;
        /** The package/app version that supplied this migration. */
        suppliedBy?: string;
        up(db: WorkbenchDatabase): void;
    }>[];
    jobs?: Readonly<Record<string, unknown>>;
    blobs?: Readonly<Record<string, unknown>>;
    log?: Readonly<Record<string, unknown>>;
    /** Pending-blob sweep cadence in milliseconds; must be finite and > 0. */
    blobReapIntervalMs?: number;
    /**
     * Back-compat alias for `blobRetention.abandonedUploadTtlMs` (S6/A5): the
     * SAME knob as that policy — an explicit scalar folds into the policy, a
     * conflicting explicit pair is refused, and the two can never diverge.
     */
    blobReapTtlMs?: number;
    /** Durable-log retention in days; finite and >= 0, with 0 disabling retention. */
    logRetentionDays?: number;
    /** Durable-log sweep cadence in milliseconds; must be finite and > 0. */
    logRetentionIntervalMs?: number;
    /**
     * Age cutoff (days) for receipt `resultData` compaction: a receipt past the
     * cutoff keeps its commit acknowledgement but loses the stored result payload.
     * Finite and >= 0, with 0 (the default) never compacting.
     */
    resultDataRetentionDays?: number;
    /**
     * Minimum serialized size (UTF-8 bytes) at which durable-log event payloads
     * and receipt result payloads are stored as gzip envelopes: heavy payloads
     * (transcript-style operations) compress ~20x, and reads decode transparently
     * across mixed plain/envelope histories. Finite and >= 0, with 0 (the
     * default) writing every payload exactly as before.
     */
    payloadCompressionMinBytes?: number;
    /** Named blob retention policies (S6/A5): a partial override is filled from the central defaults. */
    blobRetention?: Readonly<Partial<{
        /** Abandoned-upload TTL (ms): a staged, never-claimed upload is reaped after this. */
        abandonedUploadTtlMs: number;
        /** Replaced-generation retention (ms): the readable window after the owning reference switched before reap. */
        replacedGenerationRetentionMs: number;
        /** Deleted-file cleanup (ms): how long a deleted generation's live bytes wait before the cleanup sweep removes them (0 = immediate). */
        deletedFileCleanupMs: number;
        /** Privacy-erasure (ms): the erasure-class deletion wait before live bytes are removed (0 = immediate). */
        privacyErasureMs: number;
        /** Backup-retention (ms): how long retained backups hold generation copies before the bin expiry sweep trims them. */
        backupRetentionMs: number;
    }>>;
    /** Low-disk upload guard (S6/A5 #5): refuse new uploads below this many free bytes (0 disables). */
    blobLowDiskHeadroomBytes?: number;
    /**
     * S1/A6 recycle bin (S6/A5 #4): the adapter-owned root whose `backups/` and
     * `recycle/` directories the recycle manager owns. When set, the app
     * assembles a recycle seam over the SAME blob seams as backup/recovery, so
     * replaced/dangling and deleted generations route through the recycling bin
     * BEFORE live bytes are removed.
     */
    blobRecycle?: Readonly<{
        root: string;
    }>;
    operationalConsumers?: readonly OperationalConsumer<unknown, any>[];
    blobLifecycle?: BlobLifecycleOptions;
    /** Commit-time guard for every annotated-text mutation (generated
     *  operations, declared annotation actions, composition, undo/redo/replay,
     *  and document create/remove). Runs inside the committing transaction. */
    annotatedTextAdmission?: AnnotatedTextAdmissionDeclaration;
}
