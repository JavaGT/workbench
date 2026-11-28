// Authored public entry for `workbench/server`.
//
// The runtime is still src/server.ts -> build/server.mjs. This module is the
// declaration authority: scripts/generate-dts.mjs emits types/public/server.d.ts
// (and the implementation graph it reaches into types/src/) from these
// re-exports, and writes the thin src/server.d.ts re-export surface.

export { SESSION_COOKIE, apiKeyPrincipalOf, parseCookies, sessionCookie, sessionPrincipalOf, sessionTokenOf } from '../auth/session.ts';
export type { BlobMediaMetadata, ParsedByteRange, ParsedByteRangeResult, ReadBlobArgs, ReadBlobStreamArgs, ServeAuthorizedBlobArgs } from '../authorized-blob-read.ts';
export { BlobReadDeniedError, handleAuthorizedBlobRequest, parseByteRange, readBlob, readBlobStream, serveAuthorizedBlob } from '../authorized-blob-read.ts';
export type { BlobCensus, BlobCensusInput, BlobErasureCategory, BlobFieldDeclaration, BlobLifecycleKind, BlobOwnership, BlobReference } from '../blob-census.ts';
export { EMPTY_BLOB_CENSUS, compileBlobCensus } from '../blob-census.ts';
export type { BlobCleanupState } from '../blob-store.ts';
export type { ReceiptMetadata } from '../committed-log.ts';
export { executeDDL, executeFrameworkDDL } from '../ddl.ts';
export { emailSeam, noopTransport } from '../email-seam.ts';
export type { ByteStore, ByteStoreCapabilities, ByteStoreConsistency, ByteStoreDurability } from '../fs-blobs.ts';
export { BlobSlotNotFoundError, BlobTooLargeError } from '../fs-blobs.ts';
export type { HistoryReader } from '../history-read.ts';
export { createHistoryReader } from '../history-read.ts';
export type { FetchHandler, FetchHandlerOptions } from '../http-fetch.ts';
export { createFetchHandler } from '../http-fetch.ts';
export { matchRoute } from '../http-route-match.ts';
export type { SearchIndexAuthorizerHandle, SearchIndexStatement, SearchOwnedIndexCapabilityOptions } from '../index-capability.ts';
export { createSearchOwnedIndexCapability } from '../index-capability.ts';
export type { CancelJobResult } from '../job-queue.ts';
export type { BunServerHandlers, BunServerHandlersOptions, BunServerLike, BunWebSocketLike } from '../live-delivery-bun-ws.ts';
export { createBunServerHandlers, createBunWebSocketAdapter } from '../live-delivery-bun-ws.ts';
export { createLiveDeliveryHttpHandler } from '../live-delivery-http.ts';
export type { ProjectPurgeDisposition } from '../owned-resource-purge.ts';
export type { ClaimedBlobLifecycle, ClaimedBlobLifecycleState, PendingBlobLifecycle, PendingBlobStager, StagePendingBlobRequest, StagedBlobRead, StagedPendingBlob } from '../pending-blob.ts';
export { claimedBlobLifecycle, declaredBlobField, pendingBlobStager, readClaimedBlob, stagedBlobReader } from '../pending-blob.ts';
export type { PostCommitEffectRunner } from '../post-commit-effects.ts';
export type { SchemaLifecyclePhase, SchemaReport, SchemaReportObject } from '../schema-report.ts';
export { createSchemaReport } from '../schema-report.ts';
export { assertNoFrameworkTableSql, declaredTableNames, frameworkTableNames } from '../schema-table-census.ts';
export type { SearchChange, SearchChangeKind, SearchLifecycleOutcome, SearchMaterializeResult, SearchNotification, SearchOwnedIndex, SearchOwnedObject, SearchOwnedObjectKind, SearchPlugin, SearchPluginCensus, SearchPluginCensusEntry, SearchPluginCensusObject, SearchPluginContext, SearchPluginCounts, SearchPluginHealth, SearchPluginRegistry, SearchPluginRegistryOptions, SearchPluginSearchResult, SearchPluginState, SearchRequest, SearchRetryInfo, SearchRevocationTarget, SearchSearchOutcome, SearchSourceHandle, SearchSourceInterest, SearchSourceReader } from '../search-plugin.ts';
export { createSearchPluginRegistry, createSearchSourceReader } from '../search-plugin.ts';
export type { SearchCensus, SearchEntityCensus, SearchShadowCapabilities } from '../search-reconcile.ts';
export type { AdoptExternalTablesOptions, AdoptableDb, AdoptedExternalTables, SqliteSchemaDescription } from '../sqlite-schema.ts';
export { adoptExternalTables, defineSqliteSchema } from '../sqlite-schema.ts';
export type { VectorGenerationManifest, VectorGenerationStatus, VectorModelSpace, VectorParentSource, VectorPlugin, VectorPluginHealth, VectorPluginOptions, VectorPluginSource, VectorPluginValidationCode, VectorStageGenerationOptions } from '../vector-plugin.ts';
export { createVectorPlugin } from '../vector-plugin.ts';
export type { ServeStaticOptions } from '../views.ts';
export { serveStatic } from '../views.ts';
export type { ClaimedBlobRef, DeclaredBlobField, DeclaredClaimedBlob, DeclaredClaimedBlobs, WorkbenchDatabase, WorkbenchStatement } from './core-contracts.ts';
export type { BlobStore, EmailMessage, EmailSeam, EmailTransport, FetchAdapterRequest, Invitation, InvitationApi, JobQueue, JobRow, LiveDelivery, LiveDeliveryActivation, LiveDeliveryBootstrap, LiveDeliveryCatchup, LiveDeliveryCursor, LiveDeliveryEntity, LiveDeliveryEnvelope, LiveDeliverySnapshot, LiveDeliverySubscription, LiveRetryReason, OperationalConsumerAdmin, OperationalFailure, OperationalRetry, PendingBlobClaim, PendingBlobKey, ProjectRecipient, ProjectRecipientContext, ReadCommittedHistoryOptions, ReadCommittedHistoryResult, RecipientProjectedEvent, ScopeVisibleCheck, SearchCensusEntry, SqliteSchemaResult, SqliteStorageColumnDescription, SqliteStorageDescription, SqliteStorageForeignKeyDescription, SqliteStorageIndexDescription, SqliteStorageTableDescription, SubmitResultOk, UserPrincipal } from './server-contracts.ts';
export { createBlobStore, createInvitationApi, createJobQueue, createLiveDelivery, createPostCommitEffectRunner, describeEntityStorage, describeSqliteStorage, operationalConsumerAdmin, readCommittedCursor, runMigrations } from './server-contracts.ts';
export type { CheckConstraintDeclaration, ColumnDeclaration, ForeignKeyDeclaration, IndexDeclaration, Migration, NamespacedMigration, TableDeclaration, TriggerDeclaration, UniqueConstraintDeclaration, VirtualTableDeclaration } from './sqlite-schema-contracts.ts';
