export declare class BodyError extends Error {
    status: number;
    constructor(message: string, status: number);
}
interface BodyRequest {
    headers: Record<string, string | undefined>;
    on(event: string, listener: (...args: never[]) => void): unknown;
    off(event: string, listener: (...args: never[]) => void): unknown;
    pause(): unknown;
    resume(): unknown;
    aborted?: boolean;
    destroyed?: boolean;
}
export interface ReadRequestBodyOptions {
    jsonOnly?: boolean;
}
export declare function readRequestBody(req: BodyRequest, { jsonOnly }?: ReadRequestBodyOptions): Promise<unknown>;
export declare function readRawBody(req: BodyRequest, limit: number): Promise<Buffer>;
export {};
