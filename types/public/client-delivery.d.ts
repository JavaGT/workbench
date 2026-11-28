import type { PrincipalType } from './core-contracts.js';
import type { WorkbenchFailure } from './client-live-channel.js';
import type { ScopeDispatchResult } from './client-scope-store.js';
export interface LiveDeliveryEventEnvelope {
    readonly type: 'event';
    readonly seq: number;
    readonly seqSpan?: readonly [number, number];
    readonly event: {
        readonly type: string;
        readonly data?: unknown;
        readonly actionId?: string;
    };
    readonly delta?: Readonly<Record<string, unknown>>;
}
export interface LiveDeliveryResyncEnvelope {
    readonly type: 'resync';
    readonly seq: number;
    readonly reason: string;
}
/**
 * S3/A7 replacement projection for a live resource. `seq` is the live
 * revision. A live row carries the recipient-projected declared-field view
 * under `state`; a live collection carries its bounded membership replacement
 * (additions/removals/reorderings/rows). An authoritative `state` replaces
 * the client's cached state and reconciles a pending placeholder exactly as a
 * logged `event` does.
 */
export interface LiveDeliveryStateEnvelope {
    readonly type: 'state';
    readonly entity?: string;
    readonly id?: string;
    readonly seq: number;
    readonly seqSpan?: readonly [number, number];
    readonly state?: Readonly<Record<string, unknown>>;
    /** Document-bound annotated-text states carry the authoring checkpoint that
     * validates and installs the matching family in the same delivery turn. */
    readonly authoring?: Readonly<Record<string, unknown>>;
    readonly additions?: readonly Record<string, unknown>[];
    readonly removals?: readonly string[];
    readonly reorderings?: readonly {
        id: string;
        from: number;
        to: number;
    }[];
    readonly rows?: readonly Record<string, unknown>[];
}
/**
 * S3/A7 bounded-overflow / resnapshot-required boundary for a live resource.
 * The client must resnapshot/refresh the resource; it never reconciles a
 * placeholder from the invalidated content. For a bounded collection the
 * truncated membership view may still be carried (informational).
 */
export interface LiveDeliveryStateInvalidateEnvelope {
    readonly type: 'state-invalidate';
    readonly entity?: string;
    readonly id?: string;
    readonly seq: number;
    readonly reason?: string;
    readonly additions?: readonly Record<string, unknown>[];
    readonly removals?: readonly string[];
    readonly reorderings?: readonly {
        id: string;
        from: number;
        to: number;
    }[];
    readonly rows?: readonly Record<string, unknown>[];
}
/**
 * S3/A7 derived/operational notification. This kind is distinct from the
 * authoritative `event`/`state` kinds and is NEVER authoritative: the client
 * must reject it as a domain mutation and never reconcile optimistic state
 * from it.
 */
export interface LiveDeliveryNotificationEnvelope {
    readonly type: 'notification';
    readonly kind: string;
    readonly seq?: number;
}
/** Two-key composite cursor carried by a snapshot-patch envelope. */
export interface LiveDeliveryPatchCursor {
    readonly anchor: number;
    readonly composite: number;
}
export type LiveDeliverySnapshotPatchOperation = {
    readonly op: 'put-keyed';
    readonly path: readonly string[];
    readonly id: string;
    readonly value: Readonly<Record<string, unknown>>;
} | {
    readonly op: 'remove-keyed';
    readonly path: readonly string[];
    readonly id: string;
} | {
    readonly op: 'replace-many';
    readonly path: readonly string[];
    readonly value: readonly Readonly<Record<string, unknown>>[];
} | {
    readonly op: 'replace-one';
    readonly path: readonly string[];
    readonly value: Readonly<Record<string, unknown>> | null;
} | {
    readonly op: 'replace-fields';
    readonly path: readonly string[];
    readonly value: Readonly<Record<string, unknown>>;
} | {
    readonly op: 'replace-value';
    readonly path: readonly string[];
    readonly value: unknown;
};
/**
 * Additive snapshot-patch delta envelope (#122/#156). A patch-capable host
 * answers a `snapshot-patch/v1` capability advertisement with a protocol echo
 * and a fresh `projectionToken`; subsequent catch-up and stream selections may
 * carry patches instead of a full snapshot. A client that never received the
 * echo stays on the legacy snapshot path. `from`/`to` form a composite cursor
 * chain; `seqSpan` mirrors it exactly.
 */
export interface LiveDeliverySnapshotPatchEnvelope {
    readonly type: 'snapshot-patch';
    readonly protocol: 'snapshot-patch/v1';
    readonly declaration: string;
    readonly projectionToken: string;
    readonly from: LiveDeliveryPatchCursor;
    readonly to: LiveDeliveryPatchCursor;
    readonly seqSpan: readonly [LiveDeliveryPatchCursor, LiveDeliveryPatchCursor];
    readonly operations: readonly LiveDeliverySnapshotPatchOperation[];
    readonly actionIds?: readonly string[];
    readonly routedInvisibleActionIds?: readonly string[];
}
export type LiveDeliveryEnvelope = LiveDeliveryEventEnvelope | LiveDeliveryResyncEnvelope | LiveDeliveryStateEnvelope | LiveDeliveryStateInvalidateEnvelope | LiveDeliveryNotificationEnvelope | LiveDeliverySnapshotPatchEnvelope;
export type LiveDeliveryCursor = number | Readonly<{
    anchor: number;
    aggregate: number;
}>;
export type LiveDeliveryBootstrap<Snapshot> = {
    kind: 'snapshot';
    snapshot: Snapshot;
    cursor: LiveDeliveryCursor;
    /**
     * Capability echo (#122 §12): a patch-capable host answers the client's
     * `snapshot-patch/v1` advertisement with this protocol tag and a freshly
     * minted `projectionToken`. Their presence arms delta ingestion; a
     * legacy result omits BOTH and the session stays on the snapshot path.
     */
    protocol?: 'snapshot-patch/v1';
    projectionToken?: string;
} | {
    kind: 'catchup';
    envelopes: readonly LiveDeliveryEnvelope[];
    cursor: LiveDeliveryCursor;
} | {
    kind: 'revoked';
    reason?: unknown;
} | {
    kind: 'retry';
    reason?: LiveRetryReason;
};
/**
 * Additive machine-readable diagnostics on bootstrap-path retries (#815).
 * Opaque to the session runtime: retry behavior is unchanged.
 */
export type LiveRetryReason = 'cursor-moved' | 'fence-mismatch' | 'lease-budget-exhausted' | 'snapshot-contention';
export interface LiveDeliverySubscription {
    close?: () => void;
}
/**
 * A composite action is settled only after its positive receipt fence is
 * covered by an authorized replacement snapshot. This never appears in live
 * envelopes, which remain opaque recipient-safe recovery controls.
 */
export type LiveDeliveryActionReceipt = {
    ok?: true;
    value?: unknown;
    cursor?: number;
    seq?: number;
} | {
    ok?: true;
    value?: unknown;
    actionId: string;
    confirmedThrough: number;
} | {
    ok: false;
    failure?: unknown;
    error?: unknown;
};
export type LiveDeliverySettlement = {
    readonly opId: string;
    wait(options?: {
        signal?: AbortSignal;
    }): Promise<{
        opId: string;
        status: 'reconciled';
    } | {
        opId: string;
        status: 'unavailable' | 'revoked' | 'closed';
    } | {
        opId: string;
        status: 'failed';
        error: unknown;
    } | {
        opId: string;
        status: 'cancelled';
    }>;
};
export type LiveDeliveryDispatchResult = {
    ok: true;
    status: 'committed';
    opId: string;
    settlement: LiveDeliverySettlement;
    value?: unknown;
} | {
    ok: false;
    status: 'failed-rolled-back';
    opId: string;
    settlement: LiveDeliverySettlement;
    failure: WorkbenchFailure;
} | {
    ok: false;
    status: 'outcome-unknown';
    opId: string;
    settlement: LiveDeliverySettlement;
    deliveryError: {
        message: string;
    };
};
export interface LiveDeliverySessionConfig<Snapshot, Payload = unknown> {
    /**
     * Fetch one snapshot or catch-up.
     *
     * `signal` is the current CONNECTION GENERATION's cancellation handle. The
     * session aborts it when that generation is replaced (a reconnect, or the
     * stream closing into one) and when the session is closed, so an
     * implementation must forward it to its request. A bootstrap that ignores it
     * leaves a hung request open after the session that asked for it has gone.
     */
    bootstrap(input: {
        after?: LiveDeliveryCursor;
        mode: 'snapshot' | 'catchup';
        signal?: AbortSignal;
    }): Promise<LiveDeliveryBootstrap<Snapshot>>;
    subscribe(input: {
        after: LiveDeliveryCursor;
        deliver: (envelopes: readonly LiveDeliveryEnvelope[]) => Promise<void>;
        revoke: (reason?: unknown) => void;
        closed: () => void;
    }): Promise<LiveDeliverySubscription>;
    validateSnapshot(snapshot: unknown): Snapshot;
    /**
     * Fold an authoritative full-log `event` onto the snapshot. `state`
     * envelopes are NOT folded — they replace the snapshot wholesale and
     * reconcile pending placeholders exactly as a logged event does;
     * `state-invalidate`/`resync` trigger a resnapshot and `notification`
     * envelopes are never authoritative.
     */
    fold?: (snapshot: Snapshot, envelope: LiveDeliveryEventEnvelope) => Snapshot;
    optimistic?: (snapshot: Snapshot, action: {
        actionId: string;
        type: string;
        payload: Payload;
    }) => Snapshot;
    /** Snapshot-only sessions require `{ actionId, confirmedThrough }` on success. */
    sendAction(action: {
        actionId: string;
        type: string;
        payload: Payload;
    }): Promise<LiveDeliveryActionReceipt | void>;
    sendBatch?(batch: LiveDeliveryBatchEnvelope<Payload>): Promise<LiveDeliveryActionReceipt | void>;
    createActionId?: () => string;
    onRecoveryStart?: () => void;
    /**
     * Delayed-recovery warning: called with `true` once a managed recovery stays
     * unsettled for `recoveryWarningDelayMs`, and with `false` when it settles (or
     * the session closes) before that. Non-terminal — delivery still recovers.
     */
    onRecoveryDelayed?: (delayed: boolean) => void;
    /** Idle window before the first delayed-recovery warning fires; defaults to 5000ms. */
    recoveryWarningDelayMs?: number;
    /**
     * Classifies an action whose committed echo is foldable onto the snapshot.
     * Internal to the annotated-text HTTP skin; hosts never set it.
     */
    isFoldableEcho?: (action: {
        actionId: string;
        type: string;
        payload: Payload;
    }) => boolean;
}
export interface LiveDeliveryBatchAction<Payload = unknown> {
    type: string;
    payload: Payload;
}
export interface LiveDeliveryBatchEnvelope<Payload = unknown> {
    actionId: string;
    actions: readonly LiveDeliveryBatchAction<Payload>[];
}
export interface LiveDeliverySession<Snapshot, Payload = unknown> {
    readonly snapshot: Snapshot | null;
    /**
     * The pre-projection view: the last server-installed snapshot, with no pending
     * operation's optimistic reducer applied.
     *
     * `snapshot` is the MERGED view (confirmed base plus every pending
     * projection) and is what a UI should render. A consumer that must
     * distinguish a CONFIRMED row from a merely PROJECTED one — reconciling an
     * optimistic write, for example — reads this instead, because a projected
     * row is indistinguishable from a confirmed one in the merged view.
     *
     * Both objects are already held in memory; this is a reference, not a copy.
     * It is `null` exactly when `snapshot` is `null`.
     */
    readonly confirmedSnapshot: Snapshot | null;
    readonly cursor: LiveDeliveryCursor;
    /** True only while a patch-capable bootstrap result is installed (response-gated). */
    readonly deltaCapable: boolean;
    /** The ledger handle minted by the last accepted patch-capable bootstrap/patch. */
    readonly projectionToken: string | null;
    readonly status: 'bootstrapping' | 'recovering' | 'catching-up' | 'live' | 'unavailable' | 'revoked';
    /**
     * Last machine-readable reason a bootstrap retry reported (#252), e.g.
     * `lease-budget-exhausted` when every authoring lease is live. Non-null while
     * recovery is held back for that reason (including the terminal `unavailable`
     * state) and null once a replacement snapshot installs and the session is
     * `live`. Additive diagnostics: retry timing is unchanged.
     */
    readonly recoveryReason: LiveRetryReason | null;
    readonly ready: Promise<void>;
    dispatch(type: string, payload: Payload, options?: {
        actionId?: string;
    }): Promise<LiveDeliveryDispatchResult>;
    batch(actions: readonly LiveDeliveryBatchAction<Payload>[]): Promise<LiveDeliveryDispatchResult>;
    retry(opId: string): Promise<LiveDeliveryDispatchResult>;
    reconnect(): Promise<void>;
    operations(): Array<{
        opId: string;
        actionId: string;
        status: 'pending';
        error: unknown;
    }>;
    pendingCount(): number;
    subscribe(listener: (snapshot: Snapshot | null) => void): () => void;
    /**
     * End the session. Aborts the current generation's bootstrap/catch-up
     * request, cancels retry scheduling, settles pending operations and closes the
     * stream, so no background work outlives this call.
     */
    close(): void;
}
export interface LiveDeliveryHistorySession {
    /** Uses the package-owned authenticated session cursor. */
    undo(): Promise<ScopeDispatchResult>;
    redo(): Promise<ScopeDispatchResult>;
}
export interface LiveDeliveryHttpSession<Snapshot, Payload = unknown> extends LiveDeliverySession<Snapshot, Payload> {
    readonly history: LiveDeliveryHistorySession;
}
export declare function createLiveDeliverySession<Snapshot, Payload = unknown>(config: LiveDeliverySessionConfig<Snapshot, Payload>): LiveDeliverySession<Snapshot, Payload>;
export interface LiveDeliveryHttpSessionConfig<Snapshot, Payload = unknown> {
    baseUrl: string;
    scope: string;
    validateSnapshot: (snapshot: unknown) => Snapshot;
    fold?: (snapshot: Snapshot, envelope: LiveDeliveryEventEnvelope) => Snapshot;
    optimistic?: (snapshot: Snapshot, action: {
        actionId: string;
        type: string;
        payload: Payload;
    }) => Snapshot;
    /** Override the package-owned POST /workbench/actions transport. */
    sendAction?: LiveDeliverySessionConfig<Snapshot, Payload>['sendAction'];
    sendBatch?: LiveDeliverySessionConfig<Snapshot, Payload>['sendBatch'];
    /** Absolute action endpoint; defaults to /workbench/actions on this origin. */
    actionUrl?: string;
    /** Binds ordinary actions and one-step history moves to one durable session cursor. */
    historySession: string;
    fetchImpl?: typeof globalThis.fetch;
    eventSourceFactory?: (url: string, options: EventSourceInit) => EventSource;
    createActionId?: () => string;
    onRecoveryStart?: () => void;
    /** See {@link LiveDeliverySessionConfig.onRecoveryDelayed}. */
    onRecoveryDelayed?: (delayed: boolean) => void;
    /**
     * Classifies an action whose commit must be serialized ahead of later sends
     * (and whose echo is foldable). Returning `true` chains the send behind any
     * in-flight foldable send, so two dependent text edits never race. Hosts
     * that never dispatch foldable text actions leave this unset.
     */
    serializeAction?: (action: {
        actionId: string;
        type: string;
        payload: Payload;
    }) => boolean;
    /** Package-owned entity identity used to derive a server-side scope. */
    requestIdentity?: Readonly<Record<string, string>> | null;
}
export declare function createLiveDeliveryHttpSession<Snapshot, Payload = unknown>(config: LiveDeliveryHttpSessionConfig<Snapshot, Payload>): LiveDeliveryHttpSession<Snapshot, Payload>;
export interface PrincipalSnapshotHttpSession<Snapshot> {
    readonly snapshot: Snapshot | null;
    readonly status: 'bootstrapping' | 'recovering' | 'catching-up' | 'live' | 'unavailable' | 'revoked';
    readonly ready: Promise<void>;
    subscribe(listener: (snapshot: Snapshot | null) => void): () => void;
    reconnect(): Promise<void>;
    close(): void;
}
export interface PrincipalSnapshotHttpSessionConfig<Snapshot> {
    baseUrl: string;
    declaration: string;
    principal: Readonly<{
        type: Exclude<PrincipalType, 'anonymous'>;
        id: string;
    }>;
    validateSnapshot(snapshot: unknown): Snapshot;
    fetchImpl?: typeof globalThis.fetch;
    eventSourceFactory?: (url: string, options: EventSourceInit) => EventSource;
}
export declare function createPrincipalSnapshotHttpSession<Snapshot>(config: PrincipalSnapshotHttpSessionConfig<Snapshot>): PrincipalSnapshotHttpSession<Snapshot>;
