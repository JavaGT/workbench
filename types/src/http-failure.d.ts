import { failureOutcome, type WorkbenchFailure } from './outcome.js';
export declare function statusForFailure(value: WorkbenchFailure | unknown): 400 | 403 | 404 | 406 | 409 | 500;
export interface FailureResponse {
    readonly status: number;
    readonly body: ReturnType<typeof failureOutcome>;
}
export declare function failureResponse(workbenchFailure: unknown, { status }?: {
    status?: number;
}): FailureResponse;
export type SendJson = (res: unknown, status: number, body: unknown, headers?: unknown) => unknown;
export declare function sendFailure(sendJson: SendJson, res: unknown, workbenchFailure: unknown, { status, headers }?: {
    status?: number;
    headers?: unknown;
}): unknown;
export declare function failureForHttpError(error: unknown): WorkbenchFailure;
