// Plugin assembly for annotated text: registers the full
// FieldKindContribution for kind 'annotatedText' — base declaration
// hooks (DDL, owning scope, metadata: implemented in the field module
// and imported here) plus the heavy seams (crud, projection, kernel,
// admission, log codec, live delivery, caret presence, checkpoint
// codecs). This is the SOLE registration for the kind.
//
// This module exists to keep the import graph acyclic: the field
// module (declarations/DDL/metadata) must not import the seam modules
// (crud -> field, kernel -> admission -> ...), so the seam wiring lives
// here and is engaged by importing this module from the package entry
// surfaces (annotated-text-public, internal). Loading any of those
// entries registers the full plugin; loading only a leaf core module
// (e.g. entity/compile) deliberately does not — compile then fails
// closed naming the missing registration.

import { registerFieldKindContribution } from './strategy/registry.ts';
import type { FieldKindContribution } from './strategy/index.ts';
import { attachAnnotatedTextCreateMetadata, assertV9AnnotatedTextOffsetEditPayload, extractAnnotatedTextCreateImports, registerAnnotatedTextCrudHandlers } from './annotated-text-crud.ts';
import { applyAnnotatedTextReplacement, registerAnnotatedTextReplaceHandlers } from './annotated-text-replace.ts';
import { annotatedTextProjectionEventTypes, applyAnnotatedTextNativeEvent, assertAnnotatedTextNotRetired, cleanupAnnotatedTextProtectedTargets, initializeAnnotatedText } from './annotated-text-projection.ts';
import { compileComposedAnnotatedTextAction, createAnnotatedTextKernelSeam } from './annotated-text-kernel.ts';
import { createAnnotatedTextMutationAdmission } from './annotated-text-admission.ts';
import { normalizeOperatedEvent, parseStoredV16OperatedEvent, readV16Admission, serializeV16OperatedEvent } from './annotated-text-operated-event.ts';
import { acknowledgeAndPruneSnapshot, AUTHORING_STREAM_LIMITS, countLiveLeases, ensureLease, ensureStream, hashClientNonce, resolveLease, resolveStream } from './annotated-text-authoring-stream.ts';
import { tryBuildAnnotatedTextFoldEnvelopes } from './annotated-text-fold-envelope.ts';
import { authoringRedactionsForRecipient } from './annotated-text-recipient-projection.ts';
import { createAnnotatedTextCaretLive } from './annotated-text-caret-live.ts';
import { applyTextOp, canonicalTextOp, createTextState, materializeText, restoreTextCheckpoint, textCheckpoint } from './annotated-text.ts';
import { restoreTextFamily, serializeCompactTextFamilyCheckpoint } from './annotated-text-continuous.ts';
import { projectAnnotatedTextSnapshot } from './annotated-text-snapshot.ts';
import { isDeleteFact, parseDeleteFact } from './annotated-text-delete-history.ts';
import { isNativeCompensationFact, isNativeTextHistoryFact, parseNativeCompensationFact, parseNativeTextHistoryFact } from './entity/annotated-text-native-history.ts';
import { parseAnnotationTransition } from './annotated-text-transition.ts';
import type { AnnotatedTextFieldDeclaration } from './annotated-text-field-types.ts';
import { annotatedTextAuthoringStreamDDL, annotatedTextDDL } from './annotated-text-ddl.ts';
import { annotatedTextHistorySession, getAnnotatedTextCompiledMetadata, hasAnnotatedField, resolveAnnotatedTextOwningScope, validateAnnotatedTextDeclaration, validateAnnotatedTextEntityActions } from './annotated-text-field.ts';
import { markAnnotatedEntityProjection } from './annotated-text-history.ts';
import { annotatedTextDeniedPlaceholder } from './field-admission.ts';
import * as eventHandles from './event-handle.ts';

const annotatedTextAssemblyContribution = {
  kind: 'annotatedText',

  async snapshotField(context: any) {
    return projectAnnotatedTextSnapshot(context as never);
  },

  authoringStream: {
    ensureStream: (args: any) => ensureStream(args as never),
    ensureLease: (args: any) => ensureLease(args as never),
    hashClientNonce: (nonce: string) => hashClientNonce(nonce),
    resolveStream: (args: any) => resolveStream(args as never),
    resolveLease: (args: any) => resolveLease(args as never),
    acknowledgeAndPruneSnapshot: (args: any) => acknowledgeAndPruneSnapshot(args as never),
    countLiveLeases: (db: unknown, prefix: string, streamId: string) => countLiveLeases(db as never, prefix, streamId),
    limits: AUTHORING_STREAM_LIMITS,
  },

  normalizeOperated(data: unknown, context: { entity: string; field: string }) {
    return normalizeOperatedEvent(data, context);
  },

  projectRecipientSnapshot(context: any) {
    return projectAnnotatedTextSnapshot(context as never);
  },

  recipientRedactions(snapshot: unknown) {
    return authoringRedactionsForRecipient(snapshot as never);
  },

  buildFoldEnvelopes(context: any, deps: any) {
    return tryBuildAnnotatedTextFoldEnvelopes(context, deps);
  },

  createCaretLive(context: any) {
    return createAnnotatedTextCaretLive(context as never);
  },

  assertOffsetEditPayload(entity: string, fieldName: string, payload: unknown) {
    return assertV9AnnotatedTextOffsetEditPayload(entity, fieldName, payload);
  },

  compileComposedAction(declaration: any, entities: Map<string, any>, db: unknown) {
    return compileComposedAnnotatedTextAction(declaration, entities, db);
  },

  createMutationAdmission(context: { entities: Map<string, any>; registration: unknown }) {
    return createAnnotatedTextMutationAdmission(context as never);
  },

  createKernelSeam(entities: Map<string, any>) {
    return createAnnotatedTextKernelSeam(entities);
  },

  logEventCodec: {
    isVersionedProbe: (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value)
      && (value as { version?: unknown }).version === 16,
    parseStored: (text: string, context: { entity: string; field: string }) => parseStoredV16OperatedEvent(text, context),
    serialize: (envelope: unknown) => serializeV16OperatedEvent(envelope as never),
    readAdmission: (data: unknown) => readV16Admission(data),
  },

  registerCrudHandlers(context: { record: any; handlers: Record<string, any>; cursorPolicy: Record<string, string> }) {
    registerAnnotatedTextCrudHandlers(context as never);
    registerAnnotatedTextReplaceHandlers(context as never);
  },

  extractCreateImports({ entityName, fields, payload }: { entityName: string; fields: Readonly<Record<string, any>>; payload: Record<string, unknown> }) {
    return extractAnnotatedTextCreateImports(entityName, fields as never, payload);
  },

  attachCreateMetadata({ fields, imports, data }: { fields: Readonly<Record<string, any>>; imports: Record<string, unknown>; data: Record<string, unknown> }) {
    attachAnnotatedTextCreateMetadata(fields as never, imports, data);
  },

  canonicalOperation(operation: unknown) {
    return canonicalTextOp(operation);
  },

  projectionEventTypes(entityName: string, fields: Readonly<Record<string, any>>) {
    return annotatedTextProjectionEventTypes(entityName, fields as never);
  },

  projectionApply({ entityName, fields, handle, event, db }: { entityName: string; fields: Readonly<Record<string, any>>; handle: unknown; event: unknown; db: unknown }) {
    const identity = handle as { kind?: unknown; nativeName?: unknown };
    if (identity.kind === eventHandles.EventKind.native && identity.nativeName === 'replaced') {
      return applyAnnotatedTextReplacement({ name: entityName, fields: fields as never, handle: identity as never, event: event as never, db: db as never });
    }
    return applyAnnotatedTextNativeEvent({ name: entityName, fields: fields as never, handle, event, db } as never);
  },

  assertNotRetired({ entityName, fields, db, id }: { entityName: string; fields: Readonly<Record<string, any>>; db: unknown; id: unknown }) {
    assertAnnotatedTextNotRetired(db as never, entityName, fields as never, id);
  },

  initializeProjection({ entityName, fields, event, db, row, asyncSeed }: { entityName: string; fields: Readonly<Record<string, any>>; event: unknown; db: unknown; row: Record<string, unknown>; asyncSeed: boolean }) {
    return initializeAnnotatedText({ name: entityName, fields: fields as never, event, db, row, asyncSeed } as never);
  },

  cleanupOnRemove({ entityName, fields, db, id }: { entityName: string; fields: Readonly<Record<string, any>>; db: unknown; id: unknown }) {
    cleanupAnnotatedTextProtectedTargets(db as never, entityName, fields as never, id);
  },

  textStateCodec: {
    create: () => createTextState(),
    restore: (serialized: unknown) => restoreTextCheckpoint(serialized as never),
    apply: (state: unknown, operation: unknown) => applyTextOp(state as never, operation as never),
    checkpoint: (state: unknown) => textCheckpoint(state as never),
    materialize: (state: unknown) => materializeText(state as never),
  },

  familyCheckpointCodec: {
    restore: (serialized: unknown) => restoreTextFamily(serialized as never),
    serializeCompact: (state: unknown) => serializeCompactTextFamilyCheckpoint(state as never),
  },
  blocksConditionalCreateHistory: true,
  snapshotControlReason: 'annotated-text-snapshot-required',

  isDeleteFact(value) {
    return isDeleteFact(value);
  },

  parseDeleteFact(value) {
    return parseDeleteFact(value);
  },

  isNativeTextHistoryFact(value) {
    return isNativeTextHistoryFact(value);
  },

  parseNativeTextHistoryFact(value) {
    return parseNativeTextHistoryFact(value);
  },

  isNativeCompensationFact(value) {
    return isNativeCompensationFact(value);
  },

  parseNativeCompensationFact(value) {
    return parseNativeCompensationFact(value);
  },







  historySession(session, identity) {
    return annotatedTextHistorySession(session, identity);
  },


  parseAnnotationTransition(value) {
    return parseAnnotationTransition(value);
  },

  validateActionDeclarations(entities) {
    validateAnnotatedTextEntityActions(entities as never);
  },
















  compiledMetadataFor(descriptor) {
    return getAnnotatedTextCompiledMetadata(descriptor);
  },

  resolveOwningScope({ descriptor, fields, row }) {
    return resolveAnnotatedTextOwningScope(descriptor, fields, row).key;
  },

  ddlForField({ entity, fieldName, descriptor, fields }) {
    return [
      ...annotatedTextDDL(entity, fieldName, descriptor as never, fields as never),
      ...annotatedTextAuthoringStreamDDL(entity, fieldName),
    ];
  },

  validateEntityFields(entity, fields) {
    for (const [fieldName, descriptor] of Object.entries(fields)) {
      if (descriptor?.kind !== 'annotatedText') continue;
      validateAnnotatedTextDeclaration(entity, fieldName, descriptor as unknown as AnnotatedTextFieldDeclaration, fields);
    }
    const owningRefs = new Set(Object.values(fields)
      .filter((descriptor) => descriptor?.kind === 'annotatedText')
      .map((descriptor) => descriptor.project));
    if (owningRefs.size > 1) {
      throw new Error(`entity('${entity}') annotatedText fields must share one owning project ref`);
    }
    const caretCells = new Set<string>();
    for (const descriptor of Object.values(fields)) {
      if (descriptor?.kind !== 'annotatedText') continue;
      const caret = getAnnotatedTextCompiledMetadata(descriptor)?.caret;
      if (!caret) continue;
      const key = `${caret.field}\u0000${caret.cell}`;
      if (caretCells.has(key)) {
        throw new Error(`entity('${entity}') caret cell '${caret.field}.${caret.cell}' is linked to more than one annotatedText field`);
      }
      caretCells.add(key);
    }
  },

  resolveEntityEventScope(entity, _field, payload) {
    if (!hasAnnotatedField(entity.fields)) return null;
    const field = Object.values(entity.fields).find((descriptor) => descriptor?.kind === 'annotatedText')!;
    return resolveAnnotatedTextOwningScope(field, entity.fields, payload).key;
  },

  rejectsPlainUpdate(_field) {
    return 'is an annotated-text field and cannot be set through update payloads';
  },

  projectRowField() {
    return annotatedTextDeniedPlaceholder();
  },

  markEntityProjection(projection, fields) {
    if (hasAnnotatedField(fields)) markAnnotatedEntityProjection(projection);
  },

  isOperationEvent(context) {
    return context.eventScope === context.directScope
      && context.handle.kind === eventHandles.EventKind.native
      && context.handle.nativeName === 'operated';
  },

  suppressesDelta(context) {
    return !context.scopeAnchored
      && (context.isOperationEvent || (context.ephemeralField !== null && context.entityHasContributedKind));
  },
} satisfies FieldKindContribution;

export const ANNOTATED_TEXT_FIELD_KIND_CONTRIBUTION: FieldKindContribution = Object.freeze(annotatedTextAssemblyContribution);

registerFieldKindContribution(ANNOTATED_TEXT_FIELD_KIND_CONTRIBUTION);
