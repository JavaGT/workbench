import type { DbHandle } from './driver.js';
export interface DurableEffectDeclaration {
    durable: string;
    with?: ((ctx: {
        delta: Record<string, unknown>;
        origin: {
            id?: string;
        };
    }) => Record<string, unknown>) | Record<string, unknown>;
}
export interface DurableEffectEntry {
    sourceEntity: string;
    effect: DurableEffectDeclaration;
}
interface DurableEffectEntityRecord {
    name: string;
    effects?: unknown;
    tier?: string;
}
interface DurableEventLike {
    type: string;
    scope: string;
    seq: number;
    actionId: string;
    committedAt: string;
    data?: Record<string, unknown> | null;
}
interface Jobs {
    enqueue(job: {
        id: string;
        kind: string;
        payload: unknown;
    }): unknown | Promise<unknown>;
}
export declare function buildDurableEffectsRegistry(entities: readonly DurableEffectEntityRecord[] | null | undefined): Map<string, DurableEffectEntry[]>;
export declare function durableJobId(ev: DurableEventLike, kind: string): string;
export declare function createDurableEffectsConsumer({ durableEffectsRegistry, jobs }: {
    durableEffectsRegistry: Map<string, DurableEffectEntry[]> | null | undefined;
    jobs: Jobs | null | undefined;
}): ((events: readonly DurableEventLike[], context: {
    db: DbHandle;
}) => Promise<void>) | null;
export declare function reconcileDurableEffects(db: DbHandle, { durableEffectsRegistry, jobs }: {
    durableEffectsRegistry: Map<string, DurableEffectEntry[]> | null | undefined;
    jobs: Jobs | null | undefined;
}): Promise<{
    enqueued: number;
}>;
export {};
