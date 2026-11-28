// Authored public declaration authority for the `workbench/client` entry point.
//
// Split from the formerly hand-written root `client.d.ts`. `scripts/generate-dts.mjs`
// emits the published declaration from this module graph. A later B1 slice
// replaces the restatements with references to the browser implementation.

import type { ConnectionStatus, LiveChangeRecord, LiveChannel, LiveList, LiveListStatus, SubscribeOptions, WorkbenchFailure } from './client-live-channel.ts';

export interface LiveStoreConfig {
  baseUrl: string;
  name: string;
  path: string;
  channel?: LiveChannel;
  fetchImpl?: typeof globalThis.fetch;
  replicaState?: TextReplicaState;
  /**
   * Override the default direct-fetch CRUD transport. Returns a settlement (the
   * first authoritative outcome) and a completion (the terminal outcome a
   * durable outbox settles later); the direct transport returns the same
   * promise for both. `body` is the exact serialized request bytes; a durable
   * transport must resend them with the same `opId` so a lost response never
   * forks the outcome into two server-side mutations.
   */
  sendMutation?: (input: {
    entity: string;
    opId: string;
    kind: 'create' | 'update' | 'remove';
    id: string | number | undefined;
    payload: Record<string, unknown> | undefined;
    method: 'POST' | 'PATCH' | 'DELETE';
    url: string;
    body: string | undefined;
  }) => { settlement: Promise<MutationOutcome>; completion: Promise<MutationOutcome> };
}

/**
 * The outcome of one serialized CRUD mutation. `committed` carries the commit
 * sequence evidence (when the transport surfaced it); `rejected` is a known
 * server "no"; `outcome-unknown` means the mutation was transmitted but its
 * result was lost.
 */
export type MutationOutcome =
  | { status: 'committed'; row?: unknown; seq?: number | null }
  | { status: 'rejected'; failure: WorkbenchFailure }
  | { status: 'outcome-unknown'; deliveryError: { message: string } }
  | { status: 'queued'; actionId: string };

export interface TextReplicaState {
  reserve(document: string, generate: (reservation: { actor: string; counter: number; lamport: number; frontier: Array<[string, number]>; epoch: string | null }) => unknown): Promise<TextOutboxRecord>;
  head(document: string): Promise<TextOutboxRecord | null>;
  commit(document: string, counter: number): Promise<void>;
  block(document: string, counter: number, failure: WorkbenchFailure): Promise<void>;
  reconcile(document: string, observation: { epoch?: string; frontier: Array<[string, number]>; lamport: number }): Promise<TextOutboxRecord[]>;
}

export interface TextOutboxRecord {
  operation: unknown;
  actionId: string;
  counter: number;
  replica: string;
  body: string;
  status: 'pending' | 'blocked';
  failure: WorkbenchFailure | null;
}

export declare function createIndexedDbReplicaState(options?: { indexedDB?: IDBFactory; database?: string }): TextReplicaState;

export type DispatchResult =
  | {
      ok: true;
      status: 'committed';
      opId: string;
      id?: string | number;
      row?: unknown;
      value?: unknown;
    }
  | {
      ok: false;
      status: 'failed-rolled-back';
      opId: string;
      failure: WorkbenchFailure;
    }
  | {
      ok: false;
      status: 'outcome-unknown';
      opId: string;
      deliveryError: { message: string };
    }
  | {
      /** A durable transport accepted the mutation; its completion settles the overlay later. */
      ok: false;
      status: 'queued';
      opId: string;
      actionId: string;
    };

export type TextDispatchResult = DispatchResult
  | {
      ok: false;
      status: 'failed-rolled-back';
      opId: null;
      failure: WorkbenchFailure;
    }
  | {
      ok: false;
      status: 'queued';
      opId: string;
      waitingFor: string;
    }
  | {
      ok: false;
      status: 'blocked';
      opId: string;
      failure: WorkbenchFailure | null;
    };

export interface OverlayStatus {
  status: 'pending' | 'confirmed';
  kind: 'create' | 'update' | 'remove';
  error: string | null;
  opId: string;
}

export interface PendingCreateEntry {
  opId: string;
  id: string | number | null;
  kind: 'create';
  optimistic: Record<string, unknown>;
  status: 'pending';
  row: null;
  confirmedSeq: null;
}

export interface LiveStore<Row extends Record<string, unknown> = Record<string, unknown>> {
  subscribe: (id: string | number, options?: SubscribeOptions) => LiveList<Row>;
  /** Cached LiveList for an id, or null — peek without creating a subscription. */
  listFor: (id: string | number) => LiveList<Row> | null;
  /** Release a binding-owned list once its last owner leaves; app subscriptions are untouched. */
  release: (id: string | number) => void;
  /** Ids of every currently cached LiveList (read-only collection input). */
  listIds: () => Array<string | number>;
  dispatch: (type: string, payload: Record<string, unknown>) => Promise<DispatchResult>;
  create: (payload: Record<string, unknown>) => Promise<DispatchResult>;
  update: (id: string | number, payload: Record<string, unknown>) => Promise<DispatchResult>;
  remove: (id: string | number) => Promise<DispatchResult>;
  apply: (id: string | number, field: string, operation: unknown) => Promise<DispatchResult>;
  text: (id: string | number, field: string) => {
    insert(input: { at: number; text: string }): Promise<TextDispatchResult>;
    delete(input: { start: number; end: number }): Promise<TextDispatchResult>;
  };
  retryText: (id: string | number, field: string) => Promise<TextDispatchResult>;
  action: (actionType: string, config: { method: string; path: string }) => (body?: unknown) => Promise<DispatchResult>;
  close: () => void;
  overlayFor: (id: string | number) => Row | null;
  overlayStatusFor: (id: string | number) => OverlayStatus | null;
  pendingCreates: () => PendingCreateEntry[];
  onRender: (cb: () => void) => () => void;
  /** Fine-grained fold records forwarded from every cached LiveList. */
  onChange: (cb: (change: LiveChangeRecord<Row>) => void) => () => void;
  /** Delivery-status transitions with the originating list id. */
  onStatusChange: (cb: (status: LiveListStatus, id: string | number) => void) => () => void;
  [key: string]: unknown;
}

export declare function createLiveStore<Row extends Record<string, unknown> = Record<string, unknown>>(
  config: LiveStoreConfig,
): LiveStore<Row>;

// ---------------------------------------------------------------------------
// Reactive UI bindings — framework-agnostic projections (public/workbench-ui-bindings.mjs)
// ---------------------------------------------------------------------------

/** Where a projected value came from. */
export type ReactiveProvenance = 'confirmed' | 'projected' | 'unknown';

/** All lifecycle values a reactive handle may expose as `status`. */
export type ReactiveStatus = LiveListStatus | ConnectionStatus | OverlayStatus['status'] | 'failed' | 'idle';

/** The single immutable value a reactive handle projects to a UI framework. */
export interface ReactiveProjection<Value = unknown> {
  readonly value: Value;
  readonly provenance: ReactiveProvenance;
  readonly status: ReactiveStatus;
}

/** Framework-agnostic handle: read, subscribe, and release in three methods. */
export interface ReactiveHandle<Value = unknown> {
  get(): ReactiveProjection<Value>;
  subscribe(fn: (projection: ReactiveProjection<Value>) => void): () => void;
  destroy(): void;
}

/** An action binding also dispatches through the store's one mutation path. */
export interface ReactiveActionHandle<Value = unknown> extends ReactiveHandle<Value> {
  dispatch(overridePayload?: Record<string, unknown>): Promise<DispatchResult>;
}

/** Owner-aware teardown: aborting the signal destroys the handle (Solid onCleanup). */
export interface BindingLifecycleOptions {
  signal?: AbortSignal;
}

export interface BindActionOptions extends BindingLifecycleOptions {
  /** Row id whose optimistic overlay should be projected; omit for global actions. */
  id?: string | number;
  /** Fully-qualified action type, e.g. `Doc.update`. */
  action: string;
  payload?: Record<string, unknown>;
}

export interface BindFieldOptions extends BindingLifecycleOptions {
  id: string | number;
  field: string;
}

export interface BindListOptions extends BindingLifecycleOptions {
  /** Bind one row when present; otherwise bind all rows observed for the store. */
  id?: string | number;
  /** Project one sub-collection field instead of the whole row. */
  field?: string;
}

export declare function bindAction<Row extends Record<string, unknown> = Record<string, unknown>>(
  store: LiveStore<Row>,
  options: BindActionOptions,
): ReactiveActionHandle<DispatchResult | null>;

export declare function bindField<Row extends Record<string, unknown> = Record<string, unknown>>(
  store: LiveStore<Row>,
  options: BindFieldOptions,
): ReactiveHandle<unknown>;

export declare function bindList<Row extends Record<string, unknown> = Record<string, unknown>>(
  store: LiveStore<Row>,
  options?: BindListOptions,
): ReactiveHandle<Row | readonly unknown[] | unknown>;

export declare function bindConnection(
  channel: LiveChannel,
  options?: BindingLifecycleOptions,
): ReactiveHandle<ConnectionStatus>;

// ---------------------------------------------------------------------------
// createLiveDeliverySession — recipient-envelope delivery and recovery
// ---------------------------------------------------------------------------
