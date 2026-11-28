import { type DbHandle } from './driver.js';
import type { FailureCategory } from './outcome.js';
export type NoHistoryReceiptOutcome = 'committed' | 'rejected';
export type NoHistoryReceiptErrorClassification = FailureCategory;
export interface NoHistoryReceipt {
    scope: string;
    actionId: string;
    resourceKey: string;
    committedRevision: number;
    outcome: NoHistoryReceiptOutcome;
    actorType: string | null;
    actorId: string | null;
    safeErrorClassification: NoHistoryReceiptErrorClassification | null;
    committedAt: string;
}
export interface NoHistoryReceiptInput {
    scope: string;
    actionId: string;
    resourceKey: string;
    committedRevision: number;
    outcome?: NoHistoryReceiptOutcome;
    actorType?: string | null;
    actorId?: string | null;
    safeErrorClassification?: NoHistoryReceiptErrorClassification | null;
    committedAt: string;
}
export declare function noHistoryReceiptTableDDL(): string;
export declare function insertNoHistoryReceipt(db: DbHandle, input: NoHistoryReceiptInput): void;
export declare function noHistoryReceiptFor(db: DbHandle, scope: string, actionId: string): NoHistoryReceipt | undefined;
