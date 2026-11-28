import type { LiveEntityRecord } from './live-fanout.js';
export type SubscriptionFilterOperator = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'isNull';
export interface SubscriptionFilter {
    field: string;
    op?: SubscriptionFilterOperator;
    value?: unknown;
}
export interface SubscriptionSort {
    field: string;
    direction?: 'asc' | 'desc';
}
export interface BoundedResultPolicy {
    limit: number;
    overflowMarker?: unknown;
}
export interface SubscriptionRule {
    resourceKind: string;
    parent?: SubscriptionFilter;
    anchor?: SubscriptionFilter;
    filters?: SubscriptionFilter[];
    select?: string[] | {
        fields: string[];
    };
    sort?: SubscriptionSort[];
    boundedResultPolicy: BoundedResultPolicy;
}
export interface CompiledSubscriptionRule {
    readonly resourceKind: string;
    readonly sql: string;
    readonly params: Readonly<Record<string, unknown>>;
    readonly select: readonly string[];
    readonly sort: readonly SubscriptionSort[];
    readonly boundedResultPolicy: Readonly<BoundedResultPolicy>;
}
export declare function compileSubscriptionRule(input: unknown, entity: LiveEntityRecord): CompiledSubscriptionRule;
