import type { Principal } from './principal.js';
import type { PaceProfile } from './field-pace.js';
import type { EventIdentityHandle } from './event-handle.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
export interface FieldDescriptor {
    kind?: string;
    type?: string;
    [key: string]: unknown;
}
/** The subset of a compiled entity record the live-delivery seams rely on. */
export interface LiveEntityRecord {
    name: string;
    tier?: 'history' | 'live';
    fields?: Record<string, FieldDescriptor>;
    scopeFilter(principal: Principal): {
        sql: string;
        params: Readonly<Record<string, unknown>>;
    };
    hydrate?(raw: unknown, principal: Principal): Record<string, unknown> | null | undefined;
    findById?(id: string, principal: unknown): Record<string, unknown> | null | undefined;
    [key: string]: unknown;
}
export type MayVerb = (entity: LiveEntityRecord, verb: string, row: Record<string, unknown> | null | undefined, principal: Principal) => boolean | Promise<boolean>;
export interface LiveRow extends Record<string, unknown> {
    lastSeq?: number;
}
export interface LiveStatement {
    run(...params: unknown[]): {
        changes: number | bigint;
    };
    get(...params: unknown[]): LiveRow | undefined;
    all(...params: unknown[]): LiveRow[];
}
export interface LiveDatabase {
    prepare(sql: string): LiveStatement;
    exec(sql: string): void;
}
/** Structural connection contract — the LiveConnection class satisfies it. */
export interface LiveConn {
    readonly id: string;
    readonly closed: boolean;
    readonly principal: Principal | null;
    send(data: unknown): void;
}
export interface LiveSubscriptionSpec {
    fields: Record<string, true> | null;
    pace: PaceProfile | null;
    interest: Record<string, unknown>;
}
export type RevocationResourceScope = {
    readonly category: 'entity';
    readonly key: string;
} | {
    readonly category: 'principal';
    readonly key: string;
};
export type RevocationListener = (principal: Principal, resourceScope: RevocationResourceScope) => void;
export declare class RevocationScopeError extends Error {
    constructor(message: string);
}
export declare function normalizeRevocationScope(principal: Principal | null | undefined, input: unknown): RevocationResourceScope;
export interface FanoutCommittedEvent {
    type: string;
    scope?: string;
    seq?: number;
    data?: Record<string, unknown>;
    handle?: EventIdentityHandle | null;
    [key: string]: unknown;
}
export interface LiveFanoutHandle {
    addSubscription(scope: string, conn: LiveConn, fields?: Record<string, true> | null, pace?: PaceProfile | null, interest?: Record<string, unknown>): void;
    removeSubscription(scope: string, conn: LiveConn): void;
    removeAll(conn: LiveConn): void;
    subscriptionCount(conn: LiveConn): number;
    collectionSubscriptionCount(conn: LiveConn): number;
    hasSubscription(conn: LiveConn, scopeOrEntity: string, id?: unknown): boolean;
    recipients(scope: string, field: string): Array<[LiveConn, LiveSubscriptionSpec]>;
    hasCaretInterest(conn: LiveConn, scope: string, field: string): boolean;
    setOnCaretInterestChange(callback: ((conn: LiveConn, scope: string, removedFields: string[]) => void) | null): void;
    setOnCaretInterestAdded(callback: ((conn: LiveConn, scope: string, addedFields: string[]) => void) | null): void;
    revoke(principal: Principal, resourceScope: RevocationResourceScope): void;
    emit(entityRecord: LiveEntityRecord, id: unknown, row: Record<string, unknown> | undefined, committedEvent: FanoutCommittedEvent): Promise<void>;
    close(): void;
}
export declare function admitSubscribeRow(entity: LiveEntityRecord, row: unknown, principal: Principal, deps: {
    mayVerb?: MayVerb | null;
    authorization?: AuthorizationAdapter | null;
}): Promise<boolean>;
export declare function createLiveFanout({ mayVerb, authorization }?: {
    mayVerb?: MayVerb | null;
    authorization?: AuthorizationAdapter | null;
}): LiveFanoutHandle;
