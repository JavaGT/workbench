// Authored public declaration authority for the `workbench/client` entry point.
//
// Split from the formerly hand-written root `client.d.ts`. `scripts/generate-dts.mjs`
// emits the published declaration from this module graph. A later B1 slice
// replaces the restatements with references to the browser implementation.

import type { LiveDeliverySettlement } from './client-delivery.ts';
import type { LiveChannel, WorkbenchFailure } from './client-live-channel.ts';

export interface ScopeEvent {
  scope: string;
  seq: number;
  seqSpan: [number, number];
  type: string;
  data?: unknown;
  actionId?: string;
  committedAt?: string;
  delta?: Record<string, unknown>;
}

export interface ScopeAction<Payload = unknown> {
  actionId: string;
  scope: string;
  type: string;
  payload: Payload;
}

export type ScopeDispatchReceipt =
  | { ok: true; cursor?: number; seq?: number; value?: unknown }
  | { ok: false; failure?: unknown; error?: unknown };

export interface ScopeOperation<Payload = unknown> {
  opId: string;
  actionId: string;
  action: ScopeAction<Payload>;
  status: 'pending' | 'failed';
  error: unknown;
  delivered: boolean;
  confirmedCursor: number | null;
  echoCursor: number | null;
}

/**
 * A document-path dispatch result (`applyAnnotation` / `applyAnnotationAction`
 * / `removeAnnotation` / the annotated-text session's text edits). Mirrors
 * `LiveDeliveryDispatchResult`: a dispatched mutation carries the operation's
 * `settlement`, whose `wait()` resolves `reconciled` once the positive receipt
 * fence (`confirmedThrough`) is covered by an authorized replacement snapshot.
 *
 * The field is OPTIONAL because `createScopeLiveStore().dispatch` (the legacy
 * scope engine) never mints a settlement — it returns a bare receipt/value
 * result (verified by `test/client-sdk-contract.test.mjs`). The document-path
 * producers — `applyAnnotation`, `applyAnnotationAction`,
 * `removeAnnotationEntity`, `removeAnnotation` and the text edits — always set
 * it: they return the live-delivery session's `LiveDeliveryDispatchResult`.
 * Keeping it optional is the least-risky shape: removing it would break the
 * working doc-path result, and minting settlements in the legacy scope engine
 * would be a behavior change that changes the one-reconciliation-path contract.
 */
export type ScopeDispatchResult =
  | { ok: true; status: 'committed'; opId: string; settlement?: LiveDeliverySettlement; value?: unknown }
  | { ok: false; status: 'failed-rolled-back'; opId: string; settlement?: LiveDeliverySettlement; failure: WorkbenchFailure }
  | { ok: false; status: 'outcome-unknown'; opId: string; settlement?: LiveDeliverySettlement; failure: unknown };

export interface ScopeLiveStoreConfig<Snapshot> {
  baseUrl: string;
  scope: string;
  validateSnapshot: (snapshot: unknown) => Snapshot;
  fold: (snapshot: Snapshot, event: ScopeEvent) => Snapshot;
  optimistic?: (snapshot: Snapshot, action: ScopeAction) => Snapshot;
  sendAction: (action: ScopeAction) => Promise<ScopeDispatchReceipt | void>;
  channel?: LiveChannel;
  fetchImpl?: typeof globalThis.fetch;
  snapshotUrl?: string;
  eventsSinceUrl?: (cursor: number) => string;
  createActionId?: () => string;
  resyncBackoffBase?: number;
  maxResyncBackoff?: number;
}

/** Delivery lifecycle of a composite scope store's replay engine. */
export type ScopeLiveStoreStatus = 'idle' | 'resyncing' | 'stale' | 'closed';

export interface ScopeLiveStore<Snapshot> {
  readonly snapshot: Snapshot | null;
  readonly cursor: number;
  readonly status: ScopeLiveStoreStatus;
  readonly ready: Promise<void>;
  dispatch(type: string, payload: unknown): Promise<ScopeDispatchResult>;
  operations(): ScopeOperation[];
  pendingCount(): number;
  failedCount(): number;
  discardFailed(opId: string): void;
  subscribe(listener: (snapshot: Snapshot) => void): () => void;
  close(): void;
}

export declare function createScopeLiveStore<Snapshot>(config: ScopeLiveStoreConfig<Snapshot>): ScopeLiveStore<Snapshot>;

// ---------------------------------------------------------------------------
// createAuthClient — register/login/logout
// ---------------------------------------------------------------------------
