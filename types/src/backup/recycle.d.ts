import type { BlobRecycleSeam } from '../blob-store.js';
export declare const RECYCLE_FORMAT_VERSION: 1;
export declare const DEFAULT_RECYCLE_RETENTION_DAYS = 7;
export type RecycleDeletion = Readonly<{
    readonly generations: readonly string[];
}>;
export type RecycleBlobSeam = {
    resolveBackupBlobName(generation: string, backupBlobsDir: string): string;
};
export type RecycleBinEntry = Readonly<{
    readonly backupId: string;
    readonly generation: string;
    readonly name: string;
    readonly size: number;
    readonly binnedAt: string;
}>;
export type RecycleBinnedBackup = Readonly<{
    readonly backupId: string;
    readonly generations: readonly string[];
}>;
export type RecycleFailedBackup = Readonly<{
    readonly backupId: string;
    readonly generations: readonly string[];
    readonly error: string;
}>;
export type RecycleBinResult = Readonly<{
    readonly ok: boolean;
    readonly binned: readonly RecycleBinnedBackup[];
    readonly failed: readonly RecycleFailedBackup[];
}>;
export type RecyclePurgeTarget = Readonly<{
    readonly backupId?: string;
    readonly generation?: string;
}>;
export type RecycleRestoreTarget = Readonly<{
    readonly backupId: string;
    readonly generation: string;
}>;
export type RecyclePurgeResult = Readonly<{
    readonly removed: number;
    readonly entries: readonly RecycleBinEntry[];
}>;
export type RecycleRestoreResult = Readonly<{
    ok: true;
    backupId: string;
    generation: string;
    entry: RecycleBinEntry;
}> | Readonly<{
    ok: false;
    error: string;
}>;
export type RecycleManagerOptions = {
    readonly root: string;
    readonly blobs?: RecycleBlobSeam | null;
    readonly retentionDays?: number;
    readonly now?: () => Date;
};
export type RecycleManager = {
    bin(deletion: RecycleDeletion): Promise<RecycleBinResult>;
    list(): readonly RecycleBinEntry[];
    restore(target: RecycleRestoreTarget): Promise<RecycleRestoreResult>;
    purge(target?: RecyclePurgeTarget): Promise<RecyclePurgeResult>;
    readonly retentionDays: number;
    readonly root: string;
};
/**
 * Adapt a RecycleManager's bin() to the S6/A5 BlobRecycleSeam consumed by the
 * blob reaper and the pending-blob delete path (src/blob-store.ts). A bin that
 * left any backup un-binned (result.ok === false) THROWS, so the caller records
 * durable cleanup state and the next sweep retries — never a silently-kept
 * backup copy. bin() is idempotent per generation, so a retry re-emits safely.
 */
export declare function recycleManagerBinSeam(manager: Pick<RecycleManager, 'bin'>): BlobRecycleSeam;
export declare function createRecycleManager(options: RecycleManagerOptions): RecycleManager;
