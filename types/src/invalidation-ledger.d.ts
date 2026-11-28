import { type DbHandle } from './driver.js';
export declare const INVALIDATION_LEDGER_TABLE = "_InvalidationLedger";
export declare const DEFAULT_INVALIDATION_LEDGER_LIMIT = 8;
export type InvalidationKind = 'resource' | 'collection';
export type InvalidationLedgerEntry = Readonly<{
    resourceKey: string;
    kind: InvalidationKind;
    revision: number;
    updatedAt: string;
}>;
export type InvalidationRecovery = Readonly<{
    revision: number;
    retainedFromRevision: number;
}> & (Readonly<{
    status: 'current';
}> | Readonly<{
    status: 'resnapshot';
    reason: 'stale' | 'compacted' | 'unknown';
}>);
export type WriteCoordinator = {
    run<T>(fn: () => T | Promise<T>): Promise<T>;
};
export type InvalidationLedgerDatabase = DbHandle & {
    readonly writeCoordinator?: WriteCoordinator;
};
export declare function invalidationLedgerTableDDL(): string;
export declare function compactInvalidations(db: DbHandle, resourceKey: string, kind: InvalidationKind, limit?: number): void;
export declare function writeInvalidationInTxn(db: DbHandle, entry: InvalidationLedgerEntry, limit?: number): void;
export declare function writeInvalidation(writeCoordinator: WriteCoordinator, db: InvalidationLedgerDatabase, entry: InvalidationLedgerEntry, limit?: number): Promise<void>;
export declare function invalidationsFor(db: DbHandle, resourceKey: string, kind: InvalidationKind): readonly InvalidationLedgerEntry[];
export declare function invalidationRecovery(db: DbHandle, resourceKey: string, kind: InvalidationKind, knownRevision: number): InvalidationRecovery;
