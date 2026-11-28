import type { DbHandle } from './driver.js';
export interface NormalizedEffect {
    file: string;
    operation: string;
    key: string;
    verification: string;
    payload: unknown;
    ordinal: number;
}
export interface PostCommitEffectInput {
    file: string;
    operation: string;
    key?: string;
    verification: string;
    payload?: unknown;
}
export interface PostCommitEffect {
    file: string;
    operation: string;
    key: string;
    verification: string;
    payload: unknown;
}
export declare function postCommitEffect(input?: PostCommitEffectInput): PostCommitEffect;
export declare function declarePostCommitEffectsInTxn(db: DbHandle, { scope, actionId, committedAt, privateFact, effects, requirePrivateFact }: {
    scope: string;
    actionId: string;
    committedAt: string;
    privateFact?: unknown;
    effects?: unknown;
    requirePrivateFact?: boolean;
}): Record<string, unknown> | undefined;
export interface CommittedEvent {
    type: string;
    scope: string;
    seq: number;
    actionId: string;
    committedAt: string;
    data: unknown;
}
export interface PostCommitProjection {
    eventTypes: string[];
    actionType?: string;
    /** Opt-in: this projection consumes the durable private fact and is safe to replay. */
    privateFact?: boolean;
    apply(committed: CommittedEvent, db: DbHandle, context: {
        privateFact: Record<string, unknown>;
    }): void;
}
export declare function replayPrivateFactProjections(db: DbHandle, projections: PostCommitProjection[]): {
    projected: number;
};
export interface PostCommitEffectId {
    scope: string;
    actionId: string;
    file: string;
    operation: string;
    ordinal: number;
}
export interface PostCommitEffectDescriptor {
    id: PostCommitEffectId;
    key: string;
    verification: string;
    payload: unknown;
    fence: number;
    leaseUntil: number | null;
}
type MaybeCoordinated<T> = T | Promise<T>;
export interface PostCommitEffectRunner {
    claim(workerId: string): MaybeCoordinated<PostCommitEffectDescriptor | null>;
    heartbeat(id: PostCommitEffectId, workerId: string, fence: number): MaybeCoordinated<boolean>;
    complete(id: PostCommitEffectId, workerId: string, fence: number, options?: {
        verification?: string;
    }): MaybeCoordinated<{
        accepted: boolean;
        noop?: boolean;
        verification?: boolean;
    }>;
    fail(id: PostCommitEffectId, workerId: string, fence: number, options?: {
        retryAt?: number;
    }): MaybeCoordinated<{
        accepted: boolean;
    }>;
    reconstruct(): MaybeCoordinated<{
        inserted: number;
    }>;
}
export declare function createPostCommitEffectRunner({ db, leaseMs, now }?: {
    db?: DbHandle;
    leaseMs?: number;
    now?: () => number;
}): PostCommitEffectRunner;
export {};
