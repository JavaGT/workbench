// Atomic replacement of an annotated-text document (JavaGT/workbench#484).
//
// The action `<Entity>.<field>.replace` keeps the document row and its id. In
// one commit it replaces the document's text, annotations, ranges and
// measurements. Annotation IDs can be reused, because the old annotations are
// removed in the same transaction. Plain fields on the same row (for example a
// source generation) are written by the ordinary update rules in that commit.
//
// The handler checks the whole request before anything is written: the stale
// guard, the content checks, ID collisions with other documents, and the plain
// fields. The commit then emits one `replaced` event. Its projection clears the
// old content and writes the new content through the seeding code that create
// uses. Row write access is checked by the kernel gate (annotated-text-kernel).
// A throw anywhere rolls back the whole commit, so a failed replacement leaves
// the old document, its measurements, and its revision as they were.

import * as eventHandles from './event-handle.ts';
import { ValidationError, serializeField } from './field-strategy.ts';
import { rawRow } from './entity/query.ts';
import type { DbHandle } from './driver.ts';
import { assertAnnotatedTextImportPayload } from './annotated-text-crud.ts';
import { resolveAnnotatedTextOwningScope } from './annotated-text-field.ts';
import { clearAuthoringState } from './annotated-text-authoring-stream.ts';
import { importTextToFamily, serializeCompactTextFamilyCheckpoint } from './annotated-text-continuous.ts';
import { invalidateAnnotatedTextSnapshotCache } from './annotated-text-snapshot.ts';
import {
  assertImportedBlocks,
  insertImportedMeasurements,
  seedImportedAnnotationRanges,
  type ImportedAnnotatedText,
} from './annotated-text-seed.ts';

const REQUEST_KEYS = new Set(['id', 'expected', 'annotatedText', 'fields']);

interface ReplaceRequest {
  readonly id: string;
  readonly expected: Readonly<Record<string, unknown>>;
  readonly annotatedText: unknown;
  readonly fields: Readonly<Record<string, unknown>> | undefined;
}

interface ReplacedEventData {
  version: 1;
  id: string;
  structuralRevision: number;
  imported: ImportedAnnotatedText;
}

function conflict(message: string): Error {
  return Object.assign(new Error(message), { status: 409 });
}

/** Read and shape-check the request. Nothing is looked up or written here. */
function readReplaceRequest(type: string, descriptor: any, fields: Record<string, any>, payload: unknown): ReplaceRequest {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ValidationError(`${type} payload must be an object`);
  for (const key of Object.keys(payload)) {
    if (!REQUEST_KEYS.has(key)) throw new ValidationError(`${type} has unknown key '${key}'`);
  }
  const { id, expected = {}, annotatedText, fields: plainFields } = payload as Record<string, any>;
  if (typeof id !== 'string' || id.length === 0) throw new ValidationError(`${type} requires a non-empty id`);
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)) throw new ValidationError(`${type} expected must be an object`);
  for (const key of Object.keys(expected)) {
    const plain = Object.hasOwn(fields, key) && fields[key].kind !== 'annotatedText' && fields[key].kind !== 'struct';
    if (!plain) throw new ValidationError(`${type} expected '${key}' must name a plain field`);
  }
  if (plainFields !== undefined) {
    if (!plainFields || typeof plainFields !== 'object' || Array.isArray(plainFields) || Object.keys(plainFields).length === 0) {
      throw new ValidationError(`${type} fields must be a non-empty object`);
    }
    for (const key of Object.keys(plainFields)) {
      if (!Object.hasOwn(fields, key) || key === descriptor.project || key === descriptor.owner || fields[key].kind === 'annotatedText') {
        throw new ValidationError(`${type} fields cannot include '${key}'`);
      }
    }
  }
  if (annotatedText === undefined) throw new ValidationError(`${type} requires annotatedText`);
  return { id, expected, annotatedText, fields: plainFields };
}

/** Clear every row that belongs to one document's annotated text, then its authoring streams. */
function clearAnnotatedTextContent(db: DbHandle, prefix: string, documentId: string): void {
  // RESTRICT foreign keys block deleting a target annotation, so drop protected-target edges first.
  db.prepare(
    `DELETE FROM ${prefix}_annotation_protected_target
     WHERE annotation_id IN (SELECT id FROM ${prefix}_annotation WHERE document_id = ?)
        OR target_annotation_id IN (SELECT id FROM ${prefix}_annotation WHERE document_id = ?)`,
  ).run(documentId, documentId);
  // Cascades remove the family rows, memberships and orphan rows of these annotations.
  db.prepare(`DELETE FROM ${prefix}_annotation WHERE document_id = ?`).run(documentId);
  db.prepare(`DELETE FROM ${prefix}_range WHERE document_id = ?`).run(documentId);
  db.prepare(`DELETE FROM ${prefix}_measurement WHERE document_id = ?`).run(documentId);
  clearAuthoringState(db, prefix, documentId);
}

function createReplaceHandler({ name, fieldName, descriptor, fields, handlers }: {
  name: string;
  fieldName: string;
  descriptor: any;
  fields: Record<string, any>;
  handlers: Record<string, any>;
}) {
  const type = `${name}.${fieldName}.replace`;
  const prefix = `${name}_${fieldName}`;
  return async ({ payload, db, scope, principal, actionId, authorization }: any) => {
    const request = readReplaceRequest(type, descriptor, fields, payload);
    const row = rawRow(db, name, request.id);
    if (!row) throw new ValidationError(`${type} document does not exist`);
    const owningScope = resolveAnnotatedTextOwningScope(descriptor, fields, row).key;
    if (scope !== owningScope) throw new ValidationError(`${type} requires its declared project scope`);
    for (const [plainName, expectedValue] of Object.entries(request.expected)) {
      let stored: unknown;
      try { stored = serializeField(fields[plainName]!, expectedValue); } catch { throw new ValidationError(`${type} expected '${plainName}' is not a valid value`); }
      if (!Object.is(row[plainName], stored)) throw conflict(`${type} is stale: '${plainName}' no longer matches the expected value`);
    }
    const state = db.prepare(`SELECT structure_version FROM ${prefix}_state WHERE document_id = ?`).get(request.id);
    if (!state) throw new ValidationError(`${type} document has no annotated text`);
    const imported = assertAnnotatedTextImportPayload(name, fieldName, descriptor, request.annotatedText);
    const ranges = (imported as { ranges?: ReadonlyArray<{ annotationId: string }> }).ranges ?? [];
    for (const range of ranges) {
      const owner = db.prepare(`SELECT document_id FROM ${prefix}_annotation WHERE id = ?`).get(range.annotationId);
      if (owner && owner.document_id !== request.id) throw conflict(`${type} annotation id '${range.annotationId}' belongs to another document`);
    }
    // Plain fields go through the update action's own checks and its `updated` event.
    const update = request.fields === undefined
      ? null
      : await handlers[`${name}.update`]({ payload: { id: request.id, ...request.fields }, db, scope, principal, actionId, authorization });
    const updateEvents = update === null ? [] : Array.isArray(update) ? update : update.events;
    const replaced = {
      handle: eventHandles.native(name, fieldName, 'replaced'),
      type: `${name}.${fieldName}.replaced`,
      scope: owningScope,
      data: Object.freeze({ version: 1, id: request.id, structuralRevision: Number(state.structure_version) + 1, imported }),
    };
    return {
      events: [replaced, ...updateEvents],
      ...(update !== null && !Array.isArray(update) && update.privateFact !== undefined ? { privateFact: update.privateFact } : {}),
    };
  };
}

/** Register `<Entity>.<field>.replace` for every annotatedText field of an entity. */
export function registerAnnotatedTextReplaceHandlers({ record, handlers, cursorPolicy }: {
  record: any;
  handlers: Record<string, any>;
  cursorPolicy: Record<string, any>;
}): void {
  const { name, fields } = record;
  for (const [fieldName, descriptor] of Object.entries(fields) as Array<[string, any]>) {
    if (descriptor.kind !== 'annotatedText') continue;
    const type = `${name}.${fieldName}.replace`;
    const handler = createReplaceHandler({ name, fieldName, descriptor, fields, handlers });
    Object.defineProperties(handler, { inTransaction: { value: true }, batchForbidden: { value: true } });
    handlers[type] = handler;
    cursorPolicy[type] = 'excluded';
  }
}

/** Projection of a `replaced` event: clear the old content, then write the imported content. */
export function applyAnnotatedTextReplacement({ name, fields, handle, event, db }: {
  name: string;
  fields: Record<string, any>;
  handle: { field: string };
  event: { data?: unknown };
  db: DbHandle;
}): true {
  const fieldName = handle.field;
  const descriptor = fields[fieldName]!;
  const prefix = `${name}_${fieldName}`;
  const data = event.data as ReplacedEventData | null | undefined;
  const imported = data?.imported;
  if (!data || data.version !== 1 || typeof data.id !== 'string' || data.id.length === 0 || !Number.isSafeInteger(data.structuralRevision) ||
      !imported || imported.version !== 1 || typeof imported.actor !== 'string' || !/^[0-9a-f]{32}$/.test(imported.actor) ||
      !Array.isArray(imported.blocks) || imported.blocks.length === 0) {
    throw new Error(`${name}.${fieldName}.replaced has invalid facts`);
  }
  const row = db.prepare(`SELECT * FROM ${name} WHERE id = ?`).get(data.id) as Record<string, unknown> | undefined;
  const state = db.prepare(`SELECT structure_version FROM ${prefix}_state WHERE document_id = ?`).get(data.id) as { structure_version: number } | undefined;
  if (!row || !state) throw new Error(`${name}.${fieldName}.replaced document has no annotated text`);
  if (data.structuralRevision !== Number(state.structure_version) + 1) throw new Error(`${name}.${fieldName}.replaced revision does not follow the document`);
  clearAnnotatedTextContent(db, prefix, data.id);
  const fullText = assertImportedBlocks(name, fieldName, imported, 'replaced');
  const family = importTextToFamily(data.id, imported.actor, fullText);
  db.prepare(`UPDATE ${prefix}_state SET structure_version = ?, family_checkpoint = ? WHERE document_id = ?`)
    .run(data.structuralRevision, serializeCompactTextFamilyCheckpoint(family), data.id);
  insertImportedMeasurements({ name, fieldName, prefix, descriptor, db, row, imported, fullText, eventKind: 'replaced' });
  seedImportedAnnotationRanges({ name, fieldName, prefix, descriptor, db, row, family, fullText, ranges: imported.ranges ?? [], eventKind: 'replaced' });
  invalidateAnnotatedTextSnapshotCache(db, prefix, data.id);
  return true;
}
