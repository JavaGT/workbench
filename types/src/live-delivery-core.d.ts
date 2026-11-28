import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { ScopeHandle } from './scope-handle.js';
import type { Principal } from './principal.js';
import type { FrameworkLog } from './log.js';
import type { LiveDatabase, LiveEntityRecord, MayVerb, RevocationListener, RevocationResourceScope } from './live-fanout.js';
import type { CompiledSubscriptionRule, SubscriptionRule } from './subscription-rule.js';
export interface CoreProjectContext {
    readonly entity: LiveEntityRecord;
    readonly event: Readonly<Record<string, unknown>>;
    readonly principal: Principal;
    readonly row: Record<string, unknown> | null | undefined;
    readonly scope: string;
    readonly document: unknown;
}
export interface LiveDeliveryCoreOptions {
    db: LiveDatabase;
    entities: Map<string, LiveEntityRecord> | ((name: string) => LiveEntityRecord | undefined);
    mayVerb: MayVerb | null;
    authorization?: AuthorizationAdapter | null;
    projectRecipient: (ctx: CoreProjectContext) => unknown | Promise<unknown>;
    createProjectRecipient?: () => (ctx: CoreProjectContext) => unknown | Promise<unknown>;
    scopeVisible?: (ctx: {
        entity: LiveEntityRecord;
        principal: Principal;
        scope: ScopeHandle;
    }) => boolean;
    log?: FrameworkLog | null;
}
export interface CoreSubscribeInput {
    principal: Principal;
    scope: string;
    after?: number;
    signal?: AbortSignal;
    deliver: (batch: unknown[]) => unknown | Promise<unknown>;
    revoke?: (() => void) | null;
    paused?: boolean;
    allowTerminal?: boolean;
    document?: unknown;
    rule?: SubscriptionRule | CompiledSubscriptionRule;
}
export interface CoreActivation {
    activate(): Promise<number | undefined>;
    unsubscribe?(): void;
}
export type CoreBootstrapResult = {
    kind: 'snapshot';
    snapshot: unknown;
    cursor: number;
} | {
    kind: 'revoked';
};
export type CoreCatchupResult = {
    kind: 'catchup';
    envelopes: unknown[];
    cursor: number | undefined;
} | {
    kind: 'revoked';
};
export interface LiveDeliveryCore {
    bootstrap(input: {
        principal: Principal;
        scope: string;
        snapshot: (ctx: {
            principal: Principal;
            scope: string;
        }) => unknown | Promise<unknown>;
    }): Promise<CoreBootstrapResult>;
    catchup(input: {
        principal: Principal;
        scope: string;
        after?: number;
        document?: unknown;
    }): Promise<CoreCatchupResult>;
    subscribe(input: CoreSubscribeInput): Promise<CoreActivation | undefined>;
    wake(scope: string): void;
    resync(scope: string, envelope: unknown): void;
    resyncScope(scope: string, envelope: unknown | ((scope: string) => unknown)): void;
    resyncEntity(entityName: string, envelopeForScope: (scope: string) => unknown, filter?: (scope: string) => boolean): void;
    onRevocation(listener: RevocationListener): () => void;
    revoke(principal: Principal, resourceScope: RevocationResourceScope): void;
    close(): void;
    snapshot(input: {
        principal: Principal;
        scope: string;
    }): Record<string, unknown>;
    exceedsCatchupLimit(scope: string, after: number, limit: number): boolean;
}
export type LiveScope = Readonly<{
    kind: 'resource';
    entity: LiveEntityRecord;
    handle: ScopeHandle;
}> | Readonly<{
    kind: 'collection';
    entity: LiveEntityRecord;
}>;
export declare function classifyLiveScope(scope: string, resolveEntity: (name: string) => LiveEntityRecord | undefined | null): LiveScope | null;
export declare function createLiveDeliveryCore({ db, entities, mayVerb, authorization, projectRecipient, createProjectRecipient, scopeVisible, log }: LiveDeliveryCoreOptions): LiveDeliveryCore;
