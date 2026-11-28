interface Statement {
    run(...args: unknown[]): {
        changes: number;
    };
    get(...args: unknown[]): any;
    all(...args: unknown[]): any[];
}
interface Db {
    prepare(sql: string): Statement;
    exec(sql: string): unknown;
}
/** Read the durable continuous-family checkpoint for one document. */
export declare function readAnnotatedTextFamilyCheckpoint(db: Db, prefix: string, documentId: string): string | undefined;
interface StreamRow {
    id: string;
    document_id: string;
    principal_type: string;
    principal_id: string;
    created_at: string;
    last_used_at: string;
    expires_at: string;
}
interface LeaseRow {
    id: string;
    stream_id: string;
    client_nonce_hash: string;
    acknowledged_fence: number;
    created_at: string;
    expires_at: string;
}
interface PositionRow {
    token: string;
    lease_id: string;
    issued_fence: number;
    checkpoint_id: string;
    visible_at_issue: number;
    redactions: string;
    created_at: string;
    family_checkpoint?: string;
}
interface AuthoringPositionInput {
    familyCheckpoint: unknown;
    visibleAtIssue?: boolean;
    redactions?: unknown[];
}
interface IssuedSnapshot {
    id: string;
    fence: number;
}
export declare function allocateClientNonce(): string;
export declare function hashClientNonce(nonce: string): string;
export declare function ensureStream({ db, prefix, documentId, principalType, principalId }: {
    db: Db;
    prefix: string;
    documentId: string;
    principalType: string;
    principalId: string;
}): {
    id: string;
    created: boolean;
};
/**
 * Explicitly release a single authoring lease and all of its retained frames
 * (positions, snapshots, checkpoints). Closing or unmounting a session calls
 * this so its slot is immediately returned to the stream budget instead of
 * lingering until the 24h TTL (#229).
 */
export declare function releaseLease({ db, prefix, leaseId, streamId }: {
    db: Db;
    prefix: string;
    leaseId: string;
    streamId?: string;
}): boolean;
/**
 * Release the authoring lease bound to `(streamId, clientNonceHash)`, if any,
 * along with its retained frames (#229).
 */
export declare function releaseLeaseByNonce({ db, prefix, streamId, clientNonceHash }: {
    db: Db;
    prefix: string;
    streamId: string;
    clientNonceHash: string;
}): boolean;
/**
 * Evict the least-recently-used lease on a stream (expired first, then lowest
 * `expires_at` / oldest `created_at`) to reclaim a slot without waiting 24h
 * (#229). Because every authenticated use refreshes `expires_at = now + TTL`,
 * `expires_at ASC` is exact LRU order.
 */
export declare function evictOldestLease({ db, prefix, streamId, excludeLeaseId }: {
    db: Db;
    prefix: string;
    streamId: string;
    excludeLeaseId?: string;
}): {
    evictedLeaseId: string;
} | null;
export declare function ensureLease({ db, prefix, streamId, clientNonceHash, supersedeLeaseId, supersedeNonceHash, evictOldest }: {
    db: Db;
    prefix: string;
    streamId: string;
    clientNonceHash: string;
    /** Optional previous lease id owned by this session to atomically replace (#229). */
    supersedeLeaseId?: string;
    /** Optional previous nonce hash owned by this session to atomically replace (#229). */
    supersedeNonceHash?: string;
    /**
     * When true and the stream is at `maxLeasesPerStream` with no expired leases,
     * evict the least-recently-used live lease so a long-lived stream can never
     * stay locked for 24h (#229). Defaults to false to preserve strict cap refusal
     * for callers that distinguish `lease-budget-exhausted`.
     */
    evictOldest?: boolean;
}): {
    id: string;
    created: boolean;
    acknowledgedFence: number;
} | null;
export declare const AUTHORING_STREAM_LIMITS: Readonly<{
    leaseTtlMs: number;
    maxLeasesPerStream: 16;
    maxRetainedPerLease: number;
    maxRetainedPerStream: number;
}>;
export declare function countLiveLeases(db: Db, prefix: string, streamId: string): number;
export declare function resolveStream({ db, prefix, streamToken, documentId, principalType, principalId }: {
    db: Db;
    prefix: string;
    streamToken: string;
    documentId: string;
    principalType: string;
    principalId: string;
}): StreamRow | null;
export declare function resolveLease({ db, prefix, leaseToken, streamId }: {
    db: Db;
    prefix: string;
    leaseToken: string;
    streamId: string;
}): LeaseRow | null;
export declare function resolvePosition({ db, prefix, positionToken, leaseId }: {
    db: Db;
    prefix: string;
    positionToken: string;
    leaseId: string;
}): PositionRow | null;
export declare function issuePositionFrame({ db, prefix, leaseId, fence, familyCheckpoint, visibleAtIssue, redactions }: {
    db: Db;
    prefix: string;
    leaseId: string;
    fence: number;
    familyCheckpoint: unknown;
    visibleAtIssue?: boolean;
    redactions?: unknown[];
}): {
    token: string;
} | null;
export declare function issueAuthoringSnapshot({ db, prefix, leaseId, fence, positions }: {
    db: Db;
    prefix: string;
    leaseId: string;
    fence: number;
    positions: AuthoringPositionInput[];
}): {
    positionFrames: Array<{
        token: string;
    }>;
    snapshot: IssuedSnapshot;
} | null;
export declare function acknowledgeAndPruneSnapshot({ db, prefix, snapshotId, leaseId }: {
    db: Db;
    prefix: string;
    snapshotId: string;
    leaseId: string;
}): {
    fence: number;
    alreadyAcknowledged: boolean;
} | null;
export declare function clearStream(db: Db, prefix: string, streamId: string): void;
export declare function clearExpiredLeases(db: Db, prefix: string): void;
export declare function clearAuthoringState(db: Db, prefix: string, documentId: string): void;
export declare function buildAuthoringEnvelope({ streamToken, leaseToken, snapshotToken, fence, positionFrames }: {
    streamToken: string;
    leaseToken: string;
    snapshotToken: string;
    fence: number;
    positionFrames: Array<{
        token: string;
    }>;
}): {
    version: 1;
    stream: string;
    lease: string;
    snapshot: string;
    acknowledgementFence: number;
    positionFrames: Array<{
        positionToken: string;
    }>;
};
export {};
