export interface UnawaitedCheckErrorOptions {
    check?: string | null;
}
export declare class UnawaitedCheckError extends Error {
    check: string | null;
    constructor(message: string, { check }?: UnawaitedCheckErrorOptions);
}
type CheckFn = (...args: unknown[]) => unknown;
export type CheckFnFunc = ((...args: unknown[]) => Promise<boolean>) & {
    checkName: string | null;
};
export declare function check(fn: CheckFn, { name }?: {
    name?: string;
}): CheckFnFunc;
export declare function resolveDecision(fn: CheckFn, args?: unknown[], { where }?: {
    where?: string;
}): Promise<boolean>;
export {};
