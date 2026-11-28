import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { Principal } from './principal.js';
import type { LiveDatabase, LiveEntityRecord, MayVerb } from './live-fanout.js';
import type { CompiledSubscriptionRule, SubscriptionRule } from './subscription-rule.js';
export declare class CollectionSubscriptionBackpressureError extends Error {
    constructor(message: string);
}
export interface CollectionChange {
    readonly type: 'collection';
    readonly additions: readonly Record<string, unknown>[];
    readonly removals: readonly string[];
    readonly reorderings: readonly {
        id: string;
        from: number;
        to: number;
    }[];
    readonly rows: readonly Record<string, unknown>[];
    readonly overflow: unknown | null;
}
export interface CollectionSubscription {
    refresh(): Promise<CollectionChange | null>;
    notify(): Promise<void>;
    close(): void;
    readonly pendingDeliveries: number;
}
export interface CollectionSubscriptionOptions {
    db: LiveDatabase;
    entity: LiveEntityRecord;
    principal: Principal;
    rule: SubscriptionRule | CompiledSubscriptionRule;
    mayVerb: MayVerb;
    authorization?: AuthorizationAdapter | null;
    deliver(change: CollectionChange): unknown | Promise<unknown>;
    maxPendingDeliveries?: number;
}
export declare function createCollectionSubscription({ db, entity, principal, rule, mayVerb, authorization, deliver, maxPendingDeliveries }: CollectionSubscriptionOptions): CollectionSubscription;
export declare function createCollectionSubscriptionRegistry(maxSubscriptionsPerConnection?: number): {
    add(connection: object, subscription: CollectionSubscription): void;
    remove(connection: object, subscription: CollectionSubscription): void;
    count(connection: object): number;
};
