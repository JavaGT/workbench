export declare function checkInMemoryDedupe(dispatched: Map<string, Map<string, unknown>>, scope: string, actionId: string): Readonly<{
    ok: boolean;
    deduped: boolean;
    events: unknown;
}> | null;
export declare function recordInMemoryDispatch(dispatched: Map<string, Map<string, unknown>>, scope: string, actionId: string, events: unknown): void;
export declare function singleDispatchDedupe(db: unknown, { scope, actionId, request, receiptMatches, livePipeline }: {
    scope: string;
    actionId: string;
    request: any;
    receiptMatches?: (receipt: any, request: any) => boolean;
    livePipeline?: any;
}): import("./outcome.js").FailureOutcome | Readonly<{
    ok: boolean;
    deduped: boolean;
    events: unknown;
    resultData: unknown;
}> | null;
export declare function batchDispatchDedupe(db: unknown, { scope, actionId, actions, livePipeline }: {
    scope: string;
    actionId: string;
    actions: any[];
    livePipeline?: any;
}): import("./outcome.js").FailureOutcome | Readonly<{
    ok: boolean;
    deduped: boolean;
    events: unknown;
    resultData: unknown;
}> | null;
export declare function handleOfEvent(event: any): any;
