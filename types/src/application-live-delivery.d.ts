import type { IncomingMessage } from 'node:http';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { PrincipalSnapshotAuthorize } from './principal-snapshot-delivery.js';
import { type Principal } from './principal.js';
import type { FrameworkLog } from './log.js';
import type { LiveDatabase, LiveEntityRecord } from './live-fanout.js';
export interface ApplicationLiveDeliveryOptions {
    principalOf: (request: IncomingMessage) => Principal | Promise<Principal>;
    path?: string;
    maxSubscriptions?: number;
    snapshots?: readonly unknown[];
    principalSnapshots?: readonly unknown[];
    principalSnapshotAuthorize?: PrincipalSnapshotAuthorize | null;
    maxCatchupEvents?: number;
    authorization?: AuthorizationAdapter;
    /**
     * Entity names whose row changes can revoke or admit other rows (membership
     * tables, grant dependencies). Changes to these invalidate composite
     * projections that reference them (cross-exam 9).
     */
    authorizationDependencies?: readonly string[];
}
interface ApplicationLiveApp {
    _startPromise?: unknown;
    _startupMode?: string;
    _transportAttached?: boolean;
    _applicationLiveDelivery?: unknown;
    _compositeJournalPlans?: ReadonlyMap<string, unknown> | null;
    _compositeAuthorizationDependencies?: readonly string[] | null;
    ready?: Promise<unknown> | null;
    db?: LiveDatabase | null;
    schema?: unknown;
    entities: Map<string, LiveEntityRecord>;
    entity: (declaration: unknown) => LiveEntityRecord;
    log: FrameworkLog;
    _principalSnapshotRuntime: {
        _registerDeclaration(declaration: unknown): void;
        _setWakeHook(hook: (declaration: {
            name?: string;
        }, principal: Principal) => void): void;
    };
    onShutdown(name: string, hook: () => void | Promise<void>, options?: {
        timeoutMs?: number;
    }): void;
}
export declare function attachApplicationLiveDelivery(app: ApplicationLiveApp, { principalOf, path, maxSubscriptions, snapshots, principalSnapshots, principalSnapshotAuthorize, maxCatchupEvents, authorization, authorizationDependencies, }: ApplicationLiveDeliveryOptions): ApplicationLiveApp;
export {};
