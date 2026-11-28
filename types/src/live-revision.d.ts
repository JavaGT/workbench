import { type DbHandle } from './driver.js';
export declare function liveRevisionTableDDL(): string;
export declare function readRevision(db: DbHandle, resourceKey: string): number;
export declare function bumpRevision(db: DbHandle, resourceKey: string): number;
export declare function expectedRevisionConflict(resourceKey: string, expected: unknown, actual: unknown): Error;
export declare function guardExpectedRevision(db: DbHandle, resourceKey: string, expectedRevision: unknown): void;
