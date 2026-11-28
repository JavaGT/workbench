export interface OperationCategory {
    readonly operation: string;
}
export declare const read: OperationCategory;
export declare const subscribe: OperationCategory;
export declare const create: OperationCategory;
export declare const update: OperationCategory;
export declare const deleteOp: OperationCategory;
export declare const execute: OperationCategory;
export declare const search: OperationCategory;
export declare const blobRead: OperationCategory;
export declare const administrative: OperationCategory;
export declare const OPERATION_CATEGORIES: readonly OperationCategory[];
export declare function operationCategory(verb: string): OperationCategory;
export { deleteOp as delete, blobRead as 'blob-read' };
