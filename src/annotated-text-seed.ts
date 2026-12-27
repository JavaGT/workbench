// Seeds an imported annotated-text document into its tables: the block checks,
// the measurement rows, and the imported annotation ranges. Initialization
// (create) and replacement both call these functions, so an imported document
// is stored the same way on both paths.

import { assertWellFormedText } from './annotated-text.ts';
import { resolveStrategy, serializeField } from './field-strategy.ts';
import { frozenJsonSnapshot } from './frozen-json.ts';
import { importTextToFamily, resolveOffsetToEndpoint } from './annotated-text-continuous.ts';
import { resolveDeclarationMeasurementExtension } from './annotated-text-field.ts';
import { attachAnnotationRange } from './annotated-text-storage.ts';
import type { DbHandle } from './driver.ts';
import type { AnnotatedTextFieldDescriptor } from './annotated-text-projection.ts';

type Row = Record<string, unknown>;
type Db = DbHandle;

export interface ImportedAnnotatedText {
  version?: unknown;
  actor?: unknown;
  blocks?: Array<Record<string, unknown>>;
  ranges?: Array<Record<string, unknown>>;
  initialBlockId?: unknown;
}

/** Check each imported block and return the whole text (blocks joined by LF). */
export function assertImportedBlocks(name: string, fieldName: string, imported: ImportedAnnotatedText, eventKind: 'created' | 'replaced'): string {
  const blocks = imported.blocks!;
  for (const [blockIndex, importedBlock] of blocks.entries()) {
    if (!importedBlock || typeof importedBlock !== 'object' || Array.isArray(importedBlock) ||
        (Object.keys(importedBlock).length < 3 || Object.keys(importedBlock).length > 6) ||
        typeof importedBlock.id !== 'string' || importedBlock.id.length === 0 || typeof importedBlock.text !== 'string' ||
        (importedBlock.fields !== null && (!importedBlock.fields || typeof importedBlock.fields !== 'object' || Array.isArray(importedBlock.fields)))) {
      throw new Error(`${name}.${fieldName} ${eventKind} event has invalid imported block ${blockIndex}`);
    }
    for (const key of Object.keys(importedBlock)) if (!['id', 'text', 'fields', 'measurements'].includes(key)) throw new Error(`${name}.${fieldName} ${eventKind} event has unknown imported block key '${key}'`);
    assertWellFormedText(importedBlock.text);
    if (importedBlock.text.length === 0 && blocks.some((candidate) => candidate.fields !== null)) throw new Error(`${name}.${fieldName} ${eventKind} event has an empty imported block`);
  }
  return blocks.map((importedBlock) => importedBlock.text).join('\n');
}

/** Insert one measurement row per declared family, checking each payload against its validator. */
export function insertImportedMeasurements({ name, fieldName, prefix, descriptor, db, row, imported, fullText, eventKind }: {
  name: string;
  fieldName: string;
  prefix: string;
  descriptor: AnnotatedTextFieldDescriptor;
  db: Db;
  row: Row;
  imported: ImportedAnnotatedText;
  fullText: string;
  eventKind: 'created' | 'replaced';
}): void {
  const measurementByFamily = new Map();
  for (const importedBlock of imported.blocks!) {
    const importedMeasurements = importedBlock.measurements ?? [];
    if (!Array.isArray(importedMeasurements)) throw new Error(`${name}.${fieldName} ${eventKind} event imported measurements are invalid`);
    for (const measurement of importedMeasurements) {
      if (!measurement || typeof measurement !== 'object' || Object.keys(measurement).length !== 4 || typeof measurement.id !== 'string' || typeof measurement.family !== 'string' || !Number.isSafeInteger(measurement.formatVersion) || !Object.hasOwn(measurement, 'payload')) throw new Error(`${name}.${fieldName} ${eventKind} event imported measurement is invalid`);
      if (measurementByFamily.has(measurement.family)) throw new Error(`${name}.${fieldName} ${eventKind} event has duplicate measurement family`);
      measurementByFamily.set(measurement.family, measurement);
    }
  }
  for (const [measurementFamily, measurement] of measurementByFamily) {
    const config = descriptor.measurements!.find((entry) => entry.measurementName === measurementFamily);
    const extension = config && resolveDeclarationMeasurementExtension(config);
    if (!config || measurement.formatVersion !== config.formatVersion || !extension) throw new Error(`${name}.${fieldName} ${eventKind} event measurement declaration mismatch`);
    let payload;
    try { payload = frozenJsonSnapshot(measurement.payload); } catch { throw new Error(`${name}.${fieldName} ${eventKind} event measurement payload is not JSON`); }
    try { if (extension.validate({ version: 1, formatVersion: config.formatVersion, blockText: fullText, payload }) !== undefined) throw new Error('returned a value'); } catch { throw new Error(`${name}.${fieldName} ${eventKind} event measurement validation failed`); }
    db.prepare(`INSERT INTO ${prefix}_measurement (id, document_id, family, format_version, payload) VALUES (?, ?, ?, ?, ?)`).run(measurement.id, row.id, measurementFamily, config.formatVersion, JSON.stringify(payload));
  }
}

const ANNOTATED_SEED_YIELD_EVERY = 250;
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export type ImportedRangeProjectionArgs = {
  name: string;
  fieldName: string;
  prefix: string;
  descriptor: AnnotatedTextFieldDescriptor;
  db: Db;
  row: Row;
  family: ReturnType<typeof importTextToFamily>;
  fullText: string;
  eventKind: 'created' | 'replaced';
};

function projectImportedRange(args: ImportedRangeProjectionArgs, index: number, range: Record<string, unknown>): void {
  const { name, fieldName, prefix, descriptor, db, row, family, fullText, eventKind } = args;
  const frontier = family.checkpoint.frontier;
  if (!range || typeof range !== 'object' || Array.isArray(range)) {
    throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} is invalid`);
  }
  const allowedRange = new Set(['annotationId', 'family', 'start', 'end', 'fields']);
  for (const key of Object.keys(range)) {
    if (!allowedRange.has(key)) throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} has unknown key '${key}'`);
  }
  const { annotationId, family: rangeFamily, start, end } = range;
  if (typeof annotationId !== 'string' || annotationId.length === 0) {
    throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} annotationId must be a non-empty string`);
  }
  if (typeof rangeFamily !== 'string' || rangeFamily.length === 0) {
    throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} family must be a non-empty string`);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || (start as number) < 0 || (end as number) <= (start as number) || (end as number) > fullText.length) {
    throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} offsets are invalid`);
  }
  const declared = descriptor.annotations?.find((entry) => entry.annotationName === rangeFamily);
  if (!declared) throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} family '${rangeFamily}' is not declared`);
  const fieldEntries = Object.entries(declared.fields);
  const supplied = (range.fields ?? {}) as Record<string, unknown>;
  if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) {
    throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} fields must be a non-array object`);
  }
  const suppliedNames = Object.keys(supplied).sort();
  const unknownFields = suppliedNames.filter((key) => !fieldEntries.some(([fName]) => fName === key));
  if (unknownFields.length > 0) {
    throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} fields has unknown field(s) '${unknownFields.join("', '")}'`);
  }
  const missingRequired = fieldEntries
    .filter(([fName, field]) => !field.optional && field.nullable !== true && !Object.hasOwn(supplied, fName))
    .map(([fName]) => fName);
  if (missingRequired.length > 0) {
    throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} fields is missing required field(s) '${missingRequired.join("', '")}'`);
  }
  const storedFields = fieldEntries.map(([declaredName, field]) => {
    if (!Object.hasOwn(supplied, declaredName)) return null;
    const value = supplied[declaredName];
    if (value === null && field.nullable === true) return null;
    const strategy = resolveStrategy(field.kind);
    const validation = strategy.validate(value, field);
    if (validation !== true || (typeof field.validate === 'function' && field.validate(value) !== true)) {
      throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} field '${declaredName}' failed validation`);
    }
    return serializeField(field, value);
  });
  let startEndpoint;
  let endEndpoint;
  try {
    startEndpoint = resolveOffsetToEndpoint(family, start as number, frontier, 'right');
    endEndpoint = resolveOffsetToEndpoint(family, end as number, frontier, 'right');
  } catch (error) {
    throw new Error(`${name}.${fieldName} ${eventKind} event imported range ${index} offsets cannot be resolved: ${(error as Error).message}`);
  }
  db.prepare(`INSERT INTO ${prefix}_annotation (id, document_id, project_id, owner_id, family) VALUES (?, ?, ?, ?, ?)`)
    .run(annotationId, row.id, row[descriptor.project!], row[descriptor.owner!], rangeFamily);
  if (fieldEntries.length) {
    const names = fieldEntries.map(([declaredName]) => declaredName);
    db.prepare(`INSERT INTO ${prefix}_annotation_${rangeFamily} (annotation_id, ${names.join(', ')}) VALUES (?, ${names.map(() => '?').join(', ')})`)
      .run(annotationId, ...storedFields);
  }
  attachAnnotationRange(db, prefix, row.id as string, annotationId as string, startEndpoint, endEndpoint, 0);
}

export function seedImportedAnnotationRanges(args: ImportedRangeProjectionArgs & { ranges: Array<Record<string, unknown>> }): void {
  for (const [index, range] of args.ranges.entries()) {
    projectImportedRange(args, index, range);
  }
}

export async function seedImportedAnnotationRangesAsync(args: ImportedRangeProjectionArgs & { ranges: Array<Record<string, unknown>> }): Promise<void> {
  for (const [index, range] of args.ranges.entries()) {
    projectImportedRange(args, index, range);
    if (index % ANNOTATED_SEED_YIELD_EVERY === ANNOTATED_SEED_YIELD_EVERY - 1) {
      await yieldToEventLoop();
    }
  }
}
