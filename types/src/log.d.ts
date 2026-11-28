export type LogContext = Record<string, unknown>;
export interface FrameworkLog {
    level: number;
    channels: Record<string, string>;
    format: string;
    trace(channel: string, message: string, ctx?: LogContext): void;
    debug(channel: string, message: string, ctx?: LogContext): void;
    info(channel: string, message: string, ctx?: LogContext): void;
    warn(channel: string, message: string, ctx?: LogContext): void;
    error(channel: string, message: string, ctx?: LogContext): void;
}
export interface CreateLogOptions {
    level?: string;
    channels?: Record<string, string>;
    format?: string;
    output?: NodeJS.WritableStream | ((...args: unknown[]) => void);
}
export declare function createLog({ level, channels, format, output }?: CreateLogOptions): FrameworkLog;
export declare function setAmbientLog(log: FrameworkLog | null): void;
export declare function withLog(log: FrameworkLog | null | undefined, operation: () => unknown): unknown;
export declare function getLog(): FrameworkLog;
