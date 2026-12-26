// Application runtime ownership. This is the one boot path for both headless
// and HTTP applications: declaration/schema finalization, Kernel assembly,
// recovery, maintenance, clocks, and graceful shutdown registration.

import type { createEphemeralExpiry } from './ephemeral-expiry.ts';
import { randomUUID } from 'node:crypto';

import { buildKernel } from './kernel.ts';
import { installGracefulShutdown } from './lifecycle.ts';
import {
  pruneInactiveScheduleReceipts,
  startClockTriggers,
} from './schedule-runtime.ts';
import { reconcileProjectedRecovery } from './projected-async.ts';
import { reconcileDurableEffects } from './durable-effects.ts';
import { startSimulation } from './simulate.ts';
import { compactReceiptResultData, retentionPrune } from './committed-log.ts';
import { getLog, withLog } from './log.ts';
import type { FrameworkLog } from './log.ts';
import { EMPTY_BLOB_CENSUS, type BlobCensus } from './blob-census.ts';
import { blobRetentionDefaults, retentionMs, validateBlobRetentionPolicies, type BlobRetentionPolicies } from './blob-retention.ts';
import type { BlobReapOptions } from './blob-store.ts';
import { installBatchHttpDispatcher, installHistoryHttpDispatcher } from './application-action-http.ts';
import { owningScopeForContributedField } from './strategy/index.ts';
import { rawRow } from './entity/query.ts';
import type { FieldDescriptor, LiveEntityRecord } from './live-fanout.ts';

const BLOB_REAP_INTERVAL_MS = 10 * 60_000;

// S6/A5 #5 low-disk guard default: refuse new uploads below 256 MiB of free
// disk so a full disk can never compromise SQLite/WAL durability mid-commit.
// Configurable via the maintenance options; 0 disables the guard.
export const DEFAULT_LOW_DISK_HEADROOM_BYTES = 256 * 1024 * 1024;

export interface RuntimeMaintenance {
  blobReapIntervalMs: number;
  /**
   * Back-compat alias for the named 'abandoned-upload' policy (S6/A5): kept on
   * the surface so legacy configs keep working, but it is the SAME knob as
   * `blobRetention.abandonedUploadTtlMs` — validateMaintenanceOptions folds an
   * explicit scalar into the policy and the returned value always mirrors the
   * policy (the two can never diverge).
   */
  blobReapTtlMs: number;
  logRetentionDays: number;
  logRetentionIntervalMs: number;
  /**
   * Age cutoff (days) for receipt `resultData` compaction: a receipt past the
   * cutoff keeps its commit acknowledgement but loses the stored result payload
   * (mixed-tier replay envelopes are never compacted). 0 — the default — never
   * compacts.
   */
  resultDataRetentionDays: number;
  /**
   * Minimum serialized size (UTF-8 bytes) at which `_Log.eventData` and
   * `_ActionReceipt.resultData` payloads are stored as gzip envelopes
   * (storage-envelope.ts): heavy transcript-style payloads compress ~20x.
   * Reads decode transparently across mixed plain/envelope histories, so the
   * knob is safe to enable and disable at any time. 0 — the default — writes
   * every payload exactly as before (byte-parity).
   */
  payloadCompressionMinBytes: number;
  /** Named blob retention policies (S6/A5) — the single TTL source; no scattered literals. */
  blobRetention: Readonly<BlobRetentionPolicies>;
  /** Low-disk upload guard (S6/A5 #5): refuse new uploads below this many free bytes (0 disables). */
  blobLowDiskHeadroomBytes: number;
}

interface RuntimeDatabase {
  prepare(sql: string): { run(...params: unknown[]): unknown; get(...params: unknown[]): unknown; all(...params: unknown[]): unknown[] };
  exec(sql: string): unknown;
}

interface KernelHistory {
  cursor: (args: unknown) => Promise<unknown>;
  undo: (args: unknown) => unknown;
  redo: (args: unknown) => unknown;
}

interface RuntimeKernel {
  dispatch: (args: unknown) => unknown;
  dispatchBatch: (request: unknown) => unknown;
  history?: KernelHistory;
}

interface RuntimeClock {
  add(spec: { name: string; intervalMs: number; fn: () => void }): unknown;
  stop?(): unknown;
  _schedule(): void;
}

/** The structural shape of a read-only recovery health probe result. */
interface RuntimeRecoveryProbeResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly findings?: readonly string[];
  readonly checkedAt?: string;
}

interface RuntimeApp {
  _runtimeShutdownInstalled?: boolean;
  _transportReady: Promise<unknown>;
  _shutdownStarted?: boolean;
  _startFailed?: boolean;
  _startPromise?: Promise<RuntimeApp>;
  _startupMode?: 'http' | 'headless';
  _transportAttached?: boolean;
  _maintenance: RuntimeMaintenance;
  log: FrameworkLog;
  writeQueue: { run<T>(operation: () => T): Promise<T> };
  kernel: RuntimeKernel;
  history?: unknown;
  dispatch: (args: unknown) => unknown;
  batch: (actions: unknown, options?: { principal?: unknown; clientId?: unknown; scope?: unknown }) => Promise<unknown>;
  entities: ReadonlyMap<string, LiveEntityRecord>;
  db?: RuntimeDatabase | null;
  /** The DB lifecycle owner; a file-mode adapter knows its path before its lazy open. */
  _dbAdapter?: { root?: string | null } | null;
  prepareSchema(): Promise<unknown>;
  resolveRoutes(): Promise<unknown>;
  clock: RuntimeClock;
  jobs?: { stop?(): unknown; startReaper?(): unknown };
  ephemeralExpiry?: ReturnType<typeof createEphemeralExpiry>;
  blobs?: { reap(options: BlobReapOptions): unknown };
  blobCensus?: BlobCensus;
  pendingBlobLifecycle?: { reap(): unknown; reconcile(): unknown };
  /** S1/A6 recycle seam (S6/A5): the reaper routes replaced/dangling generations through it before removing live bytes. */
  blobRecycleSeam?: { bin(deletion: { generations: readonly string[] }): Promise<unknown> } | null;
  _blobRecycle?: { root: string } | null; // the `blobRecycle` option when configured — makes seam assembly mandatory at boot (#116)
  /**
   * App-owned S1/A6 recycle assembly (S6/A5): when present, bootApplication
   * materializes `blobRecycleSeam` once the compiled census exists (the
   * recycle manager resolves backup blob names over it).
   */
  assembleBlobRecycleSeam?(): unknown;
  reconcileBlobFinalize?(db: unknown): unknown;
  reconcileEmailDelivery?(db: unknown): unknown;
  reconcileOperationalConsumers?(): unknown;
  reconcileSearchStaleness?(): unknown;
  durableEffectsRegistry?: unknown;
  httpServer?: { address(): { port?: number } | null };
  simulation?: unknown;
  sweepBlobs?: () => Promise<unknown>;
  sweepPendingBlobs?: () => Promise<unknown>;
  sweepLog?: () => Promise<unknown>;
  sweepReceiptResultData?: () => Promise<unknown>;
  ready?: Promise<unknown>;
  onShutdown(name: string, hook: () => void | Promise<void>, options?: { timeoutMs?: number }): void;
  _shutdownFromStartFailure?(): Promise<unknown>;
  /**
   * Optional read-only recovery/backup health probe (the sqlite adapter's
   * `probeRecovery` or a backup/recovery manager's `probe`). When configured,
   * bootApplication runs it before any writer is admitted so a corrupt
   * database fails closed instead of serving a broken committed log.
   */
  probeRecovery?(): RuntimeRecoveryProbeResult | Promise<RuntimeRecoveryProbeResult>;
}

function installRuntimeShutdown(app: RuntimeApp): void {
  if (app._runtimeShutdownInstalled) return;
  installGracefulShutdown(app as never);
  app._runtimeShutdownInstalled = true;
  app.onShutdown('job queue', () => void app.jobs?.stop?.(), { timeoutMs: 1000 });
  app.onShutdown('ephemeral expiry', () => void app.ephemeralExpiry?.stop(), { timeoutMs: 1000 });
  app.onShutdown('clock', () => void app.clock?.stop?.(), { timeoutMs: 1000 });
}

function wireMutationSurface(app: RuntimeApp): (args: unknown) => unknown {
  const dispatch = (args: unknown) =>
    withLog(app.log, () => app.writeQueue.run(() => app.kernel.dispatch(bindAnnotatedTextScope(app, args as never))));
  app.dispatch = dispatch;
  const kernelHistory = app.kernel.history as KernelHistory | undefined;
  app.history = kernelHistory && Object.freeze({
    cursor: kernelHistory.cursor,
    undo: (args: unknown) => withLog(app.log, () => app.writeQueue.run(() => kernelHistory.undo(args))),
    redo: (args: unknown) => withLog(app.log, () => app.writeQueue.run(() => kernelHistory.redo(args))),
  });
  // The HTTP skin receives a private queued dispatcher, not a cursor capability.
  // Reading and moving happen under one package write-queue turn.
  if (kernelHistory) {
    installHistoryHttpDispatcher(app as never, ((command: string, args: Record<string, unknown>) => withLog(app.log, () => app.writeQueue.run(async () => {
      const cursor = await kernelHistory.cursor(args);
      return (kernelHistory as unknown as Record<string, (args: unknown) => unknown>)[command]({ ...args, revision: (cursor as { revision?: unknown }).revision });
    }))) as never);
  }
  const dispatchBatch = (request: unknown) => withLog(app.log, () => app.writeQueue.run(() => app.kernel.dispatchBatch(request)));
  installBatchHttpDispatcher(app as never, dispatchBatch as never);
  app.batch = async (actionsOrFactory: unknown, { principal, clientId, scope }: { principal?: unknown; clientId?: unknown; scope?: unknown } = {}) =>
    withLog(app.log, () => app.writeQueue.run(() => {
      const actions = typeof actionsOrFactory === 'function'
        ? actionsOrFactory()
        : actionsOrFactory;
      if (actions && typeof (actions as { then?: unknown }).then === 'function') {
        throw new TypeError('app.batch action factory must return a synchronous action array');
      }
      if (!Array.isArray(actions)) {
        throw new TypeError('app.batch requires an action array or synchronous action-array factory');
      }
      return app.kernel.dispatchBatch({ actionId: randomUUID(), actions, principal, clientId, scope });
    }));
  return dispatch;
}


function bindAnnotatedTextScope(app: RuntimeApp, args: Record<string, unknown> | null | undefined): Record<string, unknown> | null | undefined {
  if (!args?.type || !args?.payload || typeof args.payload !== 'object') return args;
  const type = args.type as string;
  const entity = [...app.entities.values()].find((candidate) => type.startsWith(`${candidate.name}.`));
  const annotatedFields = entity && Object.entries(entity.fields as Record<string, FieldDescriptor>).filter(([, field]) => field.kind === 'annotatedText');
  if (!annotatedFields?.length || !entity) return args;
  const operationType = annotatedFields.find(([name]) => type === `${entity.name}.${name}.operation`)
    ?? annotatedFields[0];
  if (type !== `${entity.name}.create` && type !== `${entity.name}.update` && type !== `${entity.name}.remove`
    && type !== `${entity.name}.annotatedText.retire` && type !== `${entity.name}.${operationType[0]}.operation`) return args;
  const id = (args.payload as Record<string, unknown>).id;
  if (typeof id !== 'string' || !id) return args;
  const row = type === `${entity.name}.create`
    ? args.payload
    : rawRow(app.db, entity.name, id);
  if (!row) return args;
  const scope = owningScopeForContributedField(entity, row as Record<string, unknown>, operationType[0]);
  return scope === null ? args : { ...args, scope };
}

function engageMaintenance(app: RuntimeApp, log: FrameworkLog): void {
  const options = app._maintenance;
  if (app.blobs) {
    app.sweepBlobs = () => app.writeQueue.run(() =>
      app.blobs!.reap({
        // The named 'abandoned-upload' policy (S6/A5) is the SINGLE authority
        // for the orphan TTL — the legacy blobReapTtlMs scalar is its alias and
        // can never diverge (validateMaintenanceOptions folds it into the
        // policy).
        ttl: retentionMs(options.blobRetention, 'abandoned-upload'),
        census: app.blobCensus ?? EMPTY_BLOB_CENSUS,
        // The named 'replaced-generation' policy (S6/A5): replaced generations
        // are reclaimed only once this retention window has elapsed.
        replacedRetentionMs: retentionMs(options.blobRetention, 'replaced-generation'),
        // Route replaced/dangling generations through the S1/A6 recycling bin
        // (S6/A5 #4) when the app owns a recycle seam.
        ...(app.blobRecycleSeam ? { recycle: app.blobRecycleSeam } : {}),
      })
    );
    app.clock.add({
      name: 'blob-reaper',
      intervalMs: options.blobReapIntervalMs,
      fn: () => void app.sweepBlobs!().catch((err) => log.warn('system', 'blob reap failed', { err })),
    });
  }
  if (app.pendingBlobLifecycle) {
    app.sweepPendingBlobs = () => app.writeQueue.run(() => app.pendingBlobLifecycle!.reap());
    app.clock.add({
      name: 'pending-blob-reaper',
      intervalMs: options.blobReapIntervalMs,
      fn: () => void app.sweepPendingBlobs!().catch((err) => log.warn('system', 'pending blob reap failed', { err })),
    });
  }
  if (options.logRetentionDays > 0) {
    app.sweepLog = () => app.writeQueue.run(async () => {
      const cutoff = new Date(Date.now() - options.logRetentionDays * 86_400_000).toISOString();
      await retentionPrune(app.db as never, cutoff);
      (app.db as RuntimeDatabase).prepare('DELETE FROM _ProjectedCursor WHERE lastSeq = 0').run();
    });
    app.clock.add({
      name: 'log-reaper',
      intervalMs: options.logRetentionIntervalMs,
      fn: () => void app.sweepLog!().catch((err) => log.warn('system', 'log retention sweep failed', { err })),
    });
  }
  if (options.resultDataRetentionDays > 0) {
    app.sweepReceiptResultData = () => app.writeQueue.run(() => {
      const cutoff = new Date(Date.now() - options.resultDataRetentionDays * 86_400_000).toISOString();
      const compacted = compactReceiptResultData(app.db as never, cutoff);
      if (compacted > 0) log.info('system', 'receipt resultData compaction', { compacted });
    });
    app.clock.add({
      name: 'receipt-result-compactor',
      intervalMs: options.logRetentionIntervalMs,
      fn: () => void app.sweepReceiptResultData!().catch((err) => log.warn('system', 'receipt resultData compaction sweep failed', { err })),
    });
  }
}

async function bootApplication(app: RuntimeApp): Promise<RuntimeApp> {
  const log = app.log ?? getLog();
  // When HTTP was selected, fail the same boot promise on bind errors before
  // acquiring the durable/background owners.
  await app._transportReady;
  if (app._shutdownStarted) return app;
  await app.resolveRoutes();
  if (app._shutdownStarted) return app;

  // Optional recovery/backup probe. When an app wires one (e.g. the sqlite
  // adapter's read-only file probe, or a backup/recovery manager), boot runs it
  // BEFORE the kernel and any writer, so a database that needs recovery fails
  // closed instead of serving a commit log SQLite cannot be trusted to keep.
  // A probe failure is a boot failure, never a degradation.
  const probeRecovery = typeof app.probeRecovery === 'function' ? app.probeRecovery : null;
  let probed = false;
  const runRecoveryProbe = async () => {
    probed = true;
    let probeResult: RuntimeRecoveryProbeResult;
    try {
      probeResult = await probeRecovery!();
    } catch (err) {
      log.error('system', 'recovery probe threw during boot', { err });
      throw err;
    }
    if (probeResult && probeResult.ok === false) {
      const reason = probeResult.reason ?? 'recovery probe reported an unhealthy database';
      const findings = probeResult.findings ?? [];
      log.error('system', 'recovery probe failed — refusing to boot', { reason, findings });
      throw new Error(`recovery probe failed: ${reason}${findings.length > 0 ? ` (${findings.join('; ')})` : ''}`);
    }
  };

  // A database whose path is already known must be integrity-checked BEFORE
  // prepareSchema() runs DDL/migrations, so a corrupt file fails closed before
  // anything writes to it. An installed handle (including :memory:) or a
  // file-mode adapter's owned root counts as known; a lazy adapter's path is
  // known from its root even before the handle opens (its file probe treats a
  // not-yet-created file as healthy). Memory-only/handle-less apps keep the
  // probe after schema so no file path is ever inferred for them.
  const dbPathKnown = Boolean(
    (app.db && typeof app.db.exec === 'function')
    || (typeof app._dbAdapter?.root === 'string' && app._dbAdapter.root.length > 0),
  );
  if (probeRecovery && dbPathKnown) await runRecoveryProbe();
  if (app._shutdownStarted) return app;
  if (app.db && typeof app.db.exec === 'function') await app.prepareSchema();
  if (app._shutdownStarted) return app;
  if (probeRecovery && !probed) await runRecoveryProbe();
  if (app._shutdownStarted) return app;

  app.kernel = buildKernel(app) as unknown as RuntimeKernel;
  const dispatch = wireMutationSurface(app);

  // S6/A5 #4 + #116: materialize the app's S1/A6 recycle seam now that the
  // compiled blob census exists (the recycle manager resolves backup blob
  // names over it). When `blobRecycle` is configured the seam is mandatory:
  // assembly failure fails boot closed; unconfigured apps stay warn-only.
  if (!app.blobRecycleSeam && typeof app.assembleBlobRecycleSeam === 'function') {
    try {
      app.assembleBlobRecycleSeam();
    } catch (err) {
      if (app._blobRecycle) throw new Error(`blob recycle seam assembly failed: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      log.warn('system', 'blob recycle seam assembly failed — replaced/deleted generations will not route through the recycling bin', { err });
    }
  }

  if (app.db) {
    if (typeof app.db.exec === 'function') {
      pruneInactiveScheduleReceipts({ db: app.db as never, entities: app.entities as never });
    }
    startClockTriggers({ db: app.db as never, entities: app.entities as never, dispatch, clock: app.clock as never });
    app.simulation = startSimulation({
      db: app.db as never,
      entities: app.entities,
      dispatch,
      clock: app.clock as never,
    });
  }

  // Cursor-backed recovery is durability work, not maintenance: a failed sweep
  // means a committed mutation may never reach its projection/ledger/effect.
  // Collect every failure, run the remaining sweeps so the report is complete,
  // then refuse to serve. Only genuinely best-effort work (pending-blob lifecycle below) stays warn-and-continue.
  const bootReconcileFailures: Array<{ name: string; err: unknown }> = [];
  // Fail-closed applies to conforming durable handles — ones with the driver's
  // `exec` surface and therefore framework tables to reconcile. An injected
  // non-conforming stub (e.g. a handle whose prepare always throws to exercise
  // the dispatch error renderer) has no durable schema; its sweep failures keep
  // the historical warn-only degradation rather than blocking a synthetic app.
  const conformingBootDb = Boolean(app.db && typeof app.db.exec === 'function');
  const failBootReconcile = (name: string, err: unknown) => {
    if (!conformingBootDb) {
      log.warn('system', `${name} recovery sweep failed`, { err });
      return;
    }
    bootReconcileFailures.push({ name, err });
    log.error('system', `${name} recovery sweep failed`, { err });
  };

  try {
    await app.writeQueue.run(() => reconcileProjectedRecovery(app.db as never, app.entities as never));
  } catch (err) {
    failBootReconcile('projected.async', err);
  }
  if (app._shutdownStarted) return app;
  const reconcileBlobFinalize = app.reconcileBlobFinalize;
  if (app.db && reconcileBlobFinalize) {
    try {
      await app.writeQueue.run(() => reconcileBlobFinalize(app.db));
    } catch (err) {
      failBootReconcile('blob.finalize', err);
    }
  }
  const pendingBlobLifecycle = app.pendingBlobLifecycle;
  if (pendingBlobLifecycle) {
    try {
      await app.writeQueue.run(() => pendingBlobLifecycle.reconcile());
    } catch (err) {
      log.warn('system', 'pending blob lifecycle recovery sweep failed', { err });
    }
  }
  if (app._shutdownStarted) return app;
  const reconcileEmailDelivery = app.reconcileEmailDelivery;
  if (app.db && reconcileEmailDelivery) {
    try {
      await app.writeQueue.run(() => reconcileEmailDelivery(app.db));
    } catch (err) {
      failBootReconcile('email', err);
    }
  }
  const reconcileOperationalConsumers = app.reconcileOperationalConsumers;
  if (app.db && reconcileOperationalConsumers) {
    try {
      await app.writeQueue.run(() => reconcileOperationalConsumers());
    } catch (err) {
      failBootReconcile('operational consumers', err);
    }
  }
  if (app._shutdownStarted) return app;
  // Search staleness is cursor-backed: replay any _Log row committed before a
  // crash in the commit→notify window so the source-change ledger is complete
  // before the app serves searches.
  const reconcileSearchStaleness = app.reconcileSearchStaleness;
  if (app.db && reconcileSearchStaleness) {
    try {
      await app.writeQueue.run(() => reconcileSearchStaleness());
    } catch (err) {
      failBootReconcile('search staleness', err);
    }
  }
  if (app._shutdownStarted) return app;
  const durableEffectsRegistry = app.durableEffectsRegistry;
  if (app.jobs && durableEffectsRegistry) {
    try {
      await app.writeQueue.run(() =>
        reconcileDurableEffects(app.db as never, {
          durableEffectsRegistry: durableEffectsRegistry as never,
          jobs: app.jobs as never,
        }),
      );
    } catch (err) {
      failBootReconcile('effect.durable', err);
    }
  }

  // Fail closed BEFORE maintenance, reapers, clocks, or the "serving" log line.
  // startApplication's catch marks the app failed and runs the start-failure
  // shutdown path, so no half-recovered app can answer a request.
  if (bootReconcileFailures.length > 0) {
    const detail = bootReconcileFailures
      .map(({ name, err }) => `${name}: ${err instanceof Error ? err.message : String(err)}`)
      .join('; ');
    throw new Error(`boot reconciliation failed: ${detail}`);
  }

  engageMaintenance(app, log);
  app.jobs?.startReaper?.();
  app.ephemeralExpiry?.start((action, stillDue) => withLog(app.log, () => app.writeQueue.run(
    () => (stillDue() ? app.kernel.dispatch(bindAnnotatedTextScope(app, action as never)) : null),
  )) as Promise<unknown>);
  app.clock._schedule();
  log.info('system', app.httpServer
    ? `server listening on port ${app.httpServer.address()?.port}`
    : 'application started');
  return app;
}

export function startApplication(app: RuntimeApp): Promise<RuntimeApp> {
  // A start call is an idempotent read of the singular boot promise. Callers
  // must not need to reach into the private promise to await application boot.
  if (app._startFailed && app._startPromise) return app._startPromise;
  if (app._shutdownStarted) {
    return Promise.reject(new Error('application has been shut down and cannot be started again'));
  }
  if (app._startPromise) return app._startPromise;

  app._startupMode = app._transportAttached ? 'http' : 'headless';
  installRuntimeShutdown(app);
  app._startPromise = (withLog(app.log, () => bootApplication(app)) as Promise<RuntimeApp>).catch(async (err) => {
    app._startFailed = true;
    if (!app._shutdownStarted) await app._shutdownFromStartFailure?.();
    throw err;
  }) as Promise<RuntimeApp>;
  app.ready = app._startPromise;
  return app._startPromise;
}

export const maintenanceDefaults: Readonly<RuntimeMaintenance> = Object.freeze({
  blobReapIntervalMs: BLOB_REAP_INTERVAL_MS,
  // The abandoned-upload TTL is a named policy (S6/A5) — the scalar remains for
  // back-compat, defaulting from the policy so no TTL literal lives here.
  blobReapTtlMs: blobRetentionDefaults.abandonedUploadTtlMs,
  logRetentionDays: 0,
  logRetentionIntervalMs: BLOB_REAP_INTERVAL_MS,
  resultDataRetentionDays: 0,
  payloadCompressionMinBytes: 0,
  blobRetention: blobRetentionDefaults,
  blobLowDiskHeadroomBytes: DEFAULT_LOW_DISK_HEADROOM_BYTES,
});

export function validateMaintenanceOptions(options: RuntimeMaintenance): Readonly<RuntimeMaintenance> {
  for (const name of ['blobReapIntervalMs', 'logRetentionIntervalMs'] as const) {
    const value = options[name];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new TypeError(`${name} must be a finite number greater than zero`);
    }
  }
  for (const name of ['blobReapTtlMs', 'logRetentionDays', 'resultDataRetentionDays', 'payloadCompressionMinBytes'] as const) {
    const value = options[name];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new TypeError(`${name} must be a finite non-negative number`);
    }
  }
  // The named retention policies (S6/A5) validate centrally in
  // blob-retention.ts; absent → the shared defaults.
  let blobRetention = validateBlobRetentionPolicies(options.blobRetention);
  // S6/A5 #21: the legacy scalar blobReapTtlMs is an ALIAS of the named
  // 'abandoned-upload' policy — the policy is the single authority, so the two
  // can never diverge. An explicitly-set scalar (a legacy spelling of the same
  // knob) folds INTO the policy; a scalar that conflicts with an explicitly-set
  // policy value is a config error (fail closed).
  const explicitScalar = options.blobReapTtlMs !== maintenanceDefaults.blobReapTtlMs;
  const explicitPolicyValue = options.blobRetention !== maintenanceDefaults.blobRetention
    && options.blobRetention?.abandonedUploadTtlMs !== undefined;
  if (explicitScalar && explicitPolicyValue && options.blobReapTtlMs !== options.blobRetention!.abandonedUploadTtlMs) {
    throw new TypeError(
      "blobReapTtlMs is an alias of blobRetention.abandonedUploadTtlMs — the two are the same knob and must agree",
    );
  }
  if (explicitScalar) {
    blobRetention = validateBlobRetentionPolicies({ ...blobRetention, abandonedUploadTtlMs: options.blobReapTtlMs });
  }
  const blobLowDiskHeadroomBytes = options.blobLowDiskHeadroomBytes ?? maintenanceDefaults.blobLowDiskHeadroomBytes;
  if (typeof blobLowDiskHeadroomBytes !== 'number' || !Number.isFinite(blobLowDiskHeadroomBytes) || blobLowDiskHeadroomBytes < 0) {
    throw new TypeError('blobLowDiskHeadroomBytes must be a finite non-negative number of bytes (0 disables the guard)');
  }
  return Object.freeze({
    blobReapIntervalMs: options.blobReapIntervalMs,
    // The mirror of the policy: always retentionMs(blobRetention,
    // 'abandoned-upload') — the alias value can never diverge from the policy.
    blobReapTtlMs: retentionMs(blobRetention, 'abandoned-upload'),
    logRetentionDays: options.logRetentionDays,
    logRetentionIntervalMs: options.logRetentionIntervalMs,
    resultDataRetentionDays: options.resultDataRetentionDays,
    payloadCompressionMinBytes: options.payloadCompressionMinBytes,
    blobRetention,
    blobLowDiskHeadroomBytes,
  });
}
