import * as eventHandle from '../event-handle.js';
import { applyCanonicalAnnotatedTextOperation, type AnnotatedTextFieldDescriptor } from '../annotated-text-projection.js';
import type { DbHandle } from '../driver.js';
import type { SideTableStrategyEntry } from '../side-table-strategy.js';
import '../annotated-text-field.ts';
import type { AuthorizationAdapter } from '../authorization-adapter.js';
export { applyCanonicalAnnotatedTextOperation };
type Row = Record<string, unknown>;
type Db = DbHandle;
type FieldDescriptor = AnnotatedTextFieldDescriptor;
type Fields = Record<string, FieldDescriptor>;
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
type ComputedEntry = [string, {
    compute?: (row: Record<string, unknown>) => unknown;
}];
export interface RecipientRowProjectionOptions {
    authorization?: AuthorizationAdapter | null;
    readable?: ReadonlySet<string>;
}
export declare function projectRowForRecipient(entity: {
    fields?: Fields;
}, row: Row | null | undefined, principal: unknown, options?: RecipientRowProjectionOptions): Promise<Row>;
export declare function createEntityProjection({ name, fields, verbs, storedComputedFields, sideTableStrategyEntries, conditionalHistory, conditionalCreateHistory }: {
    name: string;
    fields: Fields;
    verbs: Record<string, {
        type: string;
    }>;
    storedComputedFields: Array<ComputedEntry>;
    sideTableStrategyEntries: Array<SideTableStrategyEntry>;
    conditionalHistory?: boolean;
    conditionalCreateHistory?: boolean;
}): Readonly<{
    eventTypes: string[];
    apply: (event: EventLike, db: Db) => void;
    applyAsync: (event: EventLike, db: Db) => Promise<void>;
}>;
export declare function createConditionalHistoryProjection({ name, verbs }: {
    name: string;
    verbs: Record<string, {
        type: string;
    }>;
}): Readonly<{
    actionType: `${string}.update`;
    eventTypes: string[];
    privateFact: true;
    replay: false;
    apply: (event: EventLike, db: Db, { privateFact }: {
        privateFact?: {
            before?: Row;
            after?: Row;
        };
    }) => void;
}>;
export declare function createConditionalCreateHistoryProjection({ name, verbs }: {
    name: string;
    verbs: Record<string, {
        type: string;
    }>;
}): readonly (Readonly<{
    actionType: `${string}.create`;
    eventTypes: string[];
    privateFact: true;
    replay: false;
    apply: (event: EventLike, db: Db, { privateFact }: {
        privateFact?: {
            before?: Row | null;
            after?: Row | null;
        };
    }) => void;
}> | Readonly<{
    actionType: `${string}.remove`;
    eventTypes: string[];
    privateFact: true;
    replay: false;
    apply: (event: EventLike, db: Db, { privateFact }: {
        privateFact?: {
            before?: Row | null;
            after?: Row | null;
        };
    }) => void;
}>)[];
