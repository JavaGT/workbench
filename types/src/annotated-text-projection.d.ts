import * as eventHandle from './event-handle.js';
import { type CanonicalOperatedEvent } from './annotated-text-operated-event.js';
import type { DbHandle } from './driver.js';
type Row = Record<string, unknown>;
type Db = DbHandle;
export interface AnnotatedTextFieldDescriptor {
    kind: string;
    type?: string;
    project?: string;
    owner?: string;
    measurements?: Array<{
        measurementName?: string;
        formatVersion?: number;
    }>;
    annotations?: Array<{
        annotationName?: string;
        fields: Record<string, AnnotatedTextFieldDescriptor>;
        empty?: string;
        cardinality?: string;
    }>;
    block?: Record<string, AnnotatedTextFieldDescriptor>;
    validate?: (value: unknown) => string | true;
    [key: string]: unknown;
}
type Fields = Record<string, AnnotatedTextFieldDescriptor>;
type NativeEventHandle = Extract<eventHandle.EventIdentityHandle, {
    kind: typeof eventHandle.EventKind.native;
}>;
interface DataLike {
    id?: string;
    version?: number;
    __workbench?: {
        annotatedText?: Record<string, unknown>;
    };
    [key: string]: unknown;
}
interface EventLike {
    handle?: eventHandle.EventIdentityHandle;
    data?: DataLike | null;
    committedAt?: unknown;
    type?: string;
    [key: string]: unknown;
    [key: symbol]: unknown;
}
/** Event types contributed by annotatedText fields to an entity projection. */
export declare function annotatedTextProjectionEventTypes(name: string, fields: Fields): string[];
/** Reject creating a document whose id has been permanently retired. */
export declare function assertAnnotatedTextNotRetired(db: Db, name: string, fields: Fields, documentId: unknown): void;
/** Tear down protected-target FK edges before deleting a document row. */
export declare function cleanupAnnotatedTextProtectedTargets(db: Db, name: string, fields: Fields, documentId: unknown): void;
export declare function initializeAnnotatedText({ name, fields, event, db, row, asyncSeed }: {
    name: string;
    fields: Fields;
    event: EventLike;
    db: Db;
    row: Row;
    asyncSeed?: boolean;
}): void | Promise<void>;
/**
 * Handle annotatedText native events (`retired` and `operated`). Returns true
 * when the event was handled by an annotatedText field, false otherwise.
 */
export declare function applyAnnotatedTextNativeEvent({ name, fields, handle, event, db }: {
    name: string;
    fields: Fields;
    handle: eventHandle.EventIdentityHandle;
    event: EventLike;
    db: Db;
}): boolean;
export declare function applyCanonicalAnnotatedTextOperation({ name, handle, db, descriptor, canonical }: {
    name: string;
    handle: NativeEventHandle;
    db: Db;
    descriptor: AnnotatedTextFieldDescriptor;
    canonical: CanonicalOperatedEvent;
}): void;
export {};
