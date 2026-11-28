export declare const DB_OWNED_ERROR_CODE = "WB_DB_OWNED";
export declare class DirectoryOwnedError extends Error {
    readonly code = "WB_DB_OWNED";
    constructor(lockFile: string);
}
export interface DirectoryLock {
    readonly pid: number;
    readonly startedAt: string;
    release(): void;
}
export declare function acquireDirectoryLock(lockFile: string): DirectoryLock;
