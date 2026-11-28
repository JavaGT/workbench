// Authored public entry for `workbench/server`.
//
// The runtime is still src/server.ts -> build/server.mjs. This module is the
// declaration authority: scripts/generate-dts.mjs emits types/public/server.d.ts
// (and the implementation graph it reaches into types/src/) from these
// re-exports, and writes the thin src/server.d.ts re-export surface.

export { SESSION_COOKIE, apiKeyPrincipalOf, sessionCookie, sessionPrincipalOf, sessionTokenOf } from '../auth/session.ts';
export type { BlobMediaMetadata, ParsedByteRange, ParsedByteRangeResult, ReadBlobArgs, ReadBlobStreamArgs, ServeAuthorizedBlobArgs } from '../authorized-blob-read.ts';
export { BlobReadDeniedError, handleAuthorizedBlobRequest, parseByteRange, readBlob, readBlobStream, serveAuthorizedBlob } from '../authorized-blob-read.ts';
export type { BlobCensus, BlobCensusInput, BlobErasureCategory, BlobFieldDeclaration, BlobLifecycleKind, BlobOwnership, BlobReference } from '../blob-census.ts';
export { EMPTY_BLOB_CENSUS, compileBlobCensus } from '../blob-census.ts';
export type { BlobCleanupState } from '../blob-store.ts';
export { executeDDL, executeFrameworkDDL } from '../ddl.ts';
export type { ByteStore, ByteStoreCapabilities, ByteStoreConsistency, ByteStoreDurability } from '../fs-blobs.ts';
export { BlobSlotNotFoundError, BlobTooLargeError } from '../fs-blobs.ts';
export { matchRoute } from '../http-route-match.ts';
export type { SearchIndexAuthorizerHandle, SearchIndexStatement, SearchOwnedIndexCapabilityOptions } from '../index-capability.ts';
export { createSearchOwnedIndexCapability } from '../index-capability.ts';
export type { CancelJobResult } from '../job-queue.ts';
export { createLiveDeliveryHttpHandler } from '../live-delivery-http.ts';
export type { ProjectPurgeDisposition } from '../owned-resource-purge.ts';
export type { ClaimedBlobLifecycle, ClaimedBlobLifecycleState, PendingBlobLifecycle, StagePendingBlobRequest, StagedBlobRead } from '../pending-blob.ts';
export { claimedBlobLifecycle } from '../pending-blob.ts';
export type { PostCommitEffectRunner } from '../post-commit-effects.ts';
export type { SchemaLifecyclePhase, SchemaReport, SchemaReportObject } from '../schema-report.ts';
export { createSchemaReport } from '../schema-report.ts';
export { declaredTableNames, frameworkTableNames } from '../schema-table-census.ts';
export type { SearchChange, SearchChangeKind, SearchLifecycleOutcome, SearchMaterializeResult, SearchNotification, SearchOwnedIndex, SearchOwnedObject, SearchOwnedObjectKind, SearchPlugin, SearchPluginCensus, SearchPluginCensusEntry, SearchPluginCensusObject, SearchPluginContext, SearchPluginCounts, SearchPluginHealth, SearchPluginRegistry, SearchPluginRegistryOptions, SearchPluginSearchResult, SearchPluginState, SearchRequest, SearchRetryInfo, SearchRevocationTarget, SearchSearchOutcome, SearchSourceHandle, SearchSourceInterest, SearchSourceReader } from '../search-plugin.ts';
export { createSearchPluginRegistry, createSearchSourceReader } from '../search-plugin.ts';
export type { SearchCensus, SearchEntityCensus, SearchShadowCapabilities } from '../search-reconcile.ts';
export type { AdoptExternalTablesOptions, AdoptableDb, AdoptedExternalTables, SqliteSchemaDescription } from '../sqlite-schema.ts';
export { adoptExternalTables } from '../sqlite-schema.ts';
export type { VectorGenerationManifest, VectorGenerationStatus, VectorModelSpace, VectorParentSource, VectorPlugin, VectorPluginHealth, VectorPluginOptions, VectorPluginSource, VectorPluginValidationCode, VectorStageGenerationOptions } from '../vector-plugin.ts';
export { createVectorPlugin } from '../vector-plugin.ts';
export type { ServeStaticOptions } from '../views.ts';
export { serveStatic } from '../views.ts';
export type { ClaimedBlobRef, DeclaredBlobField, DeclaredClaimedBlob, DeclaredClaimedBlobs, WorkbenchDatabase, WorkbenchStatement } from './core-contracts.ts';
export type { BlobStore, EmailMessage, EmailSeam, EmailTransport, HistoryReader, Invitation, InvitationApi, JobQueue, JobRow, LiveDelivery, LiveDeliveryActivation, LiveDeliveryBootstrap, LiveDeliveryCatchup, LiveDeliveryCursor, LiveDeliveryEntity, LiveDeliveryEnvelope, LiveDeliverySnapshot, LiveDeliverySubscription, LiveRetryReason, OperationalConsumerAdmin, OperationalFailure, OperationalRetry, PendingBlobClaim, PendingBlobKey, PendingBlobStager, ProjectRecipient, ProjectRecipientContext, ReadCommittedHistoryOptions, ReadCommittedHistoryResult, ReceiptMetadata, RecipientProjectedEvent, ScopeVisibleCheck, SearchCensusEntry, SqliteSchemaResult, SqliteStorageColumnDescription, SqliteStorageDescription, SqliteStorageForeignKeyDescription, SqliteStorageIndexDescription, SqliteStorageTableDescription, StagedPendingBlob, SubmitResultOk, UserPrincipal } from './server-contracts.ts';
export { assertNoFrameworkTableSql, createBlobStore, createHistoryReader, createInvitationApi, createJobQueue, createLiveDelivery, createPostCommitEffectRunner, declaredBlobField, defineSqliteSchema, describeEntityStorage, describeSqliteStorage, emailSeam, noopTransport, operationalConsumerAdmin, parseCookies, pendingBlobStager, readClaimedBlob, readCommittedCursor, runMigrations, stagedBlobReader } from './server-contracts.ts';
export type { BunServerHandlers, BunServerHandlersOptions, BunServerLike, BunWebSocketLike, FetchAdapterRequest, FetchHandler, FetchHandlerOptions } from './server-transport-contracts.ts';
export { createBunServerHandlers, createBunWebSocketAdapter, createFetchHandler } from './server-transport-contracts.ts';
export type { CheckConstraintDeclaration, ColumnDeclaration, ForeignKeyDeclaration, IndexDeclaration, Migration, NamespacedMigration, TableDeclaration, TriggerDeclaration, UniqueConstraintDeclaration, VirtualTableDeclaration } from './sqlite-schema-contracts.ts';
