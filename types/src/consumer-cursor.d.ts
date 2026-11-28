import { type DbHandle } from './driver.js';
export declare function upsertConsumerCursor(db: DbHandle, { consumer, scope, lastSeq }: {
    consumer: string;
    scope: string;
    lastSeq: number;
}): void;
export declare function consumerCursorMap(db: DbHandle, consumer: string): Map<string, number>;
export interface CursorSweepRow {
    scope: string;
    seq: number;
    eventType: string;
    eventData: string;
    actionId: string;
    committedAt: string;
}
export type CursorSweepVerdict = 'done' | 'skip' | 'block';
export declare function sweepBehindCursor(db: DbHandle, consumer: string, work: (row: CursorSweepRow, db: DbHandle) => Promise<CursorSweepVerdict>): Promise<{
    handled: number;
    blocked: number;
}>;
