import { type PrincipalSnapshotDeclaration } from './principal-snapshot-declaration.js';
import type { DbHandle } from './driver.js';
export declare function isPrincipalSnapshotScope(scope: unknown): boolean;
export declare function validatePrincipalSnapshotDeclarations(declarations: PrincipalSnapshotDeclaration[] | undefined, schema: {
    tables: {
        name: string;
        columns: {
            name: string;
        }[];
    }[];
} | null | undefined): void;
export interface PrincipalSnapshotPrincipal {
    type: string;
    id: string;
}
export type PrincipalSnapshotAccessTrigger = 'bootstrap' | 'catchup' | 'subscribe' | 'resync';
export interface PrincipalSnapshotAccessInput {
    declaration: PrincipalSnapshotDeclaration;
    principal: PrincipalSnapshotPrincipal;
    trigger: PrincipalSnapshotAccessTrigger;
}
/**
 * The package-owned reauthorization seam for principal snapshots. Admission on
 * declaration grammar alone (name + principal type + id) is a scope-level gate;
 * the host's own authorization/membership state lives HERE. The delivery
 * invokes the authorizer BEFORE every recipient projection: bootstrap,
 * catch-up, subscription admission, and each replacement/resync drain. A denial
 * fails closed — the request/subscription is revoked and no replacement
 * projection is ever delivered to the denied principal. An authorizer error or
 * a non-true result is a denial, never an admit. With NO authorizer supplied,
 * every access is denied (fail closed): a deployment that attaches principal
 * snapshots MUST declare one. Scope supplies a membership-aware
 * implementation.
 */
export type PrincipalSnapshotAuthorize = (input: PrincipalSnapshotAccessInput) => boolean | Promise<boolean>;
export type PrincipalSnapshotOutput = Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>;
export interface PrincipalSnapshotResyncEnvelope {
    type: 'resync';
    seq: number;
    reason: string;
}
export interface PrincipalSnapshotSnapshotResult {
    kind: 'snapshot';
    snapshot: PrincipalSnapshotOutput;
    cursor: number;
}
export interface PrincipalSnapshotRetryResult {
    kind: 'retry';
}
export interface PrincipalSnapshotRevokedResult {
    kind: 'revoked';
}
export interface PrincipalSnapshotCatchupResult {
    kind: 'catchup';
    envelopes: readonly PrincipalSnapshotResyncEnvelope[];
    cursor: number;
}
export type PrincipalSnapshotBootstrapResult = PrincipalSnapshotSnapshotResult | PrincipalSnapshotRetryResult | PrincipalSnapshotRevokedResult;
export type PrincipalSnapshotSubscribeResult = PrincipalSnapshotCatchupResult | PrincipalSnapshotSnapshotResult | PrincipalSnapshotRetryResult | PrincipalSnapshotRevokedResult;
export interface PrincipalSnapshotSubscribeInput {
    principal: PrincipalSnapshotPrincipal | null | undefined;
    scope: string;
    after: number;
    signal?: AbortSignal | null;
    deliver(envelopes: readonly PrincipalSnapshotResyncEnvelope[]): Promise<void> | void;
    revoke?: (() => void) | null;
}
export interface PrincipalSnapshotActivation {
    activate(): Promise<number | undefined>;
}
export interface PrincipalSnapshotDelivery {
    bootstrap(options: {
        principal: PrincipalSnapshotPrincipal | null | undefined;
        scope: string;
    }): Promise<PrincipalSnapshotBootstrapResult>;
    catchup(options: {
        principal: PrincipalSnapshotPrincipal | null | undefined;
        scope: string;
        after: number;
    }): Promise<PrincipalSnapshotSubscribeResult>;
    subscribe(options: PrincipalSnapshotSubscribeInput): Promise<PrincipalSnapshotActivation>;
    wake(declaration: PrincipalSnapshotDeclaration | string, principal: PrincipalSnapshotPrincipal): void;
    close(): void;
}
export declare function createPrincipalSnapshotDelivery({ db, declarations, authorize }: {
    db: DbHandle | null | undefined;
    declarations?: readonly PrincipalSnapshotDeclaration[] | null;
    authorize?: PrincipalSnapshotAuthorize | null;
}): PrincipalSnapshotDelivery;
