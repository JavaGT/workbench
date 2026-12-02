// Application-integrated live delivery. This is intentionally not a server
// export: the app supplies its own entity registry and authorization engine,
// while callers provide only transport policy and declared aggregate snapshots.



import { createOwnedLiveDelivery } from './live-delivery-public.mjs';
import { createLiveDeliveryHttpHandler } from './live-delivery-http.mjs';
import { createLiveDeliveryWebSocket } from './live-delivery-websocket.mjs';
import { mayVerb } from './row-grant.mjs';

import { validatePrincipalSnapshotDeclarations } from './principal-snapshot-delivery.mjs';

import { collapseForAdmission,                } from './principal.mjs';
import { createExternalWriteWitness } from './external-write-witness.mjs';
import { tryParseScopeKey } from './scope-handle.mjs';


import { DEFAULT_MAX_CATCHUP_BYTES, DEFAULT_MAX_CATCHUP_EVENTS } from './committed-log.mjs';




// How often the delivery lane asks SQLite whether another connection committed.
// A poll, not a watcher: SQLite publishes no cross-process notification for this,
// and one PRAGMA on a cached statement costs far less than a filesystem watcher's
// wakeups. Two seconds bounds how long a client can show a row that an external
// writer already changed.
const EXTERNAL_WRITE_SAMPLE_MS = 2_000;










































export function attachApplicationLiveDelivery(app                    , {
  principalOf,
  path = '/live-delivery',
  maxSubscriptions = 100,
  snapshots,
  principalSnapshots,
  principalSnapshotAuthorize,
  maxCatchupEvents,
  maxCatchupBytes,
  authorization,
  authorizationDependencies,
}                                )                     {
  if (app._startPromise || app._startupMode || app._transportAttached) {
    throw new Error('live delivery must be attached before application startup');
  }
  if (app._applicationLiveDelivery) throw new Error('live delivery is already attached');
  if (!app.db) throw new Error('live delivery requires an application database');
  validatePrincipalSnapshotDeclarations(principalSnapshots         , app.schema         );

  // Two-valued admission collapse (S5/A1), applied at the application delivery
  // seam — the ONE boundary a revoked/expired/disabled principal could reach a
  // transport as a real non-active status. Both skins resolve the caller here:
  // HTTP bootstrap/catchup/SSE and the WebSocket upgrade. A non-'active'
  // principal enters delivery as the canonical `anonymous`, so re-authorization
  // (mayVerb / the grant) and subscription presence never see a real non-active
  // status — a revoked caller is admitted exactly as an unauthenticated one
  // (no status oracle). The REAL status stays on the pre-collapse principal for
  // statusOf() — the audit reader.
  const principalOfAdmitted = async (request                 ) => collapseForAdmission(await principalOf(request));
  const owned = createOwnedLiveDelivery({
    db: app.db                ,
    entities: (name        , declaration          ) => declaration === undefined ? app.entities.get(name) : app.entity(declaration),
    mayVerb: (entity                  , verb        , row                                            , principal           ) => mayVerb(entity         , verb, row, principal),
    // The app's injected authorization adapter (S5/A2) owns subscription
    // admission + re-authorization on this seam too; without one the framework
    // mayVerb engine runs, unchanged.
    authorization,
    snapshots,
    principalSnapshots,
    principalSnapshotAuthorize,
    schema: app.schema,
    log: app.log,
    maxCatchupEvents,
    maxCatchupBytes,
    // Ordinary lifecycle envelopes omit actionId (public receipt privacy).
    // Annotated-text fold envelopes attach actionId themselves for own-echo.
    includeActionId: false,
  });
  // Composite journal plans (#122) come from the owned delivery's single
  // compilation of the declared snapshots; the commit pipeline routes journal
  // entries from them. The patch lane itself is owned INSIDE the delivery
  // (one ledger, one compilation); no second lane is created here.
  // One budget source (#332): createOwnedLiveDelivery validated the budgets above; store the effective values on the app so /events-since reads the same config (boundedSinceRows) — no second source.
  app.maxCatchupEvents = maxCatchupEvents ?? DEFAULT_MAX_CATCHUP_EVENTS;
  app.maxCatchupBytes = maxCatchupBytes ?? DEFAULT_MAX_CATCHUP_BYTES;
  app._compositeJournalPlans = owned.patchPlans?.size ? owned.patchPlans : null;
  app._compositeAuthorizationDependencies = authorizationDependencies ?? null;
  const handler = createLiveDeliveryHttpHandler({
    delivery: owned.delivery,
    principalOf: principalOfAdmitted,
    path,
    maxSubscriptions,
    log: app.log,
  });

  // The WebSocket transport is mounted at listen() time, when the httpServer
  // exists. It is a pure upgrade skin over the SAME owned core — one committed
  // authority, SSE and WebSocket skins both present it. SSE rides the request
  // chain at `path` (+ `/bootstrap`, `/events`); the WebSocket upgrade mounts
  // at `<path>/events`, so a browser WebSocket and an EventSource coexist on
  // the same URL without a second delivery machine.
  let wsTransport                                                        = null;

  app._applicationLiveDelivery = Object.freeze({
    consumer: owned.consumer,
    handler,
    path,
    wake: owned.delivery.wake,
    // The committed-event core behind the public delivery protocol. Exposed so
    // the app can register S5/A5 onRevocation listeners (e.g. the S4/A2 search
    // staleness bridge) against the SAME core the SSE/WebSocket skins present.
    core: owned.core,
    // The transport-neutral delivery protocol (#122): hosts and tests may
    // drive bootstrap/catchup directly, including the unadvertised
    // snapshot-patch capability lane. Same authority as the HTTP skins.
    delivery: owned.delivery,
    close: owned.close,
    mountWebSocket: (httpServer                                                   ) => {
      if (!wsTransport) {
        wsTransport = createLiveDeliveryWebSocket(httpServer, {
          path: `${path}/events`,
          core: owned.core,
          principalOf: principalOfAdmitted,
          resolveEntity: (name        ) => app.entities.get(name),
          mayVerb: (entity                  , verb        , row                                            , principal           ) => mayVerb(entity         , verb, row, principal),
          authorization,
          db: app.db                ,
          ready: () => Promise.resolve(app.ready),
          log: app.log,
        });
      }
      return wsTransport;
    },
  });
  // Commits made by another connection — a maintenance script, an import, a job
  // holding its own database handle — reach no _Log row, so no commit-path
  // consumer can announce them and connected clients keep showing what they last
  // received. The witness reads SQLite's own `data_version`, which moves only for
  // commits on other connections, so a framework commit can never trigger it.
  //
  // It cannot say which rows or scopes changed, so it does not try: it asks every
  // subscribed entity to resync through the envelope the delivery lane already
  // uses. Clients re-bootstrap through the one authorized snapshot route and
  // re-authorize there. No event is synthesized, nothing is folded, and no write
  // path appears — a row-level change feed would be the second machine
  // AGENTS.md rejects.
  const externalWrites = createExternalWriteWitness(app.db

   );
  app.clock?.add({
    name: 'external-write-witness',
    intervalMs: EXTERNAL_WRITE_SAMPLE_MS,
    fn: () => {
      if (!externalWrites.observe().changed) return;
      for (const name of app.entities.keys()) {
        owned.core.resyncEntity(name, (scope) => ({
          type: 'resync',
          entity: name,
          id: tryParseScopeKey(scope)?.id ?? '',
          seq: 0,
          reason: 'external-write',
        }));
      }
      app.log.warn('system', 'external write detected; resyncing subscribers', {});
    },
  });
  for (const declaration of principalSnapshots ?? []) app._principalSnapshotRuntime._registerDeclaration(declaration);
  if (principalSnapshots?.length) app._principalSnapshotRuntime._setWakeHook((declaration, principal) => {
    owned.delivery.wake(`PrincipalSnapshot:${declaration.name}/${principal.type}/${encodeURIComponent(principal.id ?? '')}`);
  });
  app.onShutdown('live delivery', async () => {
    // Release WebSocket connections first (they retract caret presence and end
    // their sockets), then the committed authority revokes remaining SSE subs.
    await wsTransport?.close();
    await owned.close();
  }, { timeoutMs: 1000 });
  return app;
}
