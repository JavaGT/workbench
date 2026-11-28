export interface LockoutActive {
    locked: true;
    lockedUntil?: number;
    retryAfterMs: number;
}
interface LoginLockoutOptions {
    attempts: number;
    now?: number;
    threshold?: number;
    baseMs?: number;
    maxMs?: number;
}
interface TotpLockoutOptions {
    attempts: number;
    now?: number;
    threshold?: number;
    durationMs?: number;
}
export declare function loginLockoutDecision(opts?: LoginLockoutOptions): LockoutActive | null;
export declare function totpLockoutDecision(opts?: TotpLockoutOptions): LockoutActive | null;
export type LockoutVerdict = {
    locked: true;
    retryAfterMs: number;
} | {
    locked: false;
    resetAttempts: boolean;
};
export declare function evaluateLockout(failedAttempts: number | null | undefined, lockedUntil: number | null | undefined, now?: number): LockoutVerdict;
export declare function nextFailedAttemptCount(resetAttempts: boolean, failedAttempts: number | null | undefined): number;
export {};
