export { text, boolean, date, number, json, ref, hash, blob, link, map, list, log, ephemeral, state, computed, projected, raster, polyline, vector } from './field.mjs';
export { normalizeTierDeclaration, tierOf, isDataTier, isEntityTier, DATA_TIERS, ENTITY_TIERS, TIER_DESCRIPTIONS,                                                                                                                                   } from './field.mjs';
export { annotatedText, annotation, protectingAnnotation, measurement, annotationAction, annotationEntityAction, annotationEntityRemoveAction, registerAnnotatedTextContract, registerAnnotatedTextStructuralExtension, annotatedTextAction, annotatedTextAnnotationAction, annotatedTextCreateAction, annotatedTextRetireAction, parseRegionEditDescriptor, isRegionEditDescriptor, annotatedTextOperation, exportAnnotatedText, readAnnotatedTextForRecipient } from './annotated-text-public.mjs';
export { annotatedTextClientHandle } from './annotated-text-field.mjs';
export { owner } from './owner.mjs';
export { now } from './deferred.mjs';
export { read, write, subscribe, admin, grant, deny } from './grant.mjs';
export { scope } from './scope.mjs';
export { entity } from './entity/compile.mjs';
export { action, event } from './pipeline.mjs';
export { acknowledge, atomicOperation, ATOMIC_OPERATION_KINDS, claim, executeAtomicOperation, executeAtomicOperations, increment, isAtomicOperation, setAdd, setRemove, toggleTo,                                                                                                                                        } from './atomic-operations.mjs';
export { durableHistory } from './durable-history.mjs';
export { erasureDirective, erasureDirectivePreparation } from './erasure-directive.mjs';
export { postCommitEffect } from './post-commit-effects.mjs';
export { authorizedRows } from './action-authorization.mjs';
export { User, Session, Inbox, Credential, Invitation, ApiKey, TwoFactor } from './auth/entities.mjs';
export { everyone, never, anyOf, inherit } from './scope-sql.mjs';
export { principal, anonymous, statusOf, collapseForAdmission, UnknownPrincipalStatusError } from './principal.mjs';
export { requireUser, allowAnonymous } from './route-gate.mjs';
export * as operations from './operation.mjs';
export { openReadMirror, ReadMirrorError,                                                     } from './read-mirror.mjs';
export { createAuthorizationAdapter,                                                                                                    } from './authorization-adapter.mjs';
export { createAuditor, noopAuditSink, isOpaqueId, sanitizeOpaqueId,                                                                                                                                                                                                                                                                } from './audit.mjs';
export { createDenialAuditor,                                                                 } from './denial-log.mjs';
export { createKeyedRateLimiter,                                                                              } from './rate-limit.mjs';
export { router } from './app.mjs';
export { createSchemaReport,                                                                       } from './schema-report.mjs';
export {
  FAILURE_CATEGORIES,
  failure,
  failureOutcome,
  forbidden,
  isWorkbenchFailure,
  sanitizeUnexpectedFailure,
} from './outcome.mjs';
export { statusForFailure } from './http-failure.mjs';
export { matchRoute } from './http-route-match.mjs';
export { serveStatic } from './views.mjs';
// Web Fetch / Bun.serve adapter — the one HTTP/auth spine exposed as a
// standard Request -> Promise<Response> handler.
export { createFetchHandler, createBunServerHandlers, createBunWebSocketAdapter } from './serve.mjs';
// Session cookie helpers — promoted to the public surface so an app hand-rolling
// its auth boundary (like projects/session.mjs) can set/clear the fail-closed
// `sid` cookie without reaching into `workbench/internal`. sessionPrincipalOf is
// the request→principal source listen() wires by default when a db is engaged;
// exporting it lets a test or bespoke transport use the same path (no second
// auth path). The internal.mjs re-export is retained.
export { sessionCookie, sessionPrincipalOf, sessionTokenOf, apiKeyPrincipalOf, parseCookies, SESSION_COOKIE } from './auth/session.mjs';
export { inc, dec, self, many, effect } from './effect-compiler.mjs';
export { schedule, tick, simulate } from './schedule.mjs';
export { machinePrincipal, isMachinePrincipal, machineAllows, machineOperations } from './machine-principal.mjs';
export { membership } from './auth/membership.mjs';
export { snapshot, object, one, keyed, select, include, orderBy, count, related, user, tombstones } from './snapshot.mjs';
export { createInvitationApi } from './auth/invitation.mjs';
export { emailSeam, noopTransport } from './email-seam.mjs';
export { defineOperationalEvent, operationalConsumer } from './operational-consumer.mjs';
export { principalSnapshot, projectionSource, projectionSourcePhysical } from './principal-snapshot-declaration.mjs';
export { principalSnapshotScope } from './principal-snapshot-scope.mjs';
export { logRetentionReport,                         } from './committed-log.mjs';
export {
  compileQueryContract,
  executeQueryPage,
  acceptQueryPage,
  overlayOptimisticQueryPage,
  readCommittedRevision,
  createQueryInvalidationHub,
  createQueryInvalidationConsumer,
  queryAuthorizationFields,
  withReadSnapshot,
  QueryScopedReadError,
  QueryContentionError,
  QUERY_OPERATORS,
  OPERATORS_BY_FIELD_TYPE,
  QUERY_PAGE_SIZE_MIN,
  QUERY_PAGE_SIZE_MAX,
  QUERY_PAGE_SIZE_CEILING,
  QUERY_OFFSET_MAX,
  QUERY_EXPRESSION_MAX_DEPTH,
  QUERY_EXPRESSION_MAX_LEAVES,
  QUERY_REGISTRATION_MAX,

























} from './query-scoped-read.mjs';
export {
  compileQueryRowFilter,


} from './query-row-filter.mjs';
export {
  compileQueryFamily,
  executeQueryFamily,
  createQueryFamilyRegistry,
  queryFamilyDependencies,
  registerQueryFamilyInvalidation,
  queryFamilyChangedSince,
  DYNAMIC_VALUE_TYPES,














} from './query-family.mjs';
export {
  compileQueryAggregate,
  executeQueryAggregate,
  QUERY_AGGREGATE_OPERATIONS,
  QUERY_AGGREGATE_MAX_DIMENSIONS,
  QUERY_AGGREGATE_MAX_MEASURES,
  QUERY_AGGREGATE_MAX_SORTS,
  QUERY_AGGREGATE_MAX_LIMIT,
  QUERY_AGGREGATE_MAX_OFFSET,






} from './entity/query-aggregate.mjs';

export { default } from './app.mjs';
