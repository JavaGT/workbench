import type { Readable } from 'node:stream';
import { type DbHandle } from './driver.js';
import { type Principal } from './principal.js';
import type { BlobErasureCategory, BlobLifecycleKind, BlobOwnership } from './blob-census.js';
import type { BlobStore } from './blob-store.js';
import { type BlobRetentionPolicies } from './blob-retention.js';
export interface DeclaredBlobField {
    actionName: string;
    field: string;
    resourceField: string;
    purgeActionName?: string;
    /** The resource generation that owns these bytes (S6 #4); required. */
    owningResource: string;
    /** What erasure does with the bytes when the owning generation is removed; required. */
    erasureCategory: BlobErasureCategory;
    /** Explicit ownership model; defaults to exclusive. Hash equality never implies sharing (#7). */
    ownership?: BlobOwnership;
    /** Lifecycle stage the reference must reach before the bytes are reapable; defaults to finalize. */
    lifecycle?: BlobLifecycleKind;
    canonicalEventMetadata?: Readonly<{
        byteLength?: readonly string[];
        mediaType?: readonly string[];
    }>;
}
export declare function declaredBlobField(field: unknown): DeclaredBlobField;
export interface PendingBlobLifecycleOptions {
    fields: readonly DeclaredBlobField[];
    pendingTtlMs: number;
    adoptedRecoveryTtlMs: number;
    maxBytes?: number;
}
/**
 * The S1/A6 recycle seam the delete path routes through (S6/A5): when the app
 * owns a recycle manager (`createRecycleManager` over the backup root with the
 * S6/A6 blob seam), a deleted generation is binned BEFORE its live bytes are
 * removed — every retained backup holding the generation moves its copy into
 * the recoverable recycle bin (idempotent per generation). See
 * BlobRecycleSeam in blob-store.ts — the recycle manager satisfies this shape.
 */
export interface PendingBlobRecycleSeam {
    bin(deletion: {
        generations: readonly string[];
    }): Promise<unknown>;
}
interface PendingBlobApp {
    writeQueue: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    };
    db: DbHandle;
    blobs: BlobStore;
    /**
     * S6/A5 named retention policies (single central evaluator, see
     * src/blob-retention.ts). Optional — a standalone lifecycle (no app
     * maintenance surface) reads no policies and deletes immediately.
     */
    retentionPolicies?: Readonly<BlobRetentionPolicies>;
    /** S1/A6 recycle seam (S6/A5). Optional; set by the app owner once the recycle manager exists. */
    blobRecycleSeam?: PendingBlobRecycleSeam | null;
    /**
     * The platform staleness/deletion contract (S4): a deleted generation is
     * signaled as a removed BlobStore row so derived stores (search/embeddings/
     * thumbnails) can drop generation-level material. S6 emits the signal; S4
     * consumes it; S8 wires lineage purge (#26).
     */
    searchStaleness?: {
        notifySourceChange(input: {
            entity: string;
            rowId: string;
            kind: string;
            committedAt: string;
            priority?: string;
            erasure?: boolean;
        }): unknown;
    } | null;
}
export interface StagePendingBlobRequest {
    scopeId: string;
    resourceId: string;
    bytes: Uint8Array | AsyncIterable<Uint8Array>;
    mediaType?: string;
    maxBytes?: number;
}
export interface StagedPendingBlob {
    claim: {
        pendingKey: string;
        claimToken: string;
    };
    pendingKey: string;
    byteLength: number;
    contentDigest: string;
}
export interface ClaimedBlob {
    blobId: string;
    resourceId: string;
    sha256: string;
    md5: string;
    byteLength: number;
    mediaType: string | null;
}
/**
 * A bounded read view over ONE staged generation, served only to the claim
 * that staged it (#691). Between staging and dispatch-commit the durable row
 * is 'pending' — unreadable through {@link PendingBlobLifecycle.readClaimed} —
 * yet the stager may need the exact staged bytes BEFORE committing (probing
 * media to decide a transcode). The stage claim IS the capability: every read
 * re-proves the stager principal AND the claim token, size/digest come from
 * the durable attested row (never a fresh whole-generation read), and ranges
 * bound each call's memory instead of materializing the full blob.
 */
export interface StagedBlobRead {
    readonly byteLength: number;
    readonly sha256: string;
    /** Read exactly `[start, end)` of the staged bytes (store-clamped bounds). */
    readRange(range?: [start?: number, end?: number]): Buffer;
}
export interface ValidateClaimArgs {
    claim: unknown;
    field: string;
    resourceId: string;
    actionName: string;
    actionId: string;
    authenticatedPrincipal: Principal;
    scopeId: string;
    committedEventId: string;
}
export interface RequestDeletionArgs {
    blobId: unknown;
    resourceId: string;
    actionName: string;
    actionId: string;
    scopeId: string;
}
export interface PendingBlobLifecycle {
    stage(principal: Principal, request: StagePendingBlobRequest): Promise<StagedPendingBlob>;
    validateClaim(args: ValidateClaimArgs): Promise<ClaimedBlob>;
    requestDeletion(args: RequestDeletionArgs): Promise<boolean>;
    readClaimed(blobId: string, range?: [start?: number, end?: number]): Buffer;
    /**
     * The streaming claimed read (#738 W1): the same claim admission (a
     * 'claimed'/'finalized' row) and the same pending→final slot fallback as
     * {@link PendingBlobLifecycle.readClaimed}, serving the generation as a Node
     * Readable for large-media downloads in the claimed window. Cancellable via
     * an AbortSignal; a missing slot in BOTH slots throws the typed
     * `BlobSlotNotFoundError`. Unlike readClaimed there is no whole-generation
     * digest attestation — attesting would re-materialize the bytes the stream
     * exists to avoid; the claim row IS the gate.
     */
    readClaimedStream(blobId: string, range?: [start?: number, end?: number], options?: {
        signal?: AbortSignal;
    }): Readable;
    readStagedClaim(principal: Principal, claim: unknown): StagedBlobRead;
    status(blobId: string): string | null;
    reconcile(): Promise<void>;
    reap(): Promise<void>;
    consumer: () => Promise<void>;
    fields: readonly DeclaredBlobField[];
    options: Readonly<PendingBlobLifecycleOptions>;
}
export declare function createPendingBlobLifecycle(app: PendingBlobApp, options: PendingBlobLifecycleOptions): PendingBlobLifecycle;
/**
 * Wraps a registered action's handler with the pending-blob claim lifecycle.
 * Extracted from kernel.ts so the claim grammar and attestation scan live in
 * the module that owns the blob seam; kernel only assembles the seam.
 */
export declare function runDeclaredActionWithBlobClaims(args: {
    declaration: {
        type: string;
        handler: (context: any) => unknown | Promise<unknown>;
    };
    context: {
        db: DbHandle;
        scope: string;
        actionId: string;
        principal: Principal;
        payload: Record<string, any>;
        [key: string]: any;
    };
    lifecycle: PendingBlobLifecycle | null | undefined;
}): Promise<any>;
interface PendingBlobWorkbench {
    pendingBlobLifecycle?: PendingBlobLifecycle | null;
    writeQueue: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    };
}
export interface PendingBlobStager {
    stage(request: StagePendingBlobRequest): Promise<StagedPendingBlob>;
}
export declare function pendingBlobStager(workbench: PendingBlobWorkbench, authenticatedPrincipal: Principal): PendingBlobStager;
export declare function readClaimedBlob(workbench: PendingBlobWorkbench, blobId: string): Buffer;
export declare function stagedBlobReader(workbench: PendingBlobWorkbench, authenticatedPrincipal: Principal, claim: {
    pendingKey: string;
    claimToken: string;
}): StagedBlobRead;
export type ClaimedBlobLifecycleState = Readonly<{
    kind: 'available';
    readRange(range?: [start?: number, end?: number]): Buffer;
}> | Readonly<{
    kind: 'pending';
}> | Readonly<{
    kind: 'failed';
}> | Readonly<{
    kind: 'missing';
}>;
export interface ClaimedBlobLifecycle {
    inspect(blobId: string): ClaimedBlobLifecycleState;
    reconcile(): Promise<void>;
}
export declare function claimedBlobLifecycle(workbench: PendingBlobWorkbench): ClaimedBlobLifecycle;
export {};
