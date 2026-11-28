// Authored public vocabulary for `workbench/server` that has no single
// implementation-module namesake. These are the small seams the old
// hand-written `src/server.d.ts` projected locally; everything else in the
// server declaration surface re-exports directly from an implementation module
// or from another authored public contract module.
//
// Keeping this beside the public server entry means the shipped declaration is
// generated from TypeScript source, not from a hand-written `.d.ts`.

import type {
  OperationalConsumerName,
  OperationalRetryReason,
  Principal,
  WorkbenchDatabase,
  WorkbenchStatement,
} from './core-contracts.ts';

export type LiveDeliveryCursor = number | Readonly<{ anchor: number; aggregate: number }>;

export type LiveRetryReason = 'cursor-moved' | 'fence-mismatch' | 'lease-budget-exhausted' | 'snapshot-contention';

export type LiveDeliveryEnvelope =
  | {
      readonly type: 'event';
      readonly entity: string;
      readonly id: string;
      readonly seq: number;
      readonly seqSpan: readonly [number, number];
      readonly event: {
        readonly type: string;
        readonly scope: string;
        readonly seq: number;
        readonly actionId: string;
        readonly committedAt: string;
        readonly data: Readonly<Record<string, unknown>>;
      };
    }
  | {
      readonly type: 'resync';
      readonly entity: string;
      readonly id: string;
      readonly seq: number;
      readonly reason: 'recipient-snapshot-required' | 'annotated-text-snapshot-required';
    }
  | {
      readonly type: 'state';
      readonly entity: string;
      readonly id: string;
      readonly seq: number;
      readonly state?: Readonly<Record<string, unknown>>;
      readonly authoring?: Readonly<Record<string, unknown>>;
      readonly additions?: readonly Record<string, unknown>[];
      readonly removals?: readonly string[];
      readonly reorderings?: readonly { id: string; from: number; to: number }[];
      readonly rows?: readonly Record<string, unknown>[];
    }
  | {
      readonly type: 'state-invalidate';
      readonly entity: string;
      readonly id: string;
      readonly seq: number;
      readonly reason: string;
      readonly additions?: readonly Record<string, unknown>[];
      readonly removals?: readonly string[];
      readonly reorderings?: readonly { id: string; from: number; to: number }[];
      readonly rows?: readonly Record<string, unknown>[];
    }
  | { readonly type: 'notification'; readonly kind: string; readonly seq?: number };

export type LiveDeliveryBootstrap<Snapshot = unknown> =
  | { readonly kind: 'snapshot'; readonly snapshot: Snapshot; readonly cursor: LiveDeliveryCursor }
  | { readonly kind: 'revoked'; readonly reason?: unknown }
  | { readonly kind: 'retry'; readonly reason?: LiveRetryReason };

export type LiveDeliveryCatchup =
  | {
      readonly kind: 'catchup';
      readonly envelopes: readonly LiveDeliveryEnvelope[];
      readonly cursor: LiveDeliveryCursor;
    }
  | { readonly kind: 'snapshot'; readonly snapshot: unknown; readonly cursor: LiveDeliveryCursor }
  | { readonly kind: 'revoked'; readonly reason?: unknown }
  | { readonly kind: 'retry'; readonly reason?: LiveRetryReason };

export interface LiveDeliverySubscription {
  readonly principal: Principal;
  readonly scope: string;
  readonly after?: LiveDeliveryCursor;
  readonly signal: AbortSignal;
  readonly deliver: (batch: readonly LiveDeliveryEnvelope[]) => void | Promise<void>;
  readonly revoke?: (reason?: unknown) => void;
}

export interface LiveDeliveryActivation {
  activate(): Promise<LiveDeliveryCursor | undefined>;
}

export interface LiveDeliveryEntity {
  readonly name: string;
  readonly fields: Readonly<Record<string, unknown>>;
  scopeFilter(principal: Principal): { sql: string; params: Readonly<Record<string, unknown>> };
  hydrate?(raw: unknown, principal: Principal): Record<string, unknown> | null | undefined;
}

export interface LiveDeliverySnapshot {
  readonly kind: 'snapshot';
  readonly anchor: LiveDeliveryEntity;
  readonly output: object;
}

export interface LiveDelivery {
  bootstrap(input: {
    readonly principal: Principal;
    readonly scope: string;
  }): Promise<LiveDeliveryBootstrap>;
  catchup(input: {
    readonly principal: Principal;
    readonly scope: string;
    readonly after: LiveDeliveryCursor;
  }): Promise<LiveDeliveryCatchup>;
  subscribe(input: LiveDeliverySubscription): Promise<LiveDeliveryActivation>;
  wake(scope: string): void;
}

// The Node-shaped request the Web Fetch adapter passes to `principalOf`.
export interface FetchAdapterRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly rawHeaders: readonly string[];
  readonly socket: { readonly remoteAddress?: string };
  readonly aborted: boolean;
  readonly destroyed: boolean;
}

export interface UserPrincipal extends Principal {
  readonly type: 'user';
  readonly id: string;
}

export interface Invitation {
  id: string;
  token: string;
  targetEntity: string;
  targetId: string;
  role: string;
  targetUser: string | null;
  maxUses: number | null;
  useCount: number;
  expiresAt: number | null;
  createdBy: string;
  createdAt: unknown;
}

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
}

export type EmailTransport = (msg: EmailMessage) => Promise<void>;

export interface EmailSeam {
  install(app: { _emailConsumer?: unknown }): void;
  consumer(events: unknown[], context: { db: import('./core-contracts.ts').WorkbenchDatabase }): Promise<void>;
  send(
    app: {
      jobs?: { enqueue: (job: { id: string; kind: string; payload: unknown }) => unknown };
    },
    msg: EmailMessage,
  ): void;
  transport: EmailTransport;
}

export type OperationalFailure = Readonly<{
  consumer: OperationalConsumerName;
  scopeId: string;
  committedEventId: string;
  declarationFingerprint: string;
  code: string;
  detail: string;
  status: 'terminal';
}>;

export type OperationalRetry = Readonly<{
  consumer: OperationalConsumerName;
  scopeId: string;
  committedEventId: string;
  code: OperationalRetryReason;
  status: 'retry';
  /** Persisted Unix time in milliseconds when the retry becomes eligible. */
  nextAttemptAt: number;
}>;

export interface OperationalConsumerAdmin {
  listFailures(consumer: OperationalConsumerName): Promise<readonly OperationalFailure[]>;
  /** Sanitized durable retry inventory; omits arbitrary failure detail and payload. */
  listRetries(consumer: OperationalConsumerName): Promise<readonly OperationalRetry[]>;
  retryFailure(failure: Pick<OperationalFailure, 'consumer' | 'scopeId' | 'committedEventId'>): Promise<void>;
}

export type PendingBlobKey = string & { readonly __brand: 'PendingBlobKey' };
export type PendingBlobClaim = Readonly<{
  pendingKey: PendingBlobKey;
  claimToken: string & { readonly __brand: 'PendingBlobClaimToken' };
}>;

export interface SearchCensusEntry {
  readonly kind: 'framework' | 'entity' | 'schema' | 'plugin' | 'sqlite-artifact';
  readonly owner: string;
  readonly objectKind: import('../search-plugin.ts').SearchOwnedObjectKind | 'shadow-table';
  readonly name: string;
}

export type RecipientProjectedEvent = Readonly<Record<string, unknown>>;

export interface ReadCommittedHistoryOptions {
  scope: string;
  principal: Principal;
  sinceSeq?: number;
  limit?: number;
}

export interface ReadCommittedHistoryResult {
  events: readonly RecipientProjectedEvent[];
  hasMore: boolean;
}

export type ProjectRecipientContext = Readonly<{
  entity: LiveDeliveryEntity;
  event: Readonly<Record<string, unknown>>;
  principal: Principal;
  row: Record<string, unknown>;
  scope: string;
}>;

export type ProjectRecipient = (context: ProjectRecipientContext) => readonly RecipientProjectedEvent[];

export type ScopeVisibleCheck = (context: Readonly<{
  entity: LiveDeliveryEntity;
  principal: Principal;
  scope: Readonly<{ entity: string; id: string }>;
}>) => boolean;

// The seams below keep the historic `workbench/server` call signatures while
// their shapes come from implementation modules. Each `declare function` is a
// declaration-only shim: the runtime stays in `build/server.mjs`.

export interface InvitationApi {
  createInvitation(params: {
    targetEntity: string;
    targetId: string;
    role: string;
    principal: UserPrincipal;
    targetUser?: string;
    maxUses?: number;
    expiresAt?: number;
  }): Promise<Invitation>;
  acceptInvitation(token: string, user: UserPrincipal): Promise<{
    targetEntity: string;
    targetId: string;
    role: string;
  }>;
  rejectInvitation(token: string, user: UserPrincipal): Promise<void>;
  listInvitationsForUser(user: UserPrincipal): Invitation[];
}

export declare function createInvitationApi(options: {
  db?: WorkbenchDatabase;
  Invitation: { name: string };
}): InvitationApi;

export interface JobRow {
  id: string;
  kind: string;
  payload: unknown;
  status: 'queued' | 'claimed' | 'running' | 'completed' | 'failed' | 'cancelled';
  enqueuedAt: number;
  workerId: string | null;
  claimedAt: number | null;
  leaseUntil: number | null;
  scope: string | null;
  progress: number;
  stage: string | null;
  attempts: number;
  availableAt: number | null;
  principalKey: string | null;
  operations: readonly string[] | null;
}

export type SubmitResultOk =
  | { accepted: true; noop?: boolean }
  | { accepted: true; retried: true; attempts: number }
  | { accepted: true; deadLettered: true; attempts: number };

export type JobQueue = Omit<ReturnType<typeof import('../job-queue.ts').createJobQueue>, 'enqueue'> & {
  enqueue(job: { kind: string; payload?: unknown; id?: string; scope?: string; principal?: unknown }): JobRow;
};

export declare function createJobQueue(options: {
  db: WorkbenchDatabase;
  sharedSecret: string;
  leaseMs?: number;
  heartbeatGraceMs?: number;
  reapIntervalMs?: number;
  maxAttempts?: number;
  backoffMs?: number;
  pollIntervalMs?: number;
  now?: () => number;
}): JobQueue;

export type BlobStore = Omit<import('../blob-store.ts').BlobStore, 'switchReplacement'> & {
  switchReplacement(
    dbOrTxn: { prepare(sql: string): WorkbenchStatement },
    previousId: string,
    newId: string,
  ): { adopted: number; replaced: number };
};

export declare function createBlobStore(options: {
  root?: string;
  db: WorkbenchDatabase;
  bytes: import('../fs-blobs.ts').ByteStore;
}): BlobStore;

export declare function operationalConsumerAdmin(workbench: { db?: unknown }): OperationalConsumerAdmin;

export declare function createPostCommitEffectRunner(options: {
  db: WorkbenchDatabase;
  leaseMs?: number;
  now?: () => number;
}): import('../post-commit-effects.ts').PostCommitEffectRunner;

export interface SqliteStorageColumnDescription {
  readonly name: string;
  readonly type: string;
  readonly notNull: boolean;
  readonly defaultValue: string | null;
  readonly primaryKeyPosition: number;
  readonly hidden: number;
}

export interface SqliteStorageIndexDescription {
  readonly name: string;
  readonly unique: boolean;
  readonly origin: string;
  readonly partial: boolean;
  readonly sql: string | null;
  readonly columns: readonly (string | null)[];
  readonly terms: readonly {
    readonly sequence: number;
    readonly columnId: number;
    readonly name: string | null;
    readonly descending: boolean;
    readonly collation: string | null;
    readonly key: true;
  }[];
}

export interface SqliteStorageForeignKeyDescription {
  readonly table: string;
  readonly columns: readonly string[];
  readonly referencedColumns: readonly (string | null)[];
  readonly onUpdate: string;
  readonly onDelete: string;
  readonly match: string;
}

export interface SqliteStorageTableDescription {
  readonly name: string;
  readonly sql: string;
  readonly virtual: boolean;
  readonly withoutRowid: boolean;
  readonly strict: boolean;
  readonly columns: readonly SqliteStorageColumnDescription[];
  readonly primaryKey: readonly string[];
  readonly foreignKeys: readonly SqliteStorageForeignKeyDescription[];
  readonly indexes: readonly SqliteStorageIndexDescription[];
}

export interface SqliteStorageDescription {
  readonly tableNames: readonly string[];
  readonly tables: readonly SqliteStorageTableDescription[];
}

// The narrowed name from the historic `workbench/server` declaration; the
// implementation's full description is its source of truth.
export type SqliteSchemaResult = import('../sqlite-schema.ts').SqliteSchemaDescription;

export declare function describeSqliteStorage(
  db: WorkbenchDatabase,
  tableNames: readonly string[],
): SqliteStorageDescription;

export declare function describeEntityStorage(
  entity: { name: string; fields?: unknown },
): SqliteStorageDescription;

export declare function runMigrations(
  db: WorkbenchDatabase,
  migrations?: readonly import('./sqlite-schema-contracts.ts').Migration[],
  options?: { now?: () => string; suppliedBy?: string },
): void;

export declare function readCommittedCursor(db: WorkbenchDatabase, scope: string): number;

export declare function createLiveDelivery(options: {
  db: WorkbenchDatabase;
  entities: ReadonlyMap<string, LiveDeliveryEntity> | ((name: string) => LiveDeliveryEntity | undefined);
  mayVerb: (entity: LiveDeliveryEntity, verb: 'subscribe', row: Record<string, unknown>, principal: Principal) => boolean | Promise<boolean>;
  authorization?: unknown;
  snapshots?: readonly LiveDeliverySnapshot[];
  log?: { error?: (channel: string, message: string, context?: Record<string, unknown>) => void } | null;
  maxCatchupEvents?: number;
}): LiveDelivery;
