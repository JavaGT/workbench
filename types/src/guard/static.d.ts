declare function stripCommentsAndStrings(src: string): string;
declare function findUnawaitedChecks(code: string): string[];
export declare function assertGuarded(fn: (...args: unknown[]) => unknown, { where }?: {
    where?: string;
}): void;
export { findUnawaitedChecks, stripCommentsAndStrings };
