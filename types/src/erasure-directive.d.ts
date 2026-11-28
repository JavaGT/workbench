import { type DbHandle } from './driver.js';
interface ErasureCensusRule {
    readonly kind: 'action' | 'event';
    readonly type: string;
    readonly disposition: 'target' | 'retain';
    readonly identityPointers: readonly string[];
}
interface ErasureCensus {
    readonly version: 1;
    readonly rules: readonly ErasureCensusRule[];
}
interface ErasureEventTarget {
    readonly scope: string;
    readonly seq: number;
    readonly actionId: string;
    readonly eventType: string;
    readonly committedAt: string;
    readonly eventDataDigest: string;
}
interface ErasureActionTarget {
    readonly scope: string;
    readonly actionId: string;
    readonly historyOrder: number;
    readonly committedAt: string;
    readonly receiptDigest: string;
    readonly events: readonly ErasureEventTarget[];
}
interface ErasureDirective {
    readonly kind: 'workbench.erasure';
    readonly version: 1;
    readonly owningScope: string;
    readonly subject: string;
    /**
     * v2 typed erasure subject (design §5): the entity kind and row id the
     * directive erases. Present when authored with `erasureSubject`; absent for
     * legacy v1 callers, which cannot certify dependency invalidation.
     */
    readonly erased?: Readonly<{
        entity: string;
        id: string;
    }>;
    readonly actions: readonly ErasureActionTarget[];
    readonly census: ErasureCensus;
}
interface ErasurePreparation {
    readonly owningScope: string;
    readonly subject: string;
    /** Typed subject carried through preparation so the manifest inherits it. */
    readonly erasureSubject?: Readonly<{
        entity: string;
        id: string;
    }>;
    readonly census: ErasureCensus;
}
interface ErasurePreparationWritesCapability {
    insert(table: string, values: Readonly<Record<string, unknown>>): number;
    update(table: string, values: Readonly<Record<string, unknown>>, where: Readonly<Record<string, unknown>>): number;
    delete(table: string, where: Readonly<Record<string, unknown>>): number;
}
interface ErasurePreparationReadsCapability {
    find(table: string, where: Readonly<Record<string, unknown>>): readonly Readonly<Record<string, unknown>>[];
}
/** Canonical shape of a typed erasure subject: `{ entity, id }`, identities only. */
export type ErasureSubject = Readonly<{
    entity: string;
    id: string;
}>;
/** Create a closed, inert declaration for a package-owned transaction erasure. */
export declare function erasureDirective(input: unknown): Readonly<ErasureDirective>;
export declare function isErasureDirective(value: unknown): value is ErasureDirective;
/** Declare census inputs without exposing the prepared target manifest to the handler. */
export declare function erasureDirectivePreparation(input: unknown): Readonly<ErasurePreparation>;
export declare function isErasureDirectivePreparation(value: unknown): value is ErasurePreparation;
/** Prepare an exact package-owned manifest from the current transaction snapshot. */
export declare function prepareErasureDirective(db: DbHandle, input: unknown, { excludeActionId }?: {
    excludeActionId?: string | null;
}): Readonly<ErasureDirective>;
/** Apply a validated directive inside an already-open durable transaction. */
export declare function applyErasureDirective(db: DbHandle, directive: ErasureDirective, { scope, actionId, actionContext, prepare, tables, readTables, }: {
    scope: string;
    actionId: string;
    actionContext: unknown;
    prepare?: (context: Readonly<{
        writes: ErasurePreparationWritesCapability;
        reads: ErasurePreparationReadsCapability;
        manifest: Readonly<ErasureDirective>;
        context: Readonly<{
            action: unknown;
            subject: Readonly<{
                owningScope: string;
                id: string;
            }>;
        }>;
    }>) => void | Promise<void>;
    tables?: string[];
    readTables?: string[];
}): Promise<void>;
export {};
