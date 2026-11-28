// Authored public declaration authority for the `workbench/client` entry point.
//
// Split from the formerly hand-written root `client.d.ts`. `scripts/generate-dts.mjs`
// emits the published declaration from this module graph. A later B1 slice
// replaces the restatements with references to the browser implementation.

export declare class LiveChannel {
  constructor(baseUrl: string, options?: LiveChannelOptions);

  subscribe(
    entity: string,
    id: string | number,
    optionsOrOnEvent?: SubscribeOptions | OnEvent,
    maybeOnEvent?: OnEvent,
  ): Promise<{ currentSeq: number }>;

  subscribeScope(
    scope: string,
    optionsOrOnEvent?: ScopeSubscribeOptions | OnEvent,
    maybeOnEvent?: OnEvent,
  ): Promise<{ currentSeq: number }>;

  unsubscribe(entity: string, id: string | number): Promise<void>;
  unsubscribeScope(scope: string): Promise<void>;
  updateCaret(input: CaretUpdate): boolean;
  clearCaret(input: CaretClear): boolean;
  close(): void;
  /** Current connection status; reflects an already-connected channel on first read. */
  readonly status: ConnectionStatus;
  onConnectionChange(cb: (status: ConnectionStatus) => void): () => void;
}

export interface LiveChannelOptions {
  maxBackoff?: number;
  backoffBase?: number;
  socketFactory?: (url: string) => WebSocket;
}

export type FieldInterest = Record<string, true>;

export type PaceSelection =
  | { profile: string }
  | { coalesce: { window: number; by: string } };

export interface SubscriptionCheckpoint {
  currentSeq: number;
}

export interface SubscribeOptions {
  fields?: FieldInterest;
  pace?: PaceSelection;
  carets?: string[];
  onCaret?: OnCaret;
  onCheckpoint?: (checkpoint: SubscriptionCheckpoint) => void;
}

export interface ScopeSubscribeOptions {
  interest?: {
    entity?: string;
    id?: string | number;
    fields?: FieldInterest;
    pace?: PaceSelection;
    carets?: string[];
  };
  fields?: FieldInterest;
  pace?: PaceSelection;
  carets?: string[];
  onCaret?: OnCaret;
  onCheckpoint?: (checkpoint: SubscriptionCheckpoint) => void;
}

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'reconnecting';

export type OnEvent = (envelope: WsEnvelope) => void;

export type OnCaret = (frame: AnnotatedTextCaretFrame) => void;

export interface CaretUpdate {
  entity: string;
  id: string;
  field: string;
  offset: number;
  /** Optional document-absolute UTF-16 selection carried with the caret. */
  selection?: { from: number; to: number };
}

export interface CaretClear {
  entity: string;
  id: string;
  field: string;
}

export type AnnotatedTextCaretFrame = AnnotatedTextCaretUpsert | AnnotatedTextCaretRemove | AnnotatedTextCaretOwn;

export interface AnnotatedTextCaretUpsert {
  type: 'annotated-text-caret';
  version: 1;
  entity: string;
  id: string;
  field: string;
  change: { op: 'upsert'; value: AnnotatedTextVisibleCaret | AnnotatedTextRestrictedCaret | AnnotatedTextSelectionCaret };
}

export interface AnnotatedTextCaretRemove {
  type: 'annotated-text-caret';
  version: 1;
  entity: string;
  id: string;
  field: string;
  change: { op: 'remove'; presence: string };
}

export interface AnnotatedTextCaretOwn {
  type: 'annotated-text-caret';
  version: 1;
  entity: string;
  id: string;
  field: string;
  change: { op: 'own'; presence: string };
}

export interface AnnotatedTextVisibleCaret {
  kind: 'caret';
  presence: string;
  /** Document-absolute UTF-16 offset into the canonical text (the wire is blockless). */
  offset: number;
  /** The source user's public display label, or '' when the app supplies none. */
  name: string;
  /** The source principal's stable id, for attribution only (may be ''). */
  sourceId: string;
}

export interface AnnotatedTextRestrictedCaret {
  kind: 'edge';
  presence: string;
  edge: 'start';
  /** The source user's public display label, or '' when the app supplies none. */
  name: string;
  /** The source principal's stable id, for attribution only (may be ''). */
  sourceId: string;
}

export interface AnnotatedTextSelectionCaret {
  kind: 'selection';
  presence: string;
  /** The source user's public display label, or '' when the app supplies none. */
  name: string;
  /** The source principal's stable id, for attribution only (may be ''). */
  sourceId: string;
  from: number;
  to: number;
}

// ---------------------------------------------------------------------------
// Wire protocol envelopes (server → client)
// ---------------------------------------------------------------------------

export type WsEnvelope =
  | WsSubscribedEnvelope
  | WsUnsubscribedEnvelope
  | WsErrorEnvelope
  | WsEventEnvelope;

export interface WsSubscribedEnvelope {
  type: 'subscribed';
  requestId?: number | string;
  scope?: string;
  entity?: string;
  id?: string | number;
  currentSeq: number;
}

export interface WsUnsubscribedEnvelope {
  type: 'unsubscribed';
  scope?: string;
  entity?: string;
  id?: string | number;
}

export interface WsErrorEnvelope {
  type: 'error';
  requestId?: number | string;
  failure: WorkbenchFailure;
}

export declare class WorkbenchFailureError extends Error {
  readonly failure: WorkbenchFailure;
  constructor(failure: WorkbenchFailure);
}

export interface WsEventEnvelope {
  type: 'event';
  entity?: string;
  id?: string | number;
  seq: number;
  seqSpan: [number, number];
  event: { type: string; data?: unknown; actionId?: string };
  delta?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// LiveList — single-document live state
// ---------------------------------------------------------------------------

/**
 * Delivery lifecycle exposed by LiveList and forwarded by LiveStore.
 * - `idle`: ready and no active recovery
 * - `bootstrapping`: initial snapshot fetch / subscribe
 * - `resyncing`: events-since or snapshot gap fill in flight
 * - `stale`: the server asked for a fresh snapshot
 * - `removed`: terminal entity removal
 * - `buffer-overflow`: the bounded live queue dropped events; a resnapshot is in flight
 */
export type LiveListStatus =
  | 'idle'
  | 'bootstrapping'
  | 'resyncing'
  | 'stale'
  | 'removed'
  | 'buffer-overflow';

/** A fine-grained path-level fold record emitted by `LiveList.onChange`. */
export interface LiveChangeRecord<Row extends Record<string, unknown> = Record<string, unknown>> {
  readonly kind: 'snapshot' | 'patch' | 'remove' | 'resync';
  /** Entity id the change belongs to (LiveList emits its own subscription id). */
  readonly id?: string | number;
  /** Top-level fields the fold touched; absent for whole-state kinds. */
  readonly fields?: readonly string[];
  /** Sequence the change was applied at. */
  readonly seq: number;
  /** State as published by the fold (null for a terminal removal). */
  readonly state: Row | null;
}

export declare class LiveList<Row extends Record<string, unknown> = Record<string, unknown>> {
  constructor(config: LiveListConfig);

  get state(): Row | null;
  get cursor(): number;
  get status(): LiveListStatus;
  get ready(): Promise<void>;

  /** True only for event types the one `_applyEvent` reducer handles. */
  canFold(type: string): boolean;
  /** The durable annotated-text reducer checkpoint for a field, or null. */
  textState(field: string): unknown;
  /** Resolves when every observed text reducer transaction has committed. */
  get textReducerReady(): Promise<void>;

  subscribe(): Promise<void>;
  onRender(cb: (state: Row | null) => void): () => void;
  /** Subscribe to fine-grained fold records. Returns an unsubscribe function. */
  onChange(cb: (change: LiveChangeRecord<Row>) => void): () => void;
  /** Subscribe to delivery-status transitions. Returns an unsubscribe function. */
  onStatusChange(cb: (status: LiveListStatus) => void): () => void;
  close(): Promise<void>;
}

export interface LiveListConfig {
  entity: string;
  id: string | number;
  channel: LiveChannel;
  fetchImpl?: typeof globalThis.fetch;
  snapshotUrl: (entity: string, id: string | number) => string;
  eventsSinceUrl: (entity: string, id: string | number, cursor: number) => string;
  fields?: FieldInterest;
  pace?: PaceSelection;
  maxBufferedEvents?: number;
  resyncBackoffBase?: number;
  maxResyncBackoff?: number;
  /**
   * Durable replica observation hook (#126). Called in delivery order for each
   * folded native text reducer state; readiness waits for its promise so a
   * later local edit can anchor after the persisted counters.
   */
  onTextReducer?: (observation: {
    entity: string;
    id: string | number;
    field: string;
    epoch?: string;
    state: unknown;
    operation?: unknown;
  }) => Promise<void>;
}

// ---------------------------------------------------------------------------
// REST contract types
// ---------------------------------------------------------------------------

export interface SnapshotResponse<Row> {
  snapshot: Row;
  seq: number;
}

export interface EventsSinceResponse {
  events: Array<{
    seq: number;
    type: string;
    data?: unknown;
    actionId?: string;
  }>;
}

export interface StaleResponse<Row> {
  resync: 'stale';
  reason: string;
}

// ---------------------------------------------------------------------------
// decodeResult — HTTP response decoder
// ---------------------------------------------------------------------------

export type FailureCategory =
  | 'invalid-input'
  | 'denied'
  | 'unknown-action'
  | 'not-found'
  | 'not-acceptable'
  | 'conflict'
  | 'internal';

export interface WorkbenchFailure {
  readonly category: FailureCategory;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export type DecodeResult<T = unknown> =
  | { ok: true; httpStatus: number; value: T | undefined }
  | { ok: false; httpStatus: number; failure: WorkbenchFailure }
  | { ok: false; httpStatus: number; error: string };

export declare function decodeResult<T = unknown>(res: Response): Promise<DecodeResult<T>>;

// ---------------------------------------------------------------------------
// createLiveStore — client SDK store
// ---------------------------------------------------------------------------
