import { type FieldDescriptor } from './field-strategy.js';
import type { Principal } from './principal.js';
interface Statement {
    run(...args: unknown[]): {
        changes: number;
    };
    get(...args: unknown[]): any;
    all(...args: unknown[]): any[];
}
interface DbHandle {
    prepare(sql: string): Statement;
    exec(sql: string): unknown;
}
interface PositionToken {
    positionToken: string;
    offset: number;
    affinity: 'left' | 'right';
}
interface V9Annotation {
    id: string;
    family: string;
    fields?: Record<string, unknown>;
    protectedTargetIds?: readonly string[];
}
interface V9EditLoose {
    kind: string;
    at?: PositionToken;
    from?: PositionToken;
    to?: PositionToken;
    text?: string;
    positionToken?: string;
    annotationId?: string;
    annotation?: V9Annotation;
    fields?: Record<string, unknown>;
}
interface V9Command {
    version: 9;
    id: string;
    authoring: {
        version: 1;
        stream: string;
        lease: string;
        mutationId: string;
    };
    edit: V9EditLoose;
}
interface EntityRecordLike {
    name: string;
    fields: Record<string, any>;
}
interface AuthoringStream {
    id: string;
}
interface AuthoringLease {
    id: string;
}
interface V9AdmitContext {
    name: string;
    fieldName: string;
    prefix: string;
    descriptor: FieldDescriptor;
    record: EntityRecordLike;
    compiledMeta: any;
    command: V9Command;
    db: DbHandle;
    scope: string;
    principal: Principal | null | undefined;
    actionId: string;
}
/** Resolve the authoring stream + lease for a v9 command. */
export declare function assertV9AuthoringBinding({ name, fieldName, prefix, command, db, principal }: {
    name: string;
    fieldName: string;
    prefix: string;
    command: V9Command;
    db: DbHandle;
    principal: Principal | null | undefined;
}): {
    stream: AuthoringStream;
    lease: AuthoringLease;
};
/**
 * Admit a validated v9 annotated-text command. Structure edits (block.split,
 * block.merge, block.continue, block-group.assignment) are gone in the
 * blockless model and are rejected.
 */
export declare function admitV9AnnotatedTextEdit(ctx: V9AdmitContext): Promise<unknown[]>;
export {};
