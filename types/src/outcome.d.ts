export type FailureCategory = 'invalid-input' | 'denied' | 'unknown-action' | 'not-found' | 'not-acceptable' | 'conflict' | 'internal';
export declare const FAILURE_CATEGORIES: readonly ["invalid-input", "denied", "unknown-action", "not-found", "not-acceptable", "conflict", "internal"];
export interface WorkbenchFailure {
    readonly category: FailureCategory;
    readonly message: string;
    readonly details?: Readonly<Record<string, unknown>>;
}
export interface FailureOutcome {
    readonly ok: false;
    readonly failure: WorkbenchFailure;
}
/**
 * A deliberate authorization denial at an internal seam. The status and
 * optional code preserve the direct-caller contract; `failure` lets every
 * transport normalize the same denial through the shared outcome grammar.
 */
export interface ForbiddenError extends Error {
    readonly status: 403;
    readonly code?: string;
    readonly failure: WorkbenchFailure;
}
export declare function forbidden(message?: string, code?: string): ForbiddenError;
export declare function failure(category: FailureCategory, message: string, details?: Readonly<Record<string, unknown>>): WorkbenchFailure;
export declare function failureOutcome(workbenchFailure: WorkbenchFailure): FailureOutcome;
export declare function isWorkbenchFailure(value: unknown): value is WorkbenchFailure;
export declare function sanitizeUnexpectedFailure(_value?: unknown): WorkbenchFailure;
export declare function failureFromError(error: unknown): WorkbenchFailure;
