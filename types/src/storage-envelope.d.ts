import type { DbHandle } from './driver.js';
/** Version-1 envelope prefix; the `1` is the format version. */
export declare const STORAGE_ENVELOPE_PREFIX = "wb.gz1:";
export interface StorageEnvelopePolicy {
    /** Compress a payload only when its UTF-8 byte length is >= this. */
    minBytes: number;
}
export declare function attachStorageEnvelopePolicy(db: DbHandle, policy: StorageEnvelopePolicy | null): void;
export declare function storageEnvelopePolicyFor(db: DbHandle): StorageEnvelopePolicy | undefined;
export declare function isStorageEnvelope(value: unknown): value is string;
export declare function encodeStorageEnvelope(plain: string): string;
export declare function decodeStorageEnvelope(envelope: string): string;
export declare function unwrapStoredPayloadText(value: unknown): string;
export declare function maybeEnvelopeStoredPayload(db: DbHandle, text: string): string;
