import { type WriteQueue } from './write-queue.js';
/** The write coordinator already attached to a db handle, if any. Testable seam. */
export declare function writeQueueForDatabase(db: object | null | undefined): WriteQueue | undefined;
export declare function resolveServerWriteQueue(db: unknown, supplied: WriteQueue | null): WriteQueue;
