import type { EventIdentityHandle } from './event-handle.js';
import type { DbHandle } from './driver.js';
declare function ftsDDL(entityName: string, fieldName: string): string;
interface FtsFieldDescriptor {
    readonly indexed?: string;
}
interface FtsEvent {
    readonly data?: Readonly<Record<string, unknown>>;
}
interface FtsProjectionContext {
    readonly entityName: string;
    readonly fieldEntries: readonly (readonly [string, unknown])[];
    readonly handle: EventIdentityHandle;
    readonly event: FtsEvent;
    readonly db: DbHandle;
}
declare function ftsProjectionApply({ entityName, fieldEntries, handle, event, db }: FtsProjectionContext): boolean;
declare const FTS_STRATEGY: Readonly<{
    matches: (descriptor: FtsFieldDescriptor) => boolean;
    eventTypes: () => never[];
    mutateHandlers: () => {};
    projectionApply: typeof ftsProjectionApply;
    ddl: typeof ftsDDL;
}>;
export { FTS_STRATEGY };
