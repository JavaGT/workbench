// Shared in-txn event application core. One event-application path, used by
// both the outer dispatch and in-txn effects (ADR #6, #22, AGENTS.md).

import { createRequire } from 'node:module';
import { lifecycleVerb, parseEventType } from './event-handle.ts';
import { isPlainObject } from './field-strategy.ts';
import { getLog, reportSwallowedError } from './log.ts';
import { forbidden } from './outcome.ts';
import type { DbHandle } from './driver.ts';
import type { EventIdentityHandle } from './event-handle.ts';
import type {
  EffectTriggerEvent, RegistryEffectEntry, TargetEvent,
} from './effect-runtime.ts';
// Structural pending-target shape the annotated-mutation seam carries
// through before/after. The owning plugin produces richer field/image
// values; the core pipeline only stores and hands them back, so the core
// type stays structural and imports nothing from any plugin.
export interface PendingTargetLike {
  readonly field: unknown;
  readonly documentId: string;
  readonly scope: string;
  readonly images: ReadonlyMap<string, unknown>;
}

// One internal event shape for the in-txn core: handler-emitted events carry
// type/scope/data, eventWithParsedHandle attaches the handle, and
// finalizeEvents stamps seq/actionId/committedAt. This mirrors CommittedEvent
// (index.d.ts) and AppendedEvent (committed-log.ts) with no second type.
export interface PipelineEvent {
  type: string;
  scope: string;
  data?: unknown;
  handle?: EventIdentityHandle;
  seq?: number;
  actionId?: string;
  committedAt?: string;
  v16Capability?: { nonce: string };
}

// ---- Shared in-txn event application core ----
//
// This is the core that BOTH the outer dispatch and the effect runtime use.
// It appends events to _Log (with per-scope seq), runs projection consumers,
// blob adopter (if any), and post-handler authorize — all inside the caller's
// open transaction. Effects JOIN the outer txn; they do NOT re-BEGIN.
//
// This is the "singular system" implementation (AGENTS.md): one event-application
// path, called by both the outer dispatch and in-txn effects (ADR #6, #22).

export function eventWithHandle<E extends PipelineEvent>(event: E, handle: EventIdentityHandle | undefined): E {
  const out = { ...event };
  Object.defineProperty(out, 'handle', { value: handle, enumerable: false });
  return Object.freeze(out);
}

export function eventWithParsedHandle(event: PipelineEvent): PipelineEvent {
  if (event?.handle?.brand === 'event-handle') return eventWithHandle(event, event.handle);
  try {
    return eventWithHandle(event, parseEventType(event.type));
  } catch (err) {
    reportSwallowedError('dispatch', 'event-handle-parse', 'expected', err);
    return event;
  }
}

export const NOW = Symbol('workbench.now');

// Frozen event data marked by its owning constructor must survive finalization
// by identity. The marker is private to this module; unmarked data keeps the
// ordinary deep-copy/NOW-resolution behavior below.
const preservedEventDataIdentities = new WeakSet<object>();

export function preserveEventDataIdentity<T extends object>(value: T): T {
  if (Object.isFrozen(value)) preservedEventDataIdentities.add(value);
  return value;
}

export const CURSOR_UPSERT_SQL =
  'INSERT INTO _Cursor (scope, lastSeq) VALUES (?, ?) ON CONFLICT(scope) DO UPDATE SET lastSeq = ?';

// Deep-walk an event's `data`, replacing every NOW token with the commit-time
// `now` ISO string. Returns a fresh structure (does not mutate the handler's
// emitted object — which may be frozen). Only recurses into PLAIN objects and
// arrays — a Date, Buffer, or class instance passes through untouched (a Date's
// ISO form comes from its toJSON at serialization; flattening it to {} would
// lose the value).
function resolveNowTokens(value: unknown, now: string): unknown {
  if (value === NOW) return now;
  if (value !== null && typeof value === 'object' && preservedEventDataIdentities.has(value)) return value;
  if (Array.isArray(value)) return value.map((v) => resolveNowTokens(v, now));
  if (isPlainObject(value)) {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(source)) out[k] = resolveNowTokens(source[k], now);
    return out;
  }
  return value;
}

export function noAdmission() {
  return Object.freeze({
    beforeProjection: async () => true,
    afterProjection: async () => true,
  });
}

export function noBlobAdapter() {
  return Object.freeze({
    adoptInTxn: async () => {},
  });
}

export function requireAdmission(granted: unknown) {
  if (!granted) throw forbidden();
}

// Lazy import of effect compiler (avoids circular dependency at module load time).
export type ExecuteEffectsForEvent = (
  event: EffectTriggerEvent,
  registry: Map<string, RegistryEffectEntry[]>,
  context: { actionId: string; db?: DbHandle | null; now?: string },
) => TargetEvent[];

export function effectEventsFor(
  registry: Map<string, RegistryEffectEntry[]> | null | undefined,
  executeEffectsForEvent: ExecuteEffectsForEvent | null | undefined
): ((event: PipelineEvent, context: { now: string; actionId: string; db: DbHandle }) => TargetEvent[]) | null {
  if (!registry) return null;
  return (event, { now, actionId, db }) => {
    const impl = executeEffectsForEvent ??
      createRequire(import.meta.url)('./effect-compiler.mjs').executeEffectsForEvent;
    return impl(event as EffectTriggerEvent, registry, { now, actionId, db });
  };
}

export interface ProjectionAdmissionContext {
  entityName: string;
  verb: 'create' | 'update' | 'remove';
  principal: unknown;
  eventType: string;
  event: PipelineEvent;
  db: DbHandle;
  now: string;
  payload: unknown;
}

export interface MutationAdmission {
  beforeProjection(context: ProjectionAdmissionContext): Promise<unknown>;
  afterProjection(context: ProjectionAdmissionContext): Promise<unknown>;
  annotatedMutation?: {
    before(context: {
      db: DbHandle;
      events: readonly PipelineEvent[];
      actionId: string;
      actionType: unknown;
      scope: unknown;
      principal: unknown;
      payload: unknown;
      now: string;
    }): readonly PendingTargetLike[] | null;
    after(context: {
      db: DbHandle;
      events: readonly PipelineEvent[];
      state: readonly PendingTargetLike[] | null;
      actionId: string;
      actionType: unknown;
      scope: unknown;
      principal: unknown;
      payload: unknown;
      now: string;
    }): Promise<unknown>;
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

export function reportConsumerError(
  hook: PostCommitConsumerErrorHook | null,
  error: unknown,
  phase: 'consumer' | 'durable-delivery' | 'live-delivery',
  actionId?: string,
  consumerIndex?: number,
): void {
  if (!hook) return;
  try {
    hook(error, { phase, actionId, consumerIndex });
  } catch (hookErr) {
    // The hook is observability, never a second commit path. Its failure is
    // logged and contained so the committed origin stays a success.
    getLog().warn('dispatch', 'post-commit consumer error hook failed', { err: hookErr, actionId, phase });
  }
}

export interface ProjectionConsumerContext {
  privateFact?: unknown;
  claimedBlobs?: unknown;
}

export interface ProjectionConsumer {
  eventTypes: readonly string[];
  actionType?: string;
  privateFact?: boolean;
  apply(event: PipelineEvent, db: DbHandle, context?: Readonly<ProjectionConsumerContext>): unknown;
  applyAsync?(event: PipelineEvent, db: DbHandle, context?: Readonly<ProjectionConsumerContext>): unknown;
}

export interface SharedMutationVariantOptions {
  projectionConsumers?: ProjectionConsumer[];
  admission?: MutationAdmission;
  blobAdapter?: { adoptInTxn: (db: DbHandle, events: PipelineEvent[]) => Promise<unknown> };
  effectsRegistry?: Map<string, RegistryEffectEntry[]> | null;
  executeEffectsForEvent?: ExecuteEffectsForEvent | null;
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

export interface MutationVariant {
  name: string;
  applyInTxn(db: DbHandle, events: PipelineEvent[], args: ApplyInTxnArgs): Promise<PipelineEvent[]>;
  requiresPrivateFact(events: PipelineEvent[], actionType: unknown): boolean;
  afterCommit(events: unknown, context: unknown): Promise<void>;
}

export interface ApplyInTxnArgs {
  now: string;
  actionId: string;
  nextSeq?: (scope: string) => number;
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

export async function runPreProjectionAdmission(
  admission: MutationAdmission,
  db: DbHandle,
  events: PipelineEvent[],
  { actionId, type, scope, principal, payload, now }: {
    actionId: string;
    type: unknown;
    scope: unknown;
    principal: unknown;
    payload: unknown;
    now: string;
  },
) {
  const admittedEvents: PipelineEvent[] = [];
  for (const e of events) {
    const withHandle = eventWithParsedHandle(e);
    admittedEvents.push(withHandle);
    const verb = lifecycleVerb(withHandle.handle);
    if (!verb) continue;
    requireAdmission(await admission.beforeProjection({
      entityName: withHandle.handle!.entity,
      verb,
      principal,
      eventType: withHandle.type,
      event: withHandle,
      db,
      now,
      payload,
    }));
  }
  // Application-owned annotation admission: snapshot the pre-image now and
  // compare it after projection, inside the same transaction.
  const annotatedState = admission.annotatedMutation?.before({
    db, events: admittedEvents, actionId, actionType: type, scope, principal, payload, now,
  }) ?? null;
  return annotatedState;
}

export function finalizeEvents(
  events: PipelineEvent[],
  { now, actionId, nextSeq }: {
    now: string;
    actionId: string;
    nextSeq: (scope: string) => number;
  },
): Array<PipelineEvent & { seq: number; actionId: string; committedAt: string }> {
  const finalizedEvents: Array<PipelineEvent & { seq: number; actionId: string; committedAt: string }> = [];
  for (const e of events) {
    const withHandle = eventWithParsedHandle(e);
    const scope = withHandle.scope;
    const seq = nextSeq(scope);
    const data = resolveNowTokens(withHandle.data ?? {}, now);
    const ev = {
      ...withHandle,
      data,
      seq,
      actionId,
      committedAt: now,
    };
    finalizedEvents.push(eventWithHandle(ev, withHandle.handle));
  }
  return finalizedEvents;
}

// Projection consumers — materialize entity rows from events.
// Registered-action projections pin actionType to the declaring action.
// Batch commits use type '$batch'; admit a projection when its action is
// one of the submitted batch members (same event-type filter still applies).
// Events project in EMISSION order (event-major, not consumer-major): a
// generated action may span several entity projections and its handler
// owns a load-bearing order between them — the annotation-entity remove
// action must tear the annotation down BEFORE the related row whose FK
// references it (ON DELETE RESTRICT), and compose must create the row
// BEFORE its annotation.
export async function applyProjectionConsumers(
  projectionConsumers: ProjectionConsumer[],
  db: DbHandle,
  finalizedEvents: PipelineEvent[],
  { type, payload, privateFact, claimedBlobs }: {
    type: unknown;
    payload: unknown;
    privateFact: unknown;
    claimedBlobs: unknown;
  },
) {
  const batchActionTypes = type === '$batch' && Array.isArray(payload)
    ? new Set(payload.map((action) => action?.type).filter((value) => typeof value === 'string'))
    : null;
  for (const ev of finalizedEvents) {
    for (const consumer of projectionConsumers) {
      if (!consumer.eventTypes.includes(ev.type)) continue;
      if (consumer.actionType !== undefined && consumer.actionType !== type
        && !(batchActionTypes?.has(consumer.actionType))) continue;
      if (consumer.privateFact === true) {
        if (privateFact === undefined) throw new TypeError('private-fact projection requires a canonical private fact');
        await (consumer.applyAsync ?? consumer.apply)(ev, db, Object.freeze({ privateFact, ...(claimedBlobs ? { claimedBlobs } : {}) }));
      } else if (claimedBlobs) {
        await (consumer.applyAsync ?? consumer.apply)(ev, db, Object.freeze({ claimedBlobs }));
      } else {
        await (consumer.applyAsync ?? consumer.apply)(ev, db);
      }
    }
  }
}

export async function runPostProjectionAdmission(
  admission: MutationAdmission,
  db: DbHandle,
  finalizedEvents: PipelineEvent[],
  { principal, now, payload }: { principal: unknown; now: string; payload: unknown },
) {
  // Post-projection admission — runs IN-TXN after projection. Create
  // row-grants need this deep visibility: the row exists only after the
  // projection consumer has materialized it.
  for (const ev of finalizedEvents) {
    const verb = lifecycleVerb(ev.handle);
    if (!verb) continue;
    requireAdmission(await admission.afterProjection({
      entityName: ev.handle!.entity,
      verb,
      principal,
      eventType: ev.type,
      event: ev,
      db,
      now,
      payload,
    }));
  }
}

export async function runInTxnEffects(
  effectsExecutor: ReturnType<typeof effectEventsFor>,
  { db, finalizedEvents, now, actionId, principal, depth, maxEffectDepth, recurse }: {
    db: DbHandle;
    finalizedEvents: PipelineEvent[];
    now: string;
    actionId: string;
    principal: unknown;
    depth: number;
    maxEffectDepth: number;
    recurse: (effectEvents: TargetEvent[], effectPrincipal: unknown, nextDepth: number) => Promise<void>;
  },
) {
  if (!effectsExecutor) return;
  for (const ev of finalizedEvents) {
    const effectEvents = effectsExecutor(ev, { now, actionId, db });
    if (effectEvents && effectEvents.length > 0) {
      if (depth >= maxEffectDepth) {
        throw new Error(
          `Effect reentrancy depth limit exceeded (max: ${maxEffectDepth}). ` +
          'This is a runtime backstop against runaway effect chains (ADR #22).',
        );
      }
      const effectPrincipal = effectEvents[0]?._effectPrincipal ?? principal;
      await recurse(effectEvents, effectPrincipal, depth + 1);
    }
  }
}
