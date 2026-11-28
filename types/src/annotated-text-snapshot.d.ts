import { type AuthoringRedaction } from './annotated-text-recipient-projection.js';
import type { ContinuousTextFamily } from './annotated-text-continuous.js';
/**
 * Bump the DB mutation epoch and evict any cached visible snapshot
 * for `(db, prefix, documentId)`. Called on every projection/CRUD write.
 */
export declare function invalidateAnnotatedTextSnapshotCache(db: unknown, prefix: string, documentId: string): void;
/**
 * Lightweight protector-only visibility evaluation for hot authoring and live
 * fold paths (#292). Checks retired state and evaluates ONLY protecting
 * annotations and their protected targets — never loading or projecting
 * unrelated annotations (e.g. 72k coding/timing annotations).
 *
 * Security-equivalent to `projectAnnotatedTextSnapshot`: throws on missing
 * metadata/state, retired document, malformed rows, unprojectable protector or
 * target memberships, or unknown protected target ids.
 */
export declare function evaluateAnnotatedTextVisibility({ db, entity, row, principal, fieldName, descriptor, family, }: {
    db: any;
    entity: any;
    row: any;
    principal: any;
    fieldName: string;
    descriptor: any;
    family?: ContinuousTextFamily;
}): Promise<{
    fullyVisible: boolean;
    restricted: boolean;
    redactions: AuthoringRedaction[];
}>;
/** Owning-scope-admin-authorized package canonical export. Never projects through a recipient view. */
export declare function exportAnnotatedText({ app, entity, field, documentId, expectedOwningScope, principal }: any): Promise<any>;
/**
 * Public recipient snapshot read. The expected scope binds the caller's intent,
 * while current row grants on both the document and its resolved owner decide
 * authority. Deliberately returns one opaque result for every ordinary denial.
 */
export declare function readAnnotatedTextForRecipient(input: any): Promise<any>;
export declare function projectAnnotatedTextSnapshot(input: any): Promise<any>;
export declare function projectAnnotatedTextCaretSnapshot(input: any): Promise<any>;
