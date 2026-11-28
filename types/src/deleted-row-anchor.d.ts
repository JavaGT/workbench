type DeletedRowStatement = {
    run(params?: Record<string, unknown>): void;
    get<T = {
        row: string;
    }>(params?: Record<string, unknown>): T | undefined;
};
type DeletedRowDb = {
    prepare(sql: string): DeletedRowStatement;
};
export declare function deletedRowAnchorTableDDL(): string;
export declare function captureDeletedRowAnchor(db: DeletedRowDb, entityName: string, id: string, row: unknown, deletedAt: string): void;
export declare function readDeletedRowAnchor(db: DeletedRowDb, entityName: string, id: string): unknown;
export {};
