export interface DecisionTraceEntry {
    readonly check: string;
    readonly outcome: boolean;
}
export declare class DecisionTrace {
    #private;
    readonly enabled: boolean;
    constructor(enabled: boolean);
    record(check: string, outcome: boolean): void;
    take(): readonly DecisionTraceEntry[] | null;
}
