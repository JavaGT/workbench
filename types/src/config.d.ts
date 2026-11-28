export interface WorkbenchConfig {
    readonly port: number;
    readonly env: string;
    readonly viewsDir: string | null;
    readonly sessionDurationMs: number;
}
export declare function resolveConfig(options?: {
    port?: number | string;
    env?: string;
    viewsDir?: string | null;
    session?: {
        durationMs?: number;
    };
}): WorkbenchConfig;
export declare const config: WorkbenchConfig;
