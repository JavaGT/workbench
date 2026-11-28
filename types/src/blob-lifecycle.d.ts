import { type DbHandle } from './driver.js';
import { type BlobCensus } from './blob-census.js';
import type { BlobStore } from './blob-store.js';
interface BlobLifecycleEvent {
    handle?: {
        brand?: string;
        entity?: string;
    } | null;
    type?: string | null;
    data?: Record<string, unknown> | null;
    scope?: string | null;
    seq?: number | null;
}
interface BlobLifecycleEntity {
    name: string;
    fields?: Readonly<Record<string, unknown>>;
}
export interface BlobLifecycle {
    blobAdapter: {
        adoptInTxn(txnDb: Pick<DbHandle, 'prepare'>, events: BlobLifecycleEvent[]): Promise<void>;
    } | undefined;
    blobFinalizeConsumer: ((events: BlobLifecycleEvent[], context?: {
        db?: DbHandle;
    }) => Promise<void>) | null;
    /** Compiled blob-reference census (S6/A3) — the reaper's and backup's column source. */
    census: BlobCensus;
    reconcileBlobFinalize: (db: DbHandle) => Promise<{
        finalized: number;
    }>;
}
export declare function createBlobLifecycle({ blobs, entities, declaredBlobFields }: {
    blobs?: BlobStore | null;
    entities: ReadonlyMap<string, BlobLifecycleEntity>;
    declaredBlobFields?: readonly unknown[];
}): BlobLifecycle;
export {};
