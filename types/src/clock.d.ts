export interface WatcherOptions {
    name: string;
    intervalMs: number;
    fn: () => void;
    delayMs?: number;
}
interface WatcherHandle {
    remove(): void;
}
interface ClockStarter {
    now?: () => number;
}
export interface Clock {
    add(options: WatcherOptions): WatcherHandle;
    _schedule(): void;
    stop(): void;
    _tick(ms: number): void;
}
export declare function createClock({ now }?: ClockStarter): Clock;
export {};
