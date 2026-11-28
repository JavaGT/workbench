import type { EntityRecord } from './row-grant.js';
export type AtomicOperation = Readonly<{
    kind: 'setAdd';
    field: string;
    value: unknown;
}> | Readonly<{
    kind: 'setRemove';
    field: string;
    value: unknown;
}> | Readonly<{
    kind: 'increment';
    field: string;
    by: number;
}> | Readonly<{
    kind: 'claim';
    field: string;
    value: unknown;
}> | Readonly<{
    kind: 'acknowledge';
    field: string;
}> | Readonly<{
    kind: 'toggleTo';
    field: string;
    value: boolean;
}>;
export declare const ATOMIC_OPERATION_KINDS: readonly ["setAdd", "setRemove", "increment", "claim", "acknowledge", "toggleTo"];
export declare function setAdd(field: string, value: unknown): AtomicOperation;
export declare function setRemove(field: string, value: unknown): AtomicOperation;
export declare function increment(field: string, by?: number): AtomicOperation;
export declare function claim(field: string, value: unknown): AtomicOperation;
export declare function acknowledge(field: string): AtomicOperation;
export declare function toggleTo(field: string, value: boolean): AtomicOperation;
export declare function isAtomicOperation(value: unknown): value is AtomicOperation;
export interface AtomicExecution {
    readonly row: Readonly<Record<string, unknown>>;
    readonly applied: boolean;
}
export interface AtomicOperationContext {
    readonly payload: unknown;
    readonly principal: unknown;
    readonly db: unknown;
    readonly now: string;
    readonly scope: string;
    readonly actionId: string;
}
export interface AtomicOperationRegistration {
    readonly entity: EntityRecord;
    readonly read: (context: AtomicOperationContext) => Readonly<Record<string, unknown>> | Promise<Readonly<Record<string, unknown>>>;
}
export type AtomicOperationHandler = ((context: AtomicOperationContext & {
    readonly atomic: AtomicExecution;
}) => unknown) & {
    readonly inTransaction?: boolean;
    readonly atomicOperation?: AtomicOperationRegistration;
};
export declare function atomicOperation(registration: AtomicOperationRegistration, handler: AtomicOperationHandler): AtomicOperationHandler;
export declare function executeAtomicOperation(row: Readonly<Record<string, unknown>>, operation: AtomicOperation): AtomicExecution;
export declare function executeAtomicOperations(row: Readonly<Record<string, unknown>>, operations: readonly AtomicOperation[]): AtomicExecution;
