import { type DbHandle } from './driver.js';
export interface ProjectedAsyncFieldDescriptor {
    from?: string | string[];
    compute: (row: Record<string, unknown>, context: {
        db: DbHandle;
    }) => unknown | Promise<unknown>;
}
export interface ProjectedAsyncEntityRecord {
    name: string;
    fields: Record<string, unknown>;
    projectedAsyncFields?: Array<[string, ProjectedAsyncFieldDescriptor]>;
}
export declare function resolveProjectedAsyncTriggerTypes(desc: ProjectedAsyncFieldDescriptor, entityName: string): string[];
export type ProjectedAsyncEvent = {
    scope: string;
    type: string;
    seq?: number;
};
export declare function createProjectedAsyncConsumer({ entities }: {
    entities: ReadonlyMap<string, ProjectedAsyncEntityRecord>;
}): (events: ProjectedAsyncEvent[], context: {
    db: DbHandle;
}) => Promise<void>;
export declare function readProjectedCursors(db: DbHandle, entity: ProjectedAsyncEntityRecord): Array<{
    field: string;
    lastSeq: number;
}>;
/** Read one projected-field fence; absent rows remain distinguishable from zero. */
export declare function readProjectedCursorFence(db: DbHandle, entity: string, field: string): number | undefined;
export declare function reconcileProjectedRecovery(db: DbHandle, entities: ReadonlyMap<string, ProjectedAsyncEntityRecord> | undefined): Promise<{
    recomputed: number;
    cleaned: number;
}>;
