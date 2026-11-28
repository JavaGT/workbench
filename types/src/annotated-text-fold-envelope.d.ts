import type { Principal } from './principal.js';
import type { FieldDescriptor } from './field-strategy.js';
import type { LiveEntityRecord } from './live-fanout.js';
interface FoldStatement {
    run(...args: unknown[]): {
        changes: number;
    };
    get(...args: unknown[]): any;
    all(...args: unknown[]): any[];
}
interface FoldDb {
    prepare(sql: string): FoldStatement;
    exec(sql: string): unknown;
}
interface FoldDocument {
    entity: LiveEntityRecord;
    documentId: string;
    fieldName: string;
    descriptor: FieldDescriptor | null | undefined;
    clientNonce?: string | null;
}
interface FoldEvent {
    data?: OperatedData | null;
    eventType?: string;
    type?: string;
    scope?: string;
    seq: number;
    committedAt?: string;
    actionId?: string | number | null;
}
interface FoldCtx {
    event: FoldEvent;
    principal: Principal | null | undefined;
    scope: string;
}
interface OperatedFacts {
    family: any;
    [key: string]: unknown;
}
interface OperatedData {
    version: 14;
    id: string;
    before: {
        structuralRevision: number;
        frontier: any;
    };
    after: {
        structuralRevision: number;
        frontier: any;
    };
    facts: OperatedFacts;
    operation: any;
}
/**
 * Build a single recipient-authorized annotated-text fold envelope, or null when
 * this projector should fall through to the ordinary envelope grammar.
 *
 * @returns {Promise<object[]|null>}
 */
export declare function tryBuildAnnotatedTextFoldEnvelopes(ctx: FoldCtx, { db, document }: {
    db: FoldDb;
    document: FoldDocument;
}): Promise<object[] | null>;
export {};
