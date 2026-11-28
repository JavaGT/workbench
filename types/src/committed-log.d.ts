import { type CursorDatabase } from './cursor.js';
import { type EventIdentityHandle } from './event-handle.js';
import { type DbHandle } from './driver.js';
export { noHistoryReceiptTableDDL, insertNoHistoryReceipt, noHistoryReceiptFor, type NoHistoryReceipt, type NoHistoryReceiptInput, } from './no-history-receipt.js';
export { liveRevisionTableDDL, bumpRevision, readRevision, guardExpectedRevision, expectedRevisionConflict, } from './live-revision.js';
export { invalidationLedgerTableDDL } from './invalidation-ledger.js';
export declare function logTableDDL(): string;
export declare function cursorTableDDL(): string;
export declare function logIndexDDL(): string;
export declare function v16CapabilityClaimTableDDL(): string;
export declare function actionReceiptTableDDL(): string;
export declare function historyOrderCounterTableDDL(): string;
export declare function actionReceiptHistoryIndexDDL(): string;
export declare function committedRevisionTableDDL(): string;
export declare function historyCursorTableDDL(): string;
export declare function frameworkLogDDL(): string[];
export declare function readSeq(db: CursorDatabase | null | undefined, scope: string): number;
/**
 * The ONE log-row decoder (Finding 1). Every `_Log.eventData` read goes
 * through here: version-16 rows are dispatched through the strict stored
 * parser — duplicate keys, noncanonical bytes, and over-limits fail closed
 * with fixed opaque signatures BEFORE any value is produced — using the event
 * handle's entity/field for the error context; every other version keeps its
 * plain JSON.parse, and a malformed non-v16 row THROWS from here — this
 * decoder never degrades gracefully. Only `decodeConsumerLogRowData` below
 * catches plain parse errors for legacy consumers (v16 strictness failures
 * propagate through it unchanged). A v16-looking row whose type is not an
 * operated handle is rejected: raw v16 bytes may only ride on
 * `<entity>.<field>.operated`.
 */
export declare function decodeLogRowData(row: LogRowLike): unknown;
/**
 * Consumer-safe variant of the one log-row decoder for background effect
 * consumers (Finding 1, review round 2). Identical v16 strictness — a
 * tampered/duplicate-key/noncanonical v16 row throws the same fixed opaque
 * signatures — but a non-v16 row's malformed JSON degrades to `fallback`
 * exactly as those consumers behaved before, preserving their existing
 * error boundaries.
 */
export declare function decodeConsumerLogRowData(row: LogRowLike, fallback: Record<string, unknown>): Record<string, unknown>;
export declare function eventsFor(db: DbHandle, actionId: string): LogEvent[];
export declare function receiptFor(db: DbHandle, scope: string, actionId: string): ParsedReceipt | undefined;
export declare function eventsFromReceipt(db: DbHandle, receipt: ParsedReceipt, parseEventType: EventTypeParser): LogEvent[];
export declare function insertReceipt(db: DbHandle, scope: string, actionId: string, committedAt: string, events: LogEvent[], metadata?: ReceiptMetadata): number;
export declare function readSince(db: DbHandle, scope: string, cursor: number): LogEvent[];
export declare function minSeqForScope(db: DbHandle, scope: string): number | null;
export declare function rowToEvent(row: LogRowLike, parseEventType: EventTypeParser): LogEvent;
export declare function appendEvents(db: DbHandle, events: AppendedEvent[]): void;
export declare function compactReceiptResultData(db: DbHandle, cutoffIso: string): number;
export interface LogRetentionReport {
    cutoffIso: string;
    retentionDays: number;
    log: {
        totalRows: number;
        totalBytes: number;
        rowsPruned: number;
        bytesPruned: number;
        oldestCommittedAt: string | null;
    };
    receipt: {
        totalRows: number;
        rowsExpired: number;
        actionDataBytesNulled: number;
        resultDataBytesRetained: number;
    };
    privateActionFact: {
        rowsPruned: number;
        bytesPruned: number;
    };
}
export declare function logRetentionReport(db: DbHandle, retentionDays: number, nowMs?: number): LogRetentionReport;
export declare function retentionPrune(db: DbHandle, cutoffIso: string): Promise<unknown>;
export type EventTypeParser = (eventType: string) => EventIdentityHandle;
export interface LogRow {
    scope: string;
    seq: number;
    eventType: string;
    eventData: string;
    actionId: string;
    committedAt: string;
}
export interface LogEvent extends LogRow {
    data: Record<string, unknown> | null;
}
export interface LogRowLike {
    scope: unknown;
    seq: unknown;
    eventType: unknown;
    eventData: unknown;
    actionId: unknown;
    committedAt: unknown;
}
export interface AppendedEvent {
    scope: string;
    seq: number;
    type: string;
    handle?: {
        entity?: unknown;
        field?: unknown;
    } | null;
    data?: unknown;
    /**
     * Single-use v16 admission capability minted by constructV16RegionEvent.
     * Required only when `data` lost its brand (pipeline deep copy); consumed
     * exactly once and bound to canonical bytes + document identity.
     */
    v16Capability?: {
        nonce: string;
    };
    actionId: string;
    committedAt: string;
}
export interface EventRef {
    scope: string;
    seq: number;
}
export interface ParsedReceipt {
    scope: string;
    actionId: string;
    committedAt: string;
    eventRefs: EventRef[];
    resultData: unknown;
    historyOrder: number | null;
    actionType: string | null;
    actionData: string | null;
    principalKey: string | null;
    sessionId: string | null;
    operation: string;
    historyRootActionId: string | null;
    historyTargetActionId: string | null;
    historyOutcome: string | null;
}
export interface ReceiptMetadata {
    actionType?: string | null;
    actionData?: unknown;
    principalKey?: string | null;
    sessionId?: string | null;
    operation?: string;
    resultData?: unknown;
    historyRootActionId?: string | null;
    historyTargetActionId?: string | null;
    historyOutcome?: string | null;
}
