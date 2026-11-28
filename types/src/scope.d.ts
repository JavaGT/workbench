export type RuntimeGrantClause = {
    readonly predicate: unknown;
    readonly can: (fn: unknown) => RuntimeGrantClause;
};
export declare function isRuntimeGrantClause(clause: unknown): clause is RuntimeGrantClause;
export declare function scope(predicate: unknown): {
    readonly predicate: unknown;
    can(fn: unknown): RuntimeGrantClause;
};
