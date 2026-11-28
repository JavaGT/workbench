import type { ByteStore, ByteStoreTestDebugHandle } from './fs-blobs.js';
export interface MemoryBlobBacking {
    pending: Map<string, Buffer>;
    final: Map<string, Buffer>;
}
export interface MemoryBlobsOptions {
    /** Existing backing to bind to; a fresh backing is created when omitted. */
    backing?: MemoryBlobBacking;
}
export declare function memoryBlobs({ backing }?: MemoryBlobsOptions): ByteStore & ByteStoreTestDebugHandle;
