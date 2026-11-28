import type { AnnotatedTextOperationHandle } from './annotated-text-contracts.js';
export interface WorkbenchStatement {
    run(...params: unknown[]): {
        changes: number | bigint;
    };
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
}
export interface WorkbenchDatabase {
    prepare(sql: string): WorkbenchStatement;
    exec(sql: string): void;
    txn?<T>(fn: () => Promise<T>): Promise<T>;
    begin?(): void;
    commit?(): void;
    rollback?(): void;
    upsert?(options: {
        table: string;
        keyColumns: string[];
        columns?: string[];
        values: Record<string, unknown>;
    }): void;
}
export interface OwnedResources {
    purgeProject(projectId: string): Readonly<Record<string, Readonly<Record<string, number>>>>;
}
export type PrincipalType = 'user' | 'link' | 'system' | 'apiKey' | 'anonymous';
export type PrincipalStatus = 'active' | 'disabled' | 'expired' | 'revoked';
export interface Principal {
    readonly type: PrincipalType;
    readonly id: string | null;
    readonly attributes: Readonly<Record<string, unknown>>;
    readonly status: PrincipalStatus;
}
export type FailureCategory = 'invalid-input' | 'denied' | 'unknown-action' | 'not-found' | 'not-acceptable' | 'conflict' | 'internal';
export interface WorkbenchFailure {
    readonly category: FailureCategory;
    readonly message: string;
    readonly details?: Readonly<Record<string, unknown>>;
}
export interface FailureOutcome {
    readonly ok: false;
    readonly failure: WorkbenchFailure;
}
/** Opaque compiled-entity handle for runtime-loose slots; any entity fits. */
export interface AnyWorkbenchEntity {
    readonly name: string;
    readonly [member: string]: unknown;
}
export interface CommittedEvent<Data = unknown> {
    readonly type: string;
    readonly scope: string;
    readonly seq: number;
    readonly actionId: string;
    readonly committedAt: string;
    readonly data: Data;
}
export type ClaimedBlobRef = Readonly<{
    blobId: string & {
        readonly __brand: 'ClaimedBlobId';
    };
}>;
export type DeclaredClaimedBlob = Readonly<{
    blobId: ClaimedBlobRef['blobId'];
    resourceId: string;
    sha256: string;
    md5: string;
    byteLength: number;
    mediaType: string | null;
}>;
export type DeclaredClaimedBlobs = Readonly<Record<string, DeclaredClaimedBlob>>;
export type DeclaredBlobField = Readonly<{
    actionName: string;
    field: string;
    resourceField: string;
    purgeActionName?: string;
    /** The resource generation that owns these bytes (S6 #4); required. */
    owningResource: string;
    /** What erasure does with the bytes when the owning generation is removed; required. */
    erasureCategory: 'deletable' | 'retained' | 'derived';
    /** Explicit ownership model; defaults to exclusive. Hash equality never implies sharing (#7). */
    ownership?: 'exclusive' | 'shared';
    /** Lifecycle stage the reference must reach before the bytes are reapable; defaults to finalize. */
    lifecycle?: 'pending' | 'adopt' | 'finalize';
    /** Package-written paths beneath the owning event's data; handlers must leave each leaf absent. */
    canonicalEventMetadata?: Readonly<{
        byteLength?: readonly string[];
        mediaType?: readonly string[];
    }>;
}>;
export type BlobLifecycleOptions = Readonly<{
    fields: readonly DeclaredBlobField[];
    pendingTtlMs: number;
    adoptedRecoveryTtlMs: number;
}>;
export type OperationalConsumerName = string & {
    readonly __brand: 'OperationalConsumerName';
};
export type OperationalDeclarationVersion = string & {
    readonly __brand: 'OperationalDeclarationVersion';
};
export type OperationalIdempotencyKey = string & {
    readonly __brand: 'OperationalIdempotencyKey';
};
export type OperationalCommittedMetadata = Readonly<{
    committedEventId: string;
    actionId: string;
    scopeId: string;
    eventType: string;
    committedAt: string;
}>;
export type OperationalEventSpec<TFields extends object, TPayload> = Readonly<{
    eventType: string;
    fields: readonly (keyof TFields)[];
    project(fields: Readonly<TFields>, metadata: OperationalCommittedMetadata): TPayload;
}>;
export type OperationalDelivery<TPayload> = Readonly<{
    metadata: OperationalCommittedMetadata;
    payload: TPayload;
    idempotencyKey: OperationalIdempotencyKey;
}>;
export type OperationalRetryReason = 'canonical-unavailable' | 'invalid-event' | 'invariant-violation' | 'consumer-error' | 'retry';
export type OperationalRetry = Readonly<{
    kind: 'retry';
    afterMs: number;
    code?: OperationalRetryReason;
}> | Readonly<{
    kind: 'terminal';
    code: string;
    detail: string;
}>;
export type OperationalEffectResult = Readonly<{
    kind: 'ack';
}> | OperationalRetry;
export type OperationalConsumer<TPayload, TFields extends object = object> = Readonly<{
    name: OperationalConsumerName;
    declarationVersion: OperationalDeclarationVersion;
    projectionId: string;
    effectId: string;
    event: OperationalEventSpec<TFields, TPayload>;
    idempotencyKey(delivery: Readonly<Omit<OperationalDelivery<TPayload>, 'idempotencyKey'>>): OperationalIdempotencyKey;
    handle(delivery: OperationalDelivery<TPayload>): Promise<OperationalEffectResult>;
}>;
export interface OrdinaryRegisteredProjection {
    readonly eventTypes: readonly string[];
    readonly privateFact?: never;
    apply(event: CommittedEvent, db: WorkbenchDatabase, context?: Readonly<{
        claimedBlobs?: DeclaredClaimedBlobs;
    }>): void;
}
export interface PrivateFactRegisteredProjection<PrivateFact = {
    readonly before: unknown;
    readonly after: unknown;
}> {
    readonly eventTypes: readonly string[];
    readonly privateFact: true;
    apply(event: CommittedEvent, db: WorkbenchDatabase, context: Readonly<{
        privateFact: PrivateFact;
        claimedBlobs?: DeclaredClaimedBlobs;
    }>): void;
}
export type RegisteredProjection = OrdinaryRegisteredProjection | PrivateFactRegisteredProjection;
export interface ErasureEventTargetV1 {
    readonly scope: string;
    readonly seq: number;
    readonly actionId: string;
    readonly eventType: string;
    readonly committedAt: string;
    readonly eventDataDigest: string;
}
export interface ErasureActionTargetV1 {
    readonly scope: string;
    readonly actionId: string;
    readonly historyOrder: number;
    readonly committedAt: string;
    readonly receiptDigest: string;
    readonly events: readonly ErasureEventTargetV1[];
}
export interface ErasureCensusRuleV1 {
    readonly kind: 'action' | 'event';
    readonly type: string;
    readonly disposition: 'target' | 'retain';
    readonly identityPointers: readonly string[];
}
export interface ErasureDirectiveV1 {
    readonly kind: 'workbench.erasure';
    readonly version: 1;
    readonly owningScope: string;
    readonly subject: string;
    readonly actions: readonly ErasureActionTargetV1[];
    readonly census: {
        readonly version: 1;
        readonly rules: readonly ErasureCensusRuleV1[];
    };
}
export interface ErasureDirectivePreparationV1 {
    readonly kind: 'workbench.erasure.preparation';
    readonly version: 1;
    readonly owningScope: string;
    readonly subject: string;
    readonly census: ErasureDirectiveV1['census'];
}
export interface ErasurePreparationWrites {
    insert(table: string, values: Readonly<Record<string, unknown>>): number | bigint;
    update(table: string, values: Readonly<Record<string, unknown>>, where: Readonly<Record<string, unknown>>): number | bigint;
    delete(table: string, where: Readonly<Record<string, unknown>>): number | bigint;
}
export interface ErasurePreparationReads {
    /** Read matching rows using an AND of bound equality filters. */
    find(table: string, where: Readonly<Record<string, unknown>>): readonly Readonly<Record<string, unknown>>[];
}
export interface ErasurePreparationContext<Payload = Record<string, unknown>> {
    readonly action: Readonly<{
        readonly id: string;
        readonly type: string;
        readonly scope: string;
        readonly operation: 'erasure';
        /** Canonical origin transaction commit timestamp, captured once for this dispatch. */
        readonly committedAt: string;
        readonly payload: Payload;
        readonly principal: Pick<Principal, 'type' | 'id'>;
    }>;
    readonly subject: Readonly<{
        readonly owningScope: string;
        readonly id: string;
    }>;
}
export interface ProtectedArtefactStore {
    /** Insert a row into a declared application-owned protected table, atomically with this action's commit. */
    write(table: string, values: Readonly<Record<string, unknown>>): number | bigint;
    /** Permanently delete rows from a declared protected table by equality predicate, atomically with this action's commit. */
    erase(table: string, where: Readonly<Record<string, unknown>>): number | bigint;
}
export interface RegisteredActionCommit {
    readonly events: readonly Readonly<{
        type: string;
        scope: string;
        data: unknown;
    }>[];
    /** One descriptor for the action's declared annotated-text operation. */
    readonly annotatedText?: readonly unknown[];
    /** Application-side before/after fact committed with the document operation. */
    readonly applicationTransition?: Readonly<{
        before: unknown;
        after: unknown;
    }>;
    readonly directive?: ErasureDirectiveV1 | ErasureDirectivePreparationV1;
    /**
     * The non-sensitive action identity stored as the receipt's canonical
     * `actionData` instead of the request payload. REQUIRED for an action that
     * declares `protectedArtefacts`: the request payload may carry protected
     * payloads and must never become canonical history.
     */
    readonly canonicalPayload?: unknown;
    readonly privateFact?: {
        readonly before: unknown;
        readonly after: unknown;
    };
    readonly effects?: readonly PostCommitEffectDeclaration[];
}
export interface PostCommitEffectDeclaration {
    readonly file: string;
    readonly operation: string;
    readonly key?: string;
    readonly verification: string;
    readonly payload?: unknown;
}
export interface RegisteredAction<Payload = Record<string, unknown>, Projection extends RegisteredProjection = OrdinaryRegisteredProjection> {
    readonly type: string;
    authorize(context: {
        type: string;
        payload: Payload;
        principal: Principal;
        db: WorkbenchDatabase;
    }): boolean | Promise<boolean>;
    handler(context: {
        readonly actionId: string;
        payload: Payload;
        principal: Principal;
        db: WorkbenchDatabase;
        now: string;
        /** Exact caller-selected owning scope for this dispatch. */
        readonly scope: string;
        /** Package-attested staged-blob identity and metadata; transaction-bound and never serialized. */
        readonly claimedBlobs?: DeclaredClaimedBlobs;
        /**
         * Transaction-bound write/erase authority over exactly the application-owned
         * tables declared in `protectedArtefacts`. Present only when that declaration
         * exists; the capability closes when the handler returns and its writes roll
         * back with the action on any failure.
         */
        readonly protectedArtefact?: ProtectedArtefactStore;
        /** Host-executed project purge authority; present only for opted-in actions and only in a transaction. */
        readonly ownedResources?: OwnedResources;
        /** Present only for a Workbench-owned inverse/redo dispatch; never serialized. */
        readonly history?: Readonly<{
            readonly operation: 'undo' | 'redo';
            readonly input: unknown;
        }>;
    }): readonly Readonly<{
        type: string;
        scope: string;
        data: unknown;
    }>[] | RegisteredActionCommit | Promise<readonly Readonly<{
        type: string;
        scope: string;
        data: unknown;
    }>[] | RegisteredActionCommit>;
    readonly projections?: readonly Projection[];
    readonly history?: {
        readonly cursor?: 'eligible' | 'excluded';
    };
    /** At most one declared annotated-text operation, composed atomically with this action. */
    readonly operations?: readonly AnnotatedTextOperationHandle[];
    /**
     * Declared application-owned protected-artefact store. The handler receives a
     * transaction-bound `protectedArtefact` capability restricted to exactly these
     * tables; writes and erasures join the action's own commit and roll back with
     * it. Protected payloads never appear in events, receipts, snapshots, live
     * delivery, undo history, or exports — return a `canonicalPayload` containing
     * only the IDs/provenance needed to reference each artefact (required). Erase
     * permanently hard-deletes the declared rows. Requires single dispatch.
     */
    readonly protectedArtefacts?: Readonly<{
        tables: readonly string[];
    }>;
    /** Opt into the transaction-bound host execution of registered plugin purge plans. */
    readonly ownedResources?: true;
    /** Privileged durable-pipeline erasure directive; requires history.cursor excluded. */
    readonly erasure?: true | Readonly<{
        /** Exact application-owned tables the preparation callback may mutate. */
        tables: readonly string[];
        /** Exact application-owned tables the preparation callback may query. */
        readTables?: readonly string[];
        /** Runs once inside the origin transaction, after exact manifest validation and before erasure. */
        prepare(context: Readonly<{
            /** Transaction-bound, write-only access to application-owned tables. */
            writes: ErasurePreparationWrites;
            /** Transaction-bound equality reads over explicitly declared application tables. */
            reads: ErasurePreparationReads;
            manifest: Readonly<ErasureDirectiveV1>;
            /** Canonical, non-persisted identity of the originating erasure action and declared subject. */
            context: Readonly<ErasurePreparationContext<Payload>>;
        }>): void | Promise<void>;
    }>;
}
export type HistoryOperation = 'read' | 'undo' | 'redo';
export interface HistoryAction {
    readonly scope: string;
    readonly order: number;
    readonly actionId: string;
    readonly type: string | null;
    readonly payload: unknown;
    readonly principal: string | null;
    readonly session: string | null;
    readonly operation: 'action' | 'undo' | 'redo';
    readonly committedAt: string;
    readonly events: readonly CommittedEvent[];
}
export interface HistoryAccess {
    readonly operation: HistoryOperation;
    readonly scope: string;
    readonly principal: Principal;
    readonly session?: string;
    readonly action?: HistoryAction;
}
export interface HistoryActionRequest<Payload = Record<string, unknown>, Input = unknown> {
    readonly type: string;
    readonly payload?: Payload;
    readonly scope?: string;
    /** Opaque transaction-bound handler input. Workbench never serializes this value. */
    readonly input?: Input;
}
export interface HistoryActionBatchRequest {
    readonly actions: readonly HistoryActionRequest[];
}
export type HistoryTranslationRequest = HistoryActionRequest | HistoryActionBatchRequest;
export interface DurableHistoryDescriptor {
    readonly authorize: (access: HistoryAccess) => boolean | Promise<boolean>;
    readonly actions: Readonly<Record<string, Readonly<{
        readonly inverse: (context: {
            readonly action: HistoryAction;
            /** Canonical erasure-aware material, supplied only to server-side translation. */
            readonly fact: Readonly<{
                readonly before: unknown;
                readonly after: unknown;
            }>;
            readonly principal: Principal;
            readonly session: string;
        }) => HistoryTranslationRequest | Promise<HistoryTranslationRequest>;
        readonly redo: (context: {
            readonly action: HistoryAction;
            /** Canonical erasure-aware material, supplied only to server-side translation. */
            readonly fact: Readonly<{
                readonly before: unknown;
                readonly after: unknown;
            }>;
            readonly principal: Principal;
            readonly session: string;
        }) => HistoryTranslationRequest | Promise<HistoryTranslationRequest>;
    }>>>;
}
