import './auth/auth-plugin.ts';

// Node-only capabilities used to assemble and operate a Workbench application.
// Declaration grammar stays at `workbench`; the zero-import browser runtime
// stays at `workbench/client`. This module deliberately does not expose the
// ambient database, raw kernel, or raw DDL machinery.

export {
  sessionCookie,
  sessionPrincipalOf,
  sessionTokenOf,
  apiKeyPrincipalOf,
  parseCookies,
  SESSION_COOKIE,
} from './auth/session.ts';
export {
  createInvitationApi,
} from './auth/invitation.ts';
export { createAccessRequestApi } from './auth/access-request.ts';
export { createAuthIdentityApi } from './auth/identity-runtime.ts';
export { createAuthAccessApi } from './auth/access-runtime.ts';
export { AccessRequest } from './auth/entities.ts';
export { adoptAuthData } from './auth/adoption.ts';
export { emailSeam, noopTransport } from './email-seam.ts';
export {
  frameworkTableNames,
  declaredTableNames,
  // App-lint helper: fail closed when SQL names a framework-owned table.
  assertNoFrameworkTableSql,
  buildSchemaInventory,
  type SchemaInventory,
  type SchemaInventoryDb,
} from './schema-table-census.ts';
export { matchRoute } from './http-route-match.ts';
export { serveStatic } from './views.ts';
// Web Fetch / Bun.serve adapter over the same HTTP/auth spine as listen().
export { createFetchHandler, createBunServerHandlers, createBunWebSocketAdapter } from './serve.ts';
export { createJobQueue } from './job-queue.ts';
export { createBlobStore } from './blob-store.ts';
export { compileBlobCensus, EMPTY_BLOB_CENSUS } from './blob-census.ts';
export { runMigrations } from './migrations.ts';
// DDL helpers so app authors can set up schema through workbench/server alone —
// they never need the private build/internal.mjs entrypoint.
export { executeDDL, executeFrameworkDDL } from './ddl.ts';
export {
  defineSqliteSchema,
  // Adopt pre-existing app-owned tables/indexes as declaration-only census
  // knowledge. Bun/Node apps (e.g. scope2) set up their schema entirely through
  // workbench/server — no private build/internal.mjs reach-through required.
  adoptExternalTables,
  type AdoptableDb,
  type AdoptedExternalTables,
  type AdoptExternalTablesOptions,
  type SqliteSchemaDescription,
} from './sqlite-schema.ts';
export { createSchemaReport, type SchemaReport, type SchemaReportObject, type SchemaLifecyclePhase } from './schema-report.ts';
export { deterministicActionId, dispatchOrThrow, upsertEntityRow, type EntitySyncApp, type EntitySyncDispatchRequest, type EntitySyncDispatchResult } from './entity-sync.ts';
export { createWorkbenchTestHarness, type WorkbenchTestHarness, type WorkbenchTestHarnessOptions } from './test-harness.ts';
export { describeEntityStorage, describeSqliteStorage } from './sqlite-storage-description.ts';
export { readSeq as readCommittedCursor } from './committed-log.ts';
export { createLiveDelivery } from './live-delivery-public.ts';
export { createLiveDeliveryHttpHandler } from './live-delivery-http.ts';
// App-safe operational consumer admin — inspect retry waits and retry terminal failures.
// Consumers are registered via `workbench({ operationalConsumers: [...] })` and
// reconciled automatically. See `defineOperationalEvent` / `operationalConsumer`
// in the root package for declaration.
export { operationalConsumerAdmin } from './operational-consumer.ts';
// Advanced: creates a runner for post-commit effects declared via
// `postCommitEffect()` in action handlers. In normal app usage the runner is
// auto-created at `app.postCommitEffects` when a database is configured; this
// export is for custom wiring only.
export { createPostCommitEffectRunner } from './post-commit-effects.ts';
export { pendingBlobStager, declaredBlobField, readClaimedBlob, claimedBlobLifecycle, stagedBlobReader } from './pending-blob.ts';
export {
  readBlob,
  readBlobStream,
  BlobReadDeniedError,
  parseByteRange,
  serveAuthorizedBlob,
  handleAuthorizedBlobRequest,
  type ReadBlobArgs,
  type ReadBlobStreamArgs,
  type ParsedByteRange,
  type ParsedByteRangeResult,
  type BlobMediaMetadata,
  type ServeAuthorizedBlobArgs,
} from './authorized-blob-read.ts';
export { BlobSlotNotFoundError, BlobTooLargeError } from './fs-blobs.ts';
export { createHistoryReader } from './history-read.ts';
// Search plugins are server-only: they receive constrained source and
// index capabilities, never a raw application database handle.
export {
  createSearchPluginRegistry,
  createSearchSourceReader,
} from './search-plugin.ts';
export { createSearchOwnedIndexCapability } from './index-capability.ts';
export { createVectorPlugin } from './vector-plugin.ts';
