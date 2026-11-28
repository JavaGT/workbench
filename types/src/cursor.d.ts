export interface CursorDatabase {
    prepare(sql: string): {
        get(scope: string): {
            lastSeq?: number;
        } | undefined | null;
    };
}
export declare function readSeq(db: CursorDatabase | null | undefined, scope: string): number;
