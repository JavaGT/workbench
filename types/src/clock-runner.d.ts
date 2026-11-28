export interface ClockWatcherHandle {
    remove(): void;
}
export interface SharedClock {
    add(options: {
        name: string;
        intervalMs: number;
        fn: (now: number) => unknown;
    }): ClockWatcherHandle;
}
export interface ClockRunnerOptions {
    clock?: SharedClock | null;
    intervalMs: number;
    fn: (now: number) => unknown;
    name: string;
    /** Error sink shared by both driver paths. Defaults to a named system warning. */
    onError?: ((err: unknown) => void) | null;
}
export interface RunnerHandle {
    stop(): void;
}
/**
 * Creates a clock-driven or setInterval-based periodic runner.
 *
 * When a shared clock is provided, registers `fn` as a watcher (single
 * setTimeout with nearest-deadline scheduling). Otherwise starts its own
 * setInterval with `timer.unref()` so the test process exits without leaks.
 *
 * `fn` may be sync or async — errors are caught and forwarded to `onError`
 * (or logged with the runner name) IDENTICALLY on both paths. The shared clock
 * is not trusted to report errors: the runner wraps the callback itself, so a
 * synchronous throw is never silently swallowed and an async rejection never
 * escapes as an unhandled promise (#240).
 */
export declare function createClockRunner({ clock, intervalMs, fn, name, onError }: ClockRunnerOptions): RunnerHandle;
