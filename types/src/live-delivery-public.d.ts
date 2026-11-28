import type { LiveDeliveryCore } from './live-delivery-core.js';
import type { AnchorPatchPlan } from './composite-patch-plan.js';
import type { SNAPSHOT_PATCH_CAPABILITY } from './composite-patch-delivery.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
import type { PrincipalSnapshotAuthorize } from './principal-snapshot-delivery.js';
import type { Principal } from './principal.js';
import type { FrameworkLog } from './log.js';
import type { LiveDatabase, LiveEntityRecord, MayVerb, FieldDescriptor } from './live-fanout.js';
import type { CompiledSubscriptionRule, SubscriptionRule } from './subscription-rule.js';
export interface LiveCommittedEvent extends Record<string, unknown> {
    scope?: string;
    eventType?: string;
    type?: string;
    data?: Record<string, unknown>;
    seq?: number;
    actionId?: string;
    committedAt?: string;
}
export interface SnapshotEntry {
    kind?: string;
    entity?: LiveEntityRecord;
    selected?: readonly string[];
    fields?: readonly string[];
    nested?: SnapshotBranch | null;
    [key: string]: unknown;
}
export interface SnapshotBranch {
    entries: ReadonlyArray<SnapshotEntry>;
}
export interface SnapshotTombstone {
    entity?: LiveEntityRecord;
    terminalScope?: LiveEntityRecord | null;
    target?: LiveEntityRecord;
    [key: string]: unknown;
}
export interface SnapshotDeclaration {
    anchor: LiveEntityRecord;
    output: SnapshotBranch;
    tombstone?: SnapshotTombstone | null;
    tombstones?: readonly SnapshotTombstone[];
    [key: string]: unknown;
}
export type CompiledSnapshots = Map<string, SnapshotDeclaration> & {
    requiredEntities?: Set<string>;
};
export interface SnapshotResyncRelevance {
    relevantFields: Map<string, Set<string>>;
    alwaysRelevant: Set<string>;
}
export interface AnnotatedTextDocument {
    scope: string;
    entity: LiveEntityRecord;
    documentId: string;
    fieldName: string;
    descriptor: FieldDescriptor | null | undefined;
    clientNonce?: string | null;
    row?: unknown;
}
export type PublicCursor = number | Readonly<{
    anchor: number;
    aggregate: number;
}> | Readonly<{
    anchor: number;
    composite: number;
}>;
export type PublicBootstrapResult = {
    kind: 'snapshot';
    snapshot: unknown;
    cursor: PublicCursor;
    authoring?: unknown;
    projectionToken?: string;
    protocol?: typeof SNAPSHOT_PATCH_CAPABILITY;
} | {
    kind: 'revoked';
} | {
    kind: 'retry';
    reason?: PublicBootstrapRetryReason;
};
export type PublicCatchupResult = {
    kind: 'catchup';
    envelopes: unknown[];
    cursor: PublicCursor;
} | {
    kind: 'revoked';
} | {
    kind: 'snapshot';
    snapshot: unknown;
    cursor: PublicCursor;
    authoring?: unknown;
} | {
    kind: 'retry';
    reason?: PublicBootstrapRetryReason;
};
export type PublicBootstrapRetryReason = 'cursor-moved' | 'fence-mismatch' | 'lease-budget-exhausted' | 'snapshot-contention';
export interface PublicActivation {
    activate(): Promise<PublicCursor | undefined>;
}
export interface PublicSubscribeInput {
    principal: Principal;
    scope: string;
    after?: PublicCursor;
    signal: AbortSignal;
    deliver: (batch: readonly unknown[]) => void | Promise<void>;
    revoke?: () => void;
    document?: AnnotatedTextDocument | null;
    paused?: boolean;
    rule?: SubscriptionRule | CompiledSubscriptionRule;
    capabilities?: readonly string[];
    /** Opaque projection-token ledger handle from a previous bootstrap/patch. */
    projectionToken?: string;
}
export interface OwnedLiveDelivery {
    resolveAnnotatedTextDocument(identity: {
        entity: string;
        field: string;
        documentId: string;
    }): AnnotatedTextDocument | null;
    authorizeAnnotatedTextDocument(document: AnnotatedTextDocument, principal: Principal): Promise<Record<string, unknown> | null>;
    subscribe(input: PublicSubscribeInput): Promise<PublicActivation>;
    bootstrap(input: {
        principal: Principal;
        scope: string;
        document?: AnnotatedTextDocument | null;
        capabilities?: readonly string[];
    }): Promise<PublicBootstrapResult>;
    catchup(input: {
        principal: Principal;
        scope: string;
        after?: PublicCursor;
        document?: AnnotatedTextDocument | null;
        capabilities?: readonly string[];
        projectionToken?: string;
    }): Promise<PublicCatchupResult>;
    wake(scope: string): void;
    acknowledgeAuthoringSnapshot(input: {
        document: AnnotatedTextDocument;
        principal: Principal;
        stream: string;
        lease: string;
        snapshot: string;
    }): Promise<{
        acknowledgedThrough: number;
    } | null>;
}
export interface OwnedLiveDeliveryOptions {
    db: LiveDatabase;
    entities: Map<string, LiveEntityRecord> | ((name: string) => LiveEntityRecord | undefined);
    mayVerb: MayVerb;
    authorization?: AuthorizationAdapter | null;
    snapshots?: unknown;
    principalSnapshots?: unknown;
    principalSnapshotAuthorize?: PrincipalSnapshotAuthorize | null;
    schema?: unknown;
    log?: FrameworkLog | null;
    maxCatchupEvents?: number;
    includeActionId?: boolean;
}
export declare function createOwnedLiveDelivery({ db, entities, mayVerb, authorization, snapshots, principalSnapshots, principalSnapshotAuthorize, schema, log, maxCatchupEvents, includeActionId }: OwnedLiveDeliveryOptions): {
    delivery: OwnedLiveDelivery;
    consumer: (events: readonly LiveCommittedEvent[]) => Promise<void>;
    close: () => void;
    core: LiveDeliveryCore;
    patchPlans: ReadonlyMap<string, AnchorPatchPlan>;
};
/**
 * Build the per-anchor resync-relevance map for a compiled snapshot set: which
 * member entities appear in the composite output and which of their fields the
 * output reads. The composite resync gate uses this so member events that touch
 * no selected field (e.g. annotated-text body edits) do not force a full
 * composite snapshot re-bootstrap.
 */
export declare function buildSnapshotResyncRelevance(composites: CompiledSnapshots): Map<string, Readonly<SnapshotResyncRelevance>>;
/**
 * Decide whether a committed event can change a composite's output. Anchor and
 * tombstone identity events always resync; member create/remove resync when the
 * member appears in the output; member update/native events resync only when
 * they touch a field the output reads.
 */
export declare function snapshotEventTouchesComposite(relevance: Map<string, Readonly<SnapshotResyncRelevance>>, declaration: SnapshotDeclaration, event: LiveCommittedEvent): boolean;
/**
 * Direct transport-neutral delivery factory.
 *
 * This is for hosts that already own their entity registry and authorization
 * kernel. Workbench applications should use app.attachLiveDelivery() instead,
 * so the package binds delivery to the application's own authority.
 */
export declare function createLiveDelivery(options: OwnedLiveDeliveryOptions): OwnedLiveDelivery;
