import type { DbHandle } from './driver.js';
import type { BlobCensus } from './blob-census.js';
import type { BlobStore } from './blob-store.js';
import type { BackupBlobSource } from './backup.js';
import type { RecoveryBlobSeam } from './recovery.js';
import type { RecycleBlobSeam } from './backup/recycle.js';
export declare const BLOB_GENERATION_LAYOUT_VERSION: 1;
/** The stable file name holding a generation's immutable bytes under `blobs/`. */
export declare function blobGenerationFileName(generation: string): string;
/** The digest-sidecar file name for a generation under `blobs/`. */
export declare function blobGenerationDigestFileName(generation: string): string;
/**
 * The temp file names one materialize invocation will use for a generation's
 * byte file and digest sidecar inside the destination `blobs/` directory. The
 * token is fresh per invocation (see {@link BlobSeamsOptions.tempToken}), so
 * two concurrent materializers to the same destination can never share a temp
 * path — a losing materializer rolls back only the temps it created and can
 * never delete the winner's files.
 */
export declare function blobGenerationTempNames(generation: string, token: string): Readonly<{
    byte: string;
    sidecar: string;
}>;
/** The number of lock slots in the per-destination materialize lock buffer. */
export declare const BLOB_MATERIALIZE_LOCK_SLOTS: 64;
/** A new SharedArrayBuffer sized for the per-destination materialize lock. */
export declare function blobMaterializeLockBuffer(): SharedArrayBuffer;
export type BlobSeamsOptions = {
    /** The live committed DB state reader (queries the census reference tables + BlobStore). */
    readonly db: DbHandle;
    /** The S6/A3 compiled blob-reference census. */
    readonly census: BlobCensus;
    /** The blob store (metadata + byte reads) the live generations live in. */
    readonly blobs: BlobStore;
    /**
     * TEST SEAM: the per-materialize temp-name token source (defaults to a fresh
     * random token per invocation so concurrent materializers never share a temp
     * path). Tests override it with a fixed token to predict the temp names and
     * force a mid-sequence failure deterministically. Production code must never
     * pass this.
     */
    readonly tempToken?: () => string;
    /**
     * TEST SEAM: invoked synchronously immediately after THIS invocation's byte
     * final has been published (with its temp link retained), before the digest
     * sidecar is published. Tests use it to force a failure AFTER a final was
     * published — planting a blocker at the sidecar final name, or swapping a
     * foreign file onto the byte final — so the atomic ownership-verified
     * rollback of a published final is exercised deterministically. Production
     * code must never pass this.
     */
    readonly afterByteFinalPublish?: () => void;
    /**
     * The SharedArrayBuffer backing the per-destination materialize lock,
     * keyed by the destination's resolved realpath. Defaults to a module-level
     * buffer. Pass the SAME buffer to every context (e.g. worker threads) that
     * materializes into the same destination directories so a genuinely-contended
     * destination fails closed fast on the lock. Contexts with separate buffers
     * (e.g. separate processes) never share it and are kept collision-free by the
     * no-clobber final publish + ownership-verified rollback, so a shared buffer
     * is an optimization, never a correctness requirement.
     */
    readonly lockBuffer?: SharedArrayBuffer;
};
/** The one object satisfying all three seam contracts the managers consume. */
export type BlobSeams = BackupBlobSource & RecoveryBlobSeam & RecycleBlobSeam;
export declare function createBlobSeams(options: BlobSeamsOptions): BlobSeams;
