export declare function eventWithHandle(event: any, handle: any): any;
export declare function eventWithParsedHandle(event: any): any;
export declare const NOW: unique symbol;
export declare function preserveEventDataIdentity<T extends object>(value: T): T;
export declare const CURSOR_UPSERT_SQL = "INSERT INTO _Cursor (scope, lastSeq) VALUES (?, ?) ON CONFLICT(scope) DO UPDATE SET lastSeq = ?";
export declare function noAdmission(): Readonly<{
    beforeProjection: () => Promise<boolean>;
    afterProjection: () => Promise<boolean>;
}>;
export declare function noBlobAdapter(): Readonly<{
    adoptInTxn: () => Promise<void>;
}>;
export declare function requireAdmission(granted: unknown): void;
export declare function effectEventsFor(registry: unknown, executeEffectsForEvent: unknown): ((event: unknown, { now, actionId, db }: {
    now: string;
    actionId: string;
    db: unknown;
}) => any) | null;
export interface MutationAdmission {
    beforeProjection: (context: any) => Promise<unknown>;
    afterProjection: (context: any) => Promise<unknown>;
    annotatedMutation?: {
        before: (context: any) => unknown;
        after: (context: any) => Promise<unknown>;
    };
}
/**
 * Observability seam for a post-commit consumer failure. The committed origin
 * is NEVER changed by a consumer throw: the hook is a side-channel so an app
 * can page/metric a broken delivery without a second write path. A hook that
 * itself throws is contained — it must not turn a committed dispatch into a
 * reported failure.
 */
export type PostCommitConsumerErrorHook = (error: unknown, info: {
    phase: 'consumer' | 'durable-delivery' | 'live-delivery';
    actionId?: string;
    consumerIndex?: number;
}) => void;
export declare function reportConsumerError(hook: PostCommitConsumerErrorHook | null, error: unknown, phase: 'consumer' | 'durable-delivery' | 'live-delivery', actionId?: string, consumerIndex?: number): void;
export interface SharedMutationVariantOptions {
    projectionConsumers?: any[];
    admission?: MutationAdmission;
    blobAdapter?: {
        adoptInTxn: (db: unknown, events: unknown[]) => Promise<unknown>;
    };
    effectsRegistry?: unknown;
    executeEffectsForEvent?: unknown;
    postCommitConsumers?: Array<(events: unknown, context: unknown) => Promise<unknown> | unknown>;
    onConsumerError?: PostCommitConsumerErrorHook;
    maxEffectDepth?: number;
}
export interface CompositeJournalConfig {
    plans: ReadonlyMap<string, unknown>;
    /**
     * Entity names whose row changes can revoke or admit OTHER rows (grant
     * dependencies, membership tables — cross-exam 9). A committed change to
     * any of these invalidates every composite that projects them.
     */
    authorizationDependencies?: readonly string[];
}
export interface ApplyInTxnArgs {
    now: string;
    actionId: string;
    nextSeq?: (scope: unknown) => number;
    principal: unknown;
    depth?: number;
    payload?: unknown;
    type?: unknown;
    scope?: unknown;
    privateFact?: unknown;
    claimedBlobs?: unknown;
}
export type CompositeEvidence = {
    before: Map<string, Map<string, Record<string, unknown>>>;
    after: Map<string, Map<string, Record<string, unknown>>>;
};
export declare function runPreProjectionAdmission(admission: MutationAdmission, db: unknown, events: any[], { actionId, type, scope, principal, payload, now }: {
    actionId: string;
    type: unknown;
    scope: unknown;
    principal: unknown;
    payload: unknown;
    now: string;
}): Promise<{} | null>;
export declare function finalizeEvents(events: any[], { now, actionId, nextSeq }: {
    now: string;
    actionId: string;
    nextSeq: (scope: any) => number;
}): any[];
export declare function applyProjectionConsumers(projectionConsumers: any[], db: unknown, finalizedEvents: any[], { type, payload, privateFact, claimedBlobs }: {
    type: unknown;
    payload: unknown;
    privateFact: unknown;
    claimedBlobs: unknown;
}): Promise<void>;
export declare function runPostProjectionAdmission(admission: MutationAdmission, db: unknown, finalizedEvents: any[], { principal, now, payload }: {
    principal: unknown;
    now: string;
    payload: unknown;
}): Promise<void>;
export declare function runInTxnEffects(effectsExecutor: ReturnType<typeof effectEventsFor>, { db, finalizedEvents, now, actionId, principal, depth, maxEffectDepth, recurse }: {
    db: unknown;
    finalizedEvents: any[];
    now: string;
    actionId: string;
    principal: unknown;
    depth: number;
    maxEffectDepth: number;
    recurse: (effectEvents: any[], effectPrincipal: unknown, nextDepth: number) => Promise<void>;
}): Promise<void>;
