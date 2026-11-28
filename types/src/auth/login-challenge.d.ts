interface SqlStatementLike {
    run(...params: unknown[]): {
        changes: number | bigint;
    };
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
}
interface SqlDbLike {
    exec?(sql: string): unknown;
    prepare(sql: string): SqlStatementLike;
}
export interface LoginChallengeEntry {
    userId: string;
    attempts: number;
    created: number;
}
export interface LoginChallengeClaim {
    challenge: string;
    userId: string;
    createdAt: number;
    token: string;
}
export interface LoginChallengeStoreOptions {
    maxSize?: number;
    db?: SqlDbLike | null;
}
export declare function generateLoginChallenge(length?: number): string;
export declare function createLoginChallengeStore(ttlMs?: number, maxAttempts?: number, now?: () => number, options?: LoginChallengeStoreOptions): {
    set(userId: string): string;
    get(challenge: string): LoginChallengeEntry | null;
    reserve(challengeId: string): LoginChallengeClaim | null;
    finalize(claim: LoginChallengeClaim): boolean;
    release(claim: LoginChallengeClaim): boolean;
    fail(claim: LoginChallengeClaim): boolean;
    size(): number;
    destroy(): void;
};
export type LoginChallengeStore = ReturnType<typeof createLoginChallengeStore>;
export declare const loginChallengeStore: {
    set(userId: string): string;
    get(challenge: string): LoginChallengeEntry | null;
    reserve(challengeId: string): LoginChallengeClaim | null;
    finalize(claim: LoginChallengeClaim): boolean;
    release(claim: LoginChallengeClaim): boolean;
    fail(claim: LoginChallengeClaim): boolean;
    size(): number;
    destroy(): void;
};
export {};
