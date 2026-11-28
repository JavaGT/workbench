export declare function createClient({ events }?: {
    events?: Array<{
        type: string;
        reduce: (state: any, payload: any) => any;
    }>;
}): {
    ingest: (incoming: any) => {
        applied: boolean;
        duplicate: boolean;
        resync?: undefined;
    } | {
        duplicate?: undefined;
        applied: boolean;
        resync: boolean;
    } | {
        duplicate?: undefined;
        resync?: undefined;
        applied: boolean;
    };
    bootstrap: (scope: any, snapshot: any, seq: any) => void;
    state: (scope: any) => any;
    cursor: (scope: any) => any;
};
