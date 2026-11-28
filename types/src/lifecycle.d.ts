interface ShutdownHook {
    name: string;
    fn: () => unknown;
    timeoutMs: number;
}
interface AppLike {
    _shutdownHooks?: ShutdownHook[];
    onShutdown?: (name: string, fn: () => unknown, options?: {
        timeoutMs?: number;
    }) => void;
    shutdown?: () => Promise<unknown>;
    _shutdownFromStartFailure?: () => Promise<unknown>;
    _shutdownStarted?: boolean;
    _startPromise?: Promise<unknown> | null;
    httpServer?: {
        listening?: boolean;
        close(callback?: () => void): unknown;
        closeIdleConnections?(): void;
        closeAllConnections?(): void;
    } | null;
    live?: {
        close?(): unknown;
    } | null;
    writeQueue?: {
        close?(): unknown;
    } | null;
    _dbAdapter?: {
        close?: () => unknown;
    } | null;
    _dbOpen?: () => Promise<unknown>;
    _detachJobLive?: (() => unknown) | null;
}
export declare function installProcessTraps(): void;
export declare function prepareGracefulShutdown(app: AppLike): AppLike;
export declare function installGracefulShutdown(app: AppLike): void;
export {};
