// Authored declaration authority for the root `workbench` entry point.
//
// The runtime is src/index.ts -> build/index.mjs. Generated via
// scripts/generate-dts.mjs into types/public/workbench-entry.d.ts and
// re-exported by the generated root index.d.ts.

export type { AnyWorkbenchEntity, BlobLifecycleOptions, ClaimedBlobRef, CommittedEvent, DeclaredBlobField, DeclaredClaimedBlob, DeclaredClaimedBlobs, DurableHistoryDescriptor, ErasureActionTargetV1, ErasureCensusRuleV1, ErasureDirectivePreparationV1, ErasureDirectiveV1, ErasureEventTargetV1, ErasurePreparationContext, ErasurePreparationReads, ErasurePreparationWrites, FailureCategory, FailureOutcome, HistoryAccess, HistoryAction, HistoryActionBatchRequest, HistoryActionRequest, HistoryOperation, HistoryTranslationRequest, OperationalCommittedMetadata, OperationalConsumer, OperationalConsumerName, OperationalDeclarationVersion, OperationalDelivery, OperationalEffectResult, OperationalEventSpec, OperationalIdempotencyKey, OperationalRetry, OperationalRetryReason, OrdinaryRegisteredProjection, OwnedResources, PostCommitEffectDeclaration, Principal, PrincipalStatus, PrincipalType, PrivateFactRegisteredProjection, ProtectedArtefactStore, RegisteredAction, RegisteredActionCommit, RegisteredProjection, WorkbenchDatabase, WorkbenchFailure, WorkbenchStatement } from './core-contracts.ts';
export type { AnnotatedTextAdmission, AnnotatedTextAdmissionDeclaration, AnnotatedTextAdmissionResult, AnnotatedTextAnnotationImage, AnnotatedTextAnnotationWording, AnnotatedTextMutationChange, AnnotatedTextOperationHandle, AnnotatedTextOperationRegion, AnnotatedTextRegionBuildInput, AnnotatedTextRegionEditDescriptor, AnnotatedTextRegionEditTransition, AnnotatedTextRegionRelativeRange } from './annotated-text-contracts.ts';
export type { WorkbenchOptions } from './workbench-options.ts';
export type { AnnotatedTextActionContext, AnnotatedTextActionContribution, AnnotatedTextActionCurrent, AnnotatedTextActionDescriptor, AnnotatedTextActionHandles, AnnotatedTextAnnotationActionValues, AnnotatedTextAnnotationDescriptor, AnnotatedTextAnnotationEntityActionDescriptor, AnnotatedTextAnnotationEntityActionHandle, AnnotatedTextAnnotationEntityRemoveActionDescriptor, AnnotatedTextAnnotationEntityRemoveActionHandle, AnnotatedTextAnnotationEntityRemoveContext, AnnotatedTextAnnotationHandle, AnnotatedTextAnnotationHandles, AnnotatedTextCapabilityHandle, AnnotatedTextCompiledActionHandle, AnnotatedTextDeclaredActionDescriptor, AnnotatedTextDomainActionHandle, AnnotatedTextFieldHandle, AnnotatedTextFieldValue, AnnotatedTextInputValues, AnnotatedTextMeasurementHandle, AnnotatedTextProtectingAnnotationDescriptor } from './annotated-text-field-contracts.ts';
export type { ActionHandle, ApplicationHttpCrudVerb, BoundWorkbenchEntity, Capability, EntityFields, EntityIndexDeclaration, EntityIndexFields, EntityRouteBuilder, EntityTarget, EventHandle, FieldDescriptor, FieldHandle, FieldMode, Gate, Handler, HandlerReq, HandlerRes, HydratedRows, QueryBuilder, QueryPredicate, RouteBuilder, WorkbenchEntity } from './entity-contracts.ts';
export { OPERATORS_BY_FIELD_TYPE, QUERY_OPERATORS } from './query-contracts.ts';
export type { QueryContract, QueryCursor, QueryDynamicFilter, QueryDynamicSort, QueryFamilyAndNode, QueryFamilyDynamicTermNode, QueryFamilyFilterExpression, QueryFamilyNotNode, QueryFamilyOrNode, QueryFamilyRequest, QueryFamilySort, QueryFieldType, QueryFilter, QueryFilterAndNode, QueryFilterExpression, QueryFilterNotNode, QueryFilterOrNode, QueryFilterTermNode, QueryInvalidationKind, QueryInvalidationSignal, QueryOperator, QueryPage, QueryPageDecision, QuerySort } from './query-contracts.ts';
export { SESSION_COOKIE, apiKeyPrincipalOf, createInvitationApi, emailSeam, matchRoute, noopTransport, parseCookies, serveStatic, sessionCookie, sessionPrincipalOf, sessionTokenOf } from './server.ts';
export type { EmailMessage, EmailSeam, EmailTransport, InvitationApi, Invitation as InvitationRecord, ServeStaticOptions } from './server.ts';
export type { AtomicExecution, AtomicOperation, AtomicOperationContext, AtomicOperationHandler } from '../atomic-operations.ts';
export { acknowledge, atomicOperation, claim, executeAtomicOperation, executeAtomicOperations, increment, isAtomicOperation, setAdd, setRemove, toggleTo } from '../atomic-operations.ts';
export type { AuditActor, AuditClassification, AuditEvent, AuditEventDetail, AuditInput, AuditMembershipDetail, AuditOutcome, AuditRetention, AuditSink, Auditor, AuditorOptions, OpaqueId, RetentionConfig } from '../audit.ts';
export { isOpaqueId, noopAuditSink, sanitizeOpaqueId } from '../audit.ts';
export type { AdmissionDecision, AdmissionReasonCode, AdmitInput, AuthorizationAdapter, ResourceCategory } from '../authorization-adapter.ts';
export { createAuthorizationAdapter } from '../authorization-adapter.ts';
export type { LogRetentionReport } from '../committed-log.ts';
export type { DecisionTraceEntry } from '../decision-trace.ts';
export type { DenialAuditor, DenialAuditorOptions, DenialInput } from '../denial-log.ts';
export type { DataTier, EntityTier, HistoryMode, HistoryVerb, HistoryVerbMode, ResolvedTier } from '../field.ts';
export { TIER_DESCRIPTIONS, isDataTier, isEntityTier, normalizeTierDeclaration, tierOf } from '../field.ts';
export type { OperationCategory } from '../operation.ts';
export type { ForbiddenError } from '../outcome.ts';
export { failure, failureOutcome, forbidden, isWorkbenchFailure } from '../outcome.ts';
export type { ProjectPurgeDisposition } from '../owned-resource-purge.ts';
export { projectionSourcePhysical } from '../principal-snapshot-declaration.ts';
export type { PrincipalSnapshotAccessTrigger, PrincipalSnapshotAuthorize } from '../principal-snapshot-delivery.ts';
export { UnknownPrincipalStatusError, anonymous, collapseForAdmission, statusOf } from '../principal.ts';
export type { CompiledQueryFamily, DynamicValueType, ExecuteQueryFamilyOptions, QueryFamilyDeclaration } from '../query-family.ts';
export { createQueryFamilyRegistry, queryFamilyDependencies } from '../query-family.ts';
export type { CompiledQueryAggregate, QueryAggregateContract, QueryAggregateMeasure, QueryAggregateOperation, QueryAggregateResult, QueryAggregateSort } from '../entity/query-aggregate.ts';
export { compileQueryAggregate, executeQueryAggregate, QUERY_AGGREGATE_MAX_DIMENSIONS, QUERY_AGGREGATE_MAX_LIMIT, QUERY_AGGREGATE_MAX_MEASURES, QUERY_AGGREGATE_MAX_OFFSET, QUERY_AGGREGATE_MAX_SORTS, QUERY_AGGREGATE_OPERATIONS } from '../entity/query-aggregate.ts';
export type { CompileQueryContractOptions, CompiledQuery, ExecuteQueryPageOptions, PendingQueryWrite, QueryDependency } from '../query-scoped-read.ts';
export { QueryContentionError, QueryScopedReadError, acceptQueryPage, queryAuthorizationFields, readCommittedRevision, withReadSnapshot } from '../query-scoped-read.ts';
export type { KeyedRateLimiter } from '../rate-limit.ts';
export type { ReadMirrorStatementKind } from '../read-mirror.ts';
export { openReadMirror } from '../read-mirror.ts';
export { allowAnonymous, requireUser } from '../route-gate.ts';
export type { SchemaLifecyclePhase, SchemaReport, SchemaReportObject } from '../schema-report.ts';
export type { SnapshotFieldHandle, SnapshotNode, SnapshotOrder, SnapshotOutput, SnapshotRelated, SnapshotRelation, SnapshotTombstones, SnapshotUser, SnapshotUserValue, SnapshotValue } from '../snapshot.ts';
export { snapshot } from '../snapshot.ts';
export type { AnnotatedTextActionAnnotation, AnnotatedTextActionRequest, AnnotatedTextAuthoringBinding, AnnotatedTextCanonicalDocument, AnnotatedTextCreateInput, AnnotatedTextCreateSourceMeasurement, AnnotatedTextDocumentRange, AnnotatedTextExpectedOwningScope, AnnotatedTextMeasurement, AnnotatedTextMeasurementCombineInput, AnnotatedTextMeasurementCombineResult, AnnotatedTextMeasurementCombineSide, AnnotatedTextMeasurementDescriptor, AnnotatedTextMeasurementEditInput, AnnotatedTextMeasurementEditResult, AnnotatedTextMeasurementPartitionInput, AnnotatedTextMeasurementPartitionResult, AnnotatedTextMeasurementValidationInput, AnnotatedTextOperationCommand, AnnotatedTextOperationEdit, AnnotatedTextOperationPayload, AnnotatedTextOptions, AnnotatedTextOrphan, AnnotatedTextRecipientDocument, AnnotatedTextRecipientReadResult, AnnotatedTextRecipientRedaction, AnnotatedTextStructuralEndpoint, AnnotatedTextStructuralExtensionSpec } from './annotated-text-entry.ts';
export { annotatedText, annotatedTextAction, annotatedTextAnnotationAction, annotatedTextCreateAction, annotatedTextOperation, annotatedTextRetireAction, annotation, annotationAction, annotationEntityAction, annotationEntityRemoveAction, exportAnnotatedText, isRegionEditDescriptor, measurement, parseRegionEditDescriptor, protectingAnnotation, readAnnotatedTextForRecipient, registerAnnotatedTextContract, registerAnnotatedTextStructuralExtension } from './annotated-text-entry.ts';
export type { AnnotatedTextAnnotation, AnnotatedTextPosition } from './root-contracts.ts';
export type { PendingBlobClaim, PendingBlobKey, UserPrincipal } from './server-contracts.ts';
export type { BunServerHandlers, BunServerHandlersOptions, BunServerLike, BunWebSocketLike, FetchAdapterRequest, FetchHandler, FetchHandlerOptions } from './server-transport-contracts.ts';
export { createBunServerHandlers, createBunWebSocketAdapter, createFetchHandler } from './server-transport-contracts.ts';


// Names needing authored shims: CensusObjectKind CensusOwnerKind MigrationLedgerEntry FieldOptions TextFieldFactory AnnotatedTextClientEntityHandle AnnotatedTextInsertCommand AnnotatedTextDeleteCommand AnnotatedTextReplaceCommand AnnotatedTextApplyAnnotationCommand AnnotatedTextRemoveAnnotationCommand DateFieldOptions StateFieldFactory ComputedFieldFactory ProjectedFieldFactory OwnerFieldFactory ScopeClause ScopePredicate DispatchRequest BatchAction BatchActionFactory ProjectionSourceField ProjectionSourceFieldWithDirection PrincipalSnapshotJoin PrincipalSnapshotMany PrincipalSnapshotObject PrincipalSnapshotGrammar PrincipalSnapshotTransactionApi ScheduleOptions ScheduleTrigger WorkbenchLog WorkbenchClock RateLimitWindow ListenOptions AppLiveDeliveryOptions ApplicationDeliveryTestSurface ApplicationDelivery AuthorizedRowRequirement ClaimedPostCommitEffect WorkbenchApp HistorySessionOptions DurableHistoryRuntime QueryStatement
export * from './root-contracts.ts';

declare function workbench(options?: import('./workbench-options.ts').WorkbenchOptions): import('./root-contracts.ts').WorkbenchApp;
export default workbench;

export * from './root-parity-1.ts';
export * from './root-parity-2.ts';
export * from './root-parity-3.ts';
export * from './root-parity-4.ts';
export * from './root-parity-5.ts';
