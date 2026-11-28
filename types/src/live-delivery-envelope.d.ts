import type { EventIdentityHandle } from './event-handle.js';
import type { EntityRecord } from './field-strategy.js';
import type { TextReducerSeed } from './text-reducer-transport.js';
import type { CollectionChange } from './collection-subscription.js';
export interface LiveEnvelopeEvent {
    type: string;
    scope: string;
    seq: number;
    committedAt: string;
    actionId?: string;
    data?: Record<string, unknown>;
    handle?: EventIdentityHandle;
}
export interface CommittedEventLike {
    seq: number;
    scope: string;
    committedAt: string;
    eventType?: string;
    type?: string;
    actionId?: string;
}
export interface EnvelopeContext {
    entity: EntityRecord & {
        tier?: 'history' | 'live';
    };
    event: CommittedEventLike;
    principal: unknown;
    row: Record<string, unknown> | null | undefined;
    scope: string;
    composite?: boolean;
    document?: unknown;
    readableFields?: ReadonlySet<string>;
}
export type LiveEnvelopeKind = 'event' | 'state' | 'state-invalidate' | 'resync';
export interface LiveEnvelope {
    type: LiveEnvelopeKind;
    entity?: string;
    id?: string;
    seq?: number;
    seqSpan?: [number, number];
    event?: LiveEnvelopeEvent;
    state?: Record<string, unknown>;
    additions?: readonly Record<string, unknown>[];
    removals?: readonly string[];
    reorderings?: readonly {
        id: string;
        from: number;
        to: number;
    }[];
    rows?: readonly Record<string, unknown>[];
    delta?: Record<string, unknown>;
    reducers?: TextReducerSeed[];
    reason?: string;
}
export interface LiveEnvelopeBuilder {
    buildEnvelope(ctx: EnvelopeContext): LiveEnvelope[];
    clear(): void;
}
export declare function createLiveEnvelopeBuilder({ stateful, includeActionId }?: {
    includeActionId?: boolean | undefined;
    stateful?: boolean | undefined;
}): LiveEnvelopeBuilder;
export declare function collectionDeliveryEnvelope(change: CollectionChange, ctx: {
    entityName: string;
    revision: number;
}): LiveEnvelope;
