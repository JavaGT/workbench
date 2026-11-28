import type { DbHandle } from './driver.js';
import { type PrincipalSnapshotDeclaration } from './principal-snapshot-declaration.js';
export interface PrincipalSnapshotRecipient {
    type: string;
    id: string;
}
export interface PrincipalSnapshotTx {
    db: DbHandle;
    invalidate(declaration: PrincipalSnapshotDeclaration, recipient: PrincipalSnapshotRecipient): void;
}
export type PrincipalSnapshotWakeHook = (declaration: PrincipalSnapshotDeclaration, principal: PrincipalSnapshotRecipient) => void;
export interface PrincipalSnapshotTransaction {
    transaction(callback: (tx: PrincipalSnapshotTx) => unknown): Promise<unknown>;
    _registerDeclaration(declaration: PrincipalSnapshotDeclaration): void;
    _setWakeHook(hook: PrincipalSnapshotWakeHook | null): void;
    _registeredDeclarations: Map<string, PrincipalSnapshotDeclaration>;
}
interface PrincipalSnapshotApp {
    db: DbHandle | null | undefined;
    _principalSnapshotTxActive?: boolean | undefined;
    writeQueue: {
        run<T>(fn: () => Promise<T> | T): Promise<T>;
    };
}
export declare function createPrincipalSnapshotTransaction(app: PrincipalSnapshotApp): PrincipalSnapshotTransaction;
export {};
