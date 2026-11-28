export type WriteQueueOptions = {
    maxDepth?: number;
    maxWaitMs?: number;
    /** Default deadline for `close()`; override per call with `close({ timeoutMs })`. */
    closeTimeoutMs?: number;
    now?: () => number;
};
export type WriteQueue = {
    run<T>(fn: () => T): Promise<T>;
    close(options?: {
        timeoutMs?: number;
    } | number): Promise<unknown>;
    readonly depth: number;
    readonly running: boolean;
    readonly closed: boolean;
    readonly owned: boolean;
};
export declare function createWriteQueue({ maxDepth, maxWaitMs, closeTimeoutMs, now, }?: WriteQueueOptions): WriteQueue;
export declare function runPostCommitTurn<T>(db: object | null | undefined, fn: () => T | Promise<T>): Promise<T>;
/** Wait until every post-commit DB turn queued on `db` so far has finished. */
export declare function postCommitTurnsDrained(db: object | null | undefined): Promise<void>;
