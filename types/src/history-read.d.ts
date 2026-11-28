import { type LogEvent } from './committed-log.js';
import { type EntityRecord as RowGrantEntityRecord } from './row-grant.js';
import { type ScopeHandle } from './scope-handle.js';
import type { DbHandle } from './driver.js';
export interface HistoryReaderPrincipal {
    id: string | number | null;
}
export interface HistoryEntityRecord {
    name: string;
    fields: Record<string, {
        kind?: string;
        access?: unknown;
    }>;
    scopeFilter(principal: unknown): {
        sql: string;
        params: Record<string, unknown>;
    };
    hydrate?: (raw: Record<string, unknown>, principal: unknown) => Record<string, unknown> | null | undefined;
    grant?: unknown;
    runtime?: unknown;
}
export interface HistoryReadOptions {
    scope?: string;
    principal?: HistoryReaderPrincipal | null | undefined;
    sinceSeq?: number;
    limit?: number;
}
export interface HistoryReadResult {
    events: readonly unknown[];
    hasMore: boolean;
}
export interface HistoryReceiptOptions {
    scope: string;
    actionId: string;
    principal: HistoryReaderPrincipal | null | undefined;
}
export interface HistoryReceipt {
    scope: string;
    actionId: string;
    committedAt: string;
    eventRefs: unknown;
    actionType: string | null;
    operation: string;
}
export interface HistoryReader {
    readCommittedHistory(options?: HistoryReadOptions): Promise<HistoryReadResult>;
    readReceipt(options: HistoryReceiptOptions): Promise<HistoryReceipt | null>;
}
interface RecipientContext {
    entity: HistoryEntityRecord;
    event: Readonly<LogEvent>;
    principal: HistoryReaderPrincipal;
    row: Record<string, unknown>;
    scope: string;
}
type RecipientProjector = (ctx: RecipientContext) => readonly unknown[];
type AuthorizeVerb = (entity: RowGrantEntityRecord, verb: string, row: unknown, principal: unknown) => Promise<boolean>;
type ScopeVisibleCheck = (context: Readonly<{
    entity: HistoryEntityRecord;
    principal: HistoryReaderPrincipal;
    scope: ScopeHandle;
}>) => boolean;
export declare function createHistoryReader({ db, entities, mayVerb, privateHistoryScopes, projectRecipient, scopeVisible, }: {
    db: DbHandle | null | undefined;
    entities: ReadonlyMap<string, HistoryEntityRecord> | ((name: string) => HistoryEntityRecord | undefined);
    mayVerb?: AuthorizeVerb | null;
    privateHistoryScopes?: ReadonlySet<string> | null;
    projectRecipient?: RecipientProjector;
    scopeVisible?: ScopeVisibleCheck;
}): HistoryReader;
export {};
