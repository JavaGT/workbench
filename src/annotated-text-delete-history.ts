// Private delete-contribution algebra for annotated-text history (#133,
// Phase A of docs/reviews/sol-day-2026-08-23/delete-undo-design.md §3/§11).
//
// A text deletion is captured as ONE narrow private fact (version 3): the
// exact canonical scalar spans the forward delete consumed, the structural
// insertion gap that survives tombstoning, the deleted text in RGA order, and
// the annotation membership deltas with complete images for emptied rows.
// Undo (Phase D) compensates with a FRESH RGA insertion at the recorded gap —
// it never revives the dead operation identity — and restores only annotation
// contributions whose post-delete state still matches the captured CAS
// expectations.
//
// This module owns parsing, capture, and applicability planning. It performs
// no DB writes and changes no eligibility: every delete remains a cursor
// barrier until Phase D. Storage producers/consumers for the images live in
// `annotated-text-storage.ts` (one-way dependency: this module never imports
// it at runtime).

import { createHash } from 'node:crypto';

import {
  assertAnchor,
  assertOpId,
  assertUtf16Range,
  assertWellFormedText,
  compareOpIdValidated,
  scalarCount,
} from './annotated-text.ts';
import type { Anchor, OpId } from './annotated-text.ts';
import {
  insertAnchorForOffset,
  materializeText,
  projectEndpointToOffset,
  resolveOffsetToEndpoint,
} from './annotated-text-continuous.ts';
import type { ContinuousTextFamily } from './annotated-text-continuous.ts';
import { assertStructuralEndpoint, rgaTraversal } from './annotated-text-family.ts';
import type { StructuralEndpoint } from './annotated-text-family.ts';
import { membershipDigest } from './annotated-text-delete-history-shared.ts';
export { membershipDigest } from './annotated-text-delete-history-shared.ts';

export const DELETE_FACT_VERSION = 3;
export const DELETE_FACT_KIND = 'annotated-text.delete-contribution';

/** Fact-size guards: oversized captures are rejected, never stored. */
export interface DeleteFactLimits {
  maxBytes?: number;
  maxAnnotationImages?: number;
}

const DEFAULT_LIMITS: Required<DeleteFactLimits> = { maxBytes: 1024 * 1024, maxAnnotationImages: 4096 };

export type ScalarOpId = OpId;

/** One contiguous run of element ordinals of a single operation, in the exact canonical shape the forward delete operation carries. */
export type ScalarSpan = readonly [opId: ScalarOpId, firstOrdinal: number, count: number];

/**
 * Annotation range coordinates relative to the deleted window in UNICODE
 * SCALAR indexes (never UTF-16 indexes): Undo binds restored endpoints directly
 * to the fresh insert contribution's scalars, so a collaborator's insertion at
 * the same gap can never be absorbed into a restored range.
 */
export type RelativeRange = Readonly<{
  ordinal: number;
  startScalar: number;
  endScalar: number;
}>;

export type AnnotationDisposition = 'deleted' | 'retained';

export type AnnotationPrerequisite = Readonly<{ entity: string; id: string }>;

export type AnnotationDeclarationShape = Readonly<{
  annotationName: string;
  fields: Readonly<Record<string, unknown>>;
  kind?: string;
  empty?: string;
  cardinality?: string;
  protects?: string | null;
}>;

/**
 * Immutable image of one annotation affected by the delete. `fields` carries
 * the declaration's canonical SERIALIZED field values (the stored cells), not
 * projected recipient values. For a `deleted` disposition the row is removed
 * by the `empty: 'delete'` policy and `expectedPostDelete` is null; for a
 * `retained` annotation it is the digest of the annotation's COMPLETE
 * post-delete membership set (compare-and-compensate expectation).
 */
export type AnnotationImage = Readonly<{
  id: string;
  family: string;
  fields: Readonly<Record<string, unknown>>;
  protectedTargetIds: readonly string[];
  ranges: readonly RelativeRange[];
  expectedPostDelete: null | string;
  disposition: AnnotationDisposition;
  prerequisites: readonly AnnotationPrerequisite[];
}>;

export type DeleteContribution = Readonly<{
  kind: 'text.delete';
  deletedSpans: readonly ScalarSpan[];
  gapAnchor: Anchor;
  text: string;
  scalarCount: number;
  annotations: readonly AnnotationImage[];
  /** Source edit window in the contribution's before-text basis. */
  from?: number;
  to?: number;
  /** Present for a text.replace; the deleted contribution also carries the inserted run. */
  inserted?: Readonly<{
    kind: 'text.insert';
    opId: OpId;
    anchor: Anchor;
    text: string;
    scalarCount: number;
    at?: number;
  }>;
}>;

export type DeleteFact = Readonly<{
  version: typeof DELETE_FACT_VERSION;
  kind: typeof DELETE_FACT_KIND;
  documentId: string;
  declarationFingerprint: string;
  contribution: DeleteContribution;
  /** Optional complete before/after annotation image for the atomic text edit. */
  annotationTransition?: Readonly<{
    before: readonly StoredAnnotationImage[];
    after: readonly StoredAnnotationImage[];
  }>;
}>;

/** Storage-side capture view of one annotation (loaded rows, parsed endpoints). */
export interface StoredAnnotationImage {
  id: string;
  family: string;
  /** Empty policy is supplied by the compiled declaration when capture runs. */
  empty?: 'delete' | 'orphan';
  cardinality?: 'many' | 'one';
  /** Canonical serialized field values keyed by declared field name. */
  fields: Record<string, unknown>;
  protectedTargetIds: readonly string[];
  /** Every membership of the annotation, ordered by ordinal; endpoints are parsed structural endpoints. */
  memberships: readonly StoredMembershipEntry[];
  /** Ref-field identities this image depends on (entity name + row id). */
  prerequisites: readonly AnnotationPrerequisite[];
  /** Present when the annotation has no active range but follows orphan policy. */
  orphan?: Readonly<{ savedQuote: string; lastRange: readonly [number, number] | null }> | null;
  /** Absolute offsets in the image's text basis, used to re-anchor restored ranges. */
  rangeOffsets?: readonly Readonly<{ ordinal: number; start: number; end: number }>[];
}

export interface StoredMembershipEntry {
  ordinal: number;
  start: StructuralEndpoint;
  end: StructuralEndpoint;
}

/** Current-state view of one annotation used by applicability planning. */
export interface LiveAnnotationView {
  id: string;
  family: string;
  fields: Readonly<Record<string, unknown>>;
  memberships: readonly StoredMembershipEntry[];
}

export type DeleteUndoBlockerCode = 'missing-anchor' | 'declaration-drift' | 'annotation-id-collision' | 'annotation-changed' | 'prerequisite-missing' | 'protected-target-invalid';

export type DeleteUndoPlan =
  | Readonly<{ outcome: 'applied' }>
  | Readonly<{ outcome: 'noop'; code: DeleteUndoBlockerCode; reason: string }>;

function fail(message: string): never {
  throw new TypeError(`annotated-text delete history: ${message}`);
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  return Object.freeze(value) as T;
}

function declarationTargetName(descriptor: unknown): string | null {
  const target = (descriptor as { target?: unknown } | null | undefined)?.target;
  if (typeof target === 'string') return target;
  if (target && typeof target === 'object' && typeof (target as { name?: unknown }).name === 'string') return (target as { name: string }).name;
  return null;
}

/**
 * Project-field column on the ref target that guards generated triggers
 * (src/annotated-text-field.ts) — two refs can name the same entity but bind
 * different project columns, producing incompatible storage shapes.
 */
function declarationTargetProjectField(descriptor: unknown): string | null {
  const target = (descriptor as { target?: { project?: { fieldName?: unknown }; fields?: { project?: unknown } } | null | undefined })?.target;
  if (!target || typeof target !== 'object') return null;
  if (typeof (target as { project?: { fieldName?: unknown } }).project?.fieldName === 'string') return (target as { project: { fieldName: string } }).project.fieldName;
  if ((target as { fields?: { project?: unknown } }).fields && typeof (target as { fields: { project: unknown } }).fields.project === 'object') return 'project';
  return null;
}

/** SHA-256 identity of the extension-row shape used by affected annotation families. */
export function annotationDeclarationFingerprint(declarations: Iterable<AnnotationDeclarationShape>, relevantFamilies: Iterable<string>): string {
  const byName = new Map([...declarations].map((declaration) => [declaration.annotationName, declaration]));
  const families = [...new Set(relevantFamilies)].sort().map((family) => {
    const declaration = byName.get(family);
    if (!declaration) fail(`declaration fingerprint cannot resolve annotation family '${family}'`);
    return {
      family,
      kind: declaration.kind ?? null,
      empty: declaration.empty ?? null,
      cardinality: declaration.cardinality ?? null,
      protects: declaration.protects ?? null,
      fields: Object.keys(declaration.fields).sort().map((name) => {
        const descriptor = declaration.fields[name] as Record<string, unknown> | null | undefined;
        return {
          name,
          kind: descriptor?.kind ?? null,
          type: descriptor?.type ?? null,
          optional: descriptor?.optional === true,
          nullable: descriptor?.nullable === true,
          target: descriptor?.type === 'ref' ? declarationTargetName(descriptor) : null,
          targetProjectField: descriptor?.type === 'ref' ? declarationTargetProjectField(descriptor) : null,
        };
      }),
    };
  });
  return createHash('sha256').update(JSON.stringify(families)).digest('hex');
}

// ---------------------------------------------------------------------------
// Unicode scalar <-> UTF-16 conversion
// ---------------------------------------------------------------------------

function isHighSurrogate(unit: string): boolean {
  return unit >= '\uD800' && unit <= '\uDBFF';
}

function isLowSurrogate(unit: string): boolean {
  return unit >= '\uDC00' && unit <= '\uDFFF';
}

/** Convert an absolute UTF-16 offset to a unicode scalar index, rejecting offsets that split a surrogate pair. */
export function utf16OffsetToScalarIndex(text: string, offset: number): number {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > text.length) fail(`offset ${offset} is outside text`);
  let scalar = 0;
  let unit = 0;
  while (unit < offset) {
    const width = isHighSurrogate(text[unit]) && unit + 1 < offset && isLowSurrogate(text[unit + 1]) ? 2 : 1;
    if (width === 1 && isHighSurrogate(text[unit]) && isLowSurrogate(text[unit + 1])) fail('offset splits a surrogate pair');
    unit += width;
    scalar += 1;
  }
  return scalar;
}

/** Convert a unicode scalar index to the absolute UTF-16 offset where that scalar starts. */
export function scalarIndexToUtf16Offset(text: string, scalarIndex: number): number {
  if (!Number.isSafeInteger(scalarIndex) || scalarIndex < 0) fail('scalar index must be a non-negative safe integer');
  let scalar = 0;
  let unit = 0;
  while (scalar < scalarIndex) {
    if (unit >= text.length) fail('scalar index is outside text');
    unit += text.codePointAt(unit)! > 0xffff ? 2 : 1;
    scalar += 1;
  }
  return unit;
}

/** Convert a UTF-16 window to scalar-index boundaries; both edges must land between scalars. */
export function utf16RangeToScalarWindow(text: string, start: number, end: number): { startScalar: number; endScalar: number } {
  return { startScalar: utf16OffsetToScalarIndex(text, start), endScalar: utf16OffsetToScalarIndex(text, end) };
}

// ---------------------------------------------------------------------------
// Forward-delete capture
// ---------------------------------------------------------------------------

function elementKeyOf(op: OpId, ordinal: number): string {
  return `${op[0]}:${op[1]}:${ordinal}`;
}

/**
 * The canonical scalar spans a forward delete over `[fromUtf16, toUtf16)`
 * consumes: every live element fully inside the window, grouped into
 * contiguous per-operation ordinal runs, operations ordered by `compareOpId`.
 * Each RGA element carries exactly one scalar and offsets never split
 * surrogates, so elements are always fully inside or fully outside.
 *
 * The window is in LIVE-text coordinates (the same scalar sequence
 * `materializeText` produces): tombstones (deleted elements) contribute
 * nothing to the running offset, so a window after a deleted collaborator
 * scalar resolves against the exact text it is measured against (hostile
 * review MAJOR 3 — shared-codec twin of the liveInsertWindow fix).
 */
export function deleteScalarSpans(family: ContinuousTextFamily, fromUtf16: number, toUtf16: number): ScalarSpan[] {
  const spans: ScalarSpan[] = [];
  const byOp = new Map<string, { op: OpId; ordinals: number[] }>();
  let offset = 0;
  for (const [, element] of rgaTraversal(family.checkpoint)) {
    if (element.deletedBy.length > 0) continue;
    const width = element.scalar.length;
    if (offset >= fromUtf16 && offset + width <= toUtf16) {
      const key = `${element.op[0]}:${element.op[1]}`;
      const entry = byOp.get(key);
      if (entry) entry.ordinals.push(element.ordinal);
      else byOp.set(key, { op: element.op, ordinals: [element.ordinal] });
    }
    offset += width;
  }
  const ordered = [...byOp.values()].sort((left, right) => compareOpIdValidated(left.op, right.op));
  for (const { op, ordinals } of ordered) {
    ordinals.sort((a, b) => a - b);
    let first = ordinals[0];
    let count = 1;
    for (let i = 1; i < ordinals.length; i += 1) {
      if (ordinals[i] === ordinals[i - 1] + 1) {
        count += 1;
      } else {
        spans.push(Object.freeze([op, first, count]));
        first = ordinals[i];
        count = 1;
      }
    }
    spans.push(Object.freeze([op, first, count]));
  }
  return spans.map((span) => Object.freeze(span));
}

function relativeRangeForWindow(family: ContinuousTextFamily, text: string, fromUtf16: number, toUtf16: number, ordinal: number, start: StructuralEndpoint, end: StructuralEndpoint): RelativeRange {
  const rangeStart = projectEndpointToOffset(family, start);
  const rangeEnd = projectEndpointToOffset(family, end);
  const clippedStart = Math.max(rangeStart, fromUtf16);
  const clippedEnd = Math.min(rangeEnd, toUtf16);
  return deepFreeze({
    ordinal,
    startScalar: utf16OffsetToScalarIndex(text, clippedStart - fromUtf16),
    endScalar: utf16OffsetToScalarIndex(text, clippedEnd - fromUtf16),
  });
}

/**
 * Capture the private delete fact for a forward delete over absolute UTF-16
 * offsets. `annotations` are the storage-loaded images of the document's
 * annotations (see `annotated-text-storage.ts`). Every annotation membership
 * INTERSECTING the window is captured — not only annotations emptied by the
 * `empty: 'delete'` policy — because true partial-delete Undo must restore
 * preimage coverage. Document-scoped measurements are intentionally absent:
 * no measurement coupling exists, and one would belong in this same fact.
 *
 * Pure: reads the family and the provided images only; emits no operations.
 */
export function captureDeleteContribution({ documentId, family, fromUtf16, toUtf16, annotations = [], declarations = [], postDeleteMemberships, annotationTransition, inserted, limits }: {
  documentId: string;
  family: ContinuousTextFamily;
  fromUtf16: number;
  toUtf16: number;
  annotations?: readonly StoredAnnotationImage[];
  declarations?: Iterable<AnnotationDeclarationShape>;
  /** Complete membership postimage after the forward operation, keyed by id. */
  postDeleteMemberships?: ReadonlyMap<string, readonly StoredMembershipEntry[]>;
  /** Complete annotation postimage used by atomic text/history projection. */
  annotationTransition?: Readonly<{
    before: readonly StoredAnnotationImage[];
    after: readonly StoredAnnotationImage[];
  }>;
  /** Inserted half of a text.replace, when the same event also adds text. */
  inserted?: DeleteContribution['inserted'];
  limits?: DeleteFactLimits;
}): DeleteFact {
  if (typeof documentId !== 'string' || documentId.length === 0) fail('documentId must be a non-empty string');
  const text = assertWellFormedText(materializeText(family));
  assertUtf16Range(text, fromUtf16, toUtf16);
  if (annotations.length > DEFAULT_LIMITS.maxAnnotationImages) fail('too many annotation images');
  const deletedText = text.slice(fromUtf16, toUtf16);
  const scalars = scalarCount(deletedText);
  const spans = deleteScalarSpans(family, fromUtf16, toUtf16);
  const spanScalars = spans.reduce((total, span) => total + span[2], 0);
  if (spanScalars !== scalars) fail('scalar spans do not account for the deleted text');

  const gapAnchor: Anchor = fromUtf16 === 0 ? Object.freeze(['root']) : insertAnchorForOffset(family, fromUtf16);

  const images: AnnotationImage[] = [];
  for (const annotation of annotations) {
    const affected: RelativeRange[] = [];
    let survivingWidth = 0;
    for (const membership of annotation.memberships) {
      const start = projectEndpointToOffset(family, membership.start);
      const end = projectEndpointToOffset(family, membership.end);
      const overlap = Math.min(end, toUtf16) - Math.max(start, fromUtf16);
      if (overlap <= 0) {
        survivingWidth += end - start;
        continue;
      }
      affected.push(relativeRangeForWindow(family, text, fromUtf16, toUtf16, membership.ordinal, membership.start, membership.end));
      survivingWidth += (end - start) - overlap;
    }
    if (affected.length === 0) continue;
    // An annotation emptied under `empty: 'orphan'` keeps its row plus
    // orphan_state; the delete fact owns only `deleted`/`retained`
    // dispositions, so orphan-policy collapse is not restorable here.
    const metadata = annotation as StoredAnnotationImage & { empty?: unknown };
    const emptied = survivingWidth === 0;
    if (emptied && metadata.empty === 'orphan') continue;
    images.push(deepFreeze({
      id: annotation.id,
      family: annotation.family,
      fields: deepFreeze(canonicalFieldRecord(annotation.fields)),
      protectedTargetIds: Object.freeze([...annotation.protectedTargetIds].sort()),
      ranges: Object.freeze(affected),
      expectedPostDelete: emptied ? null : membershipDigest(postDeleteMemberships?.get(annotation.id) ?? annotation.memberships),
      disposition: emptied ? 'deleted' : 'retained',
      prerequisites: Object.freeze([...annotation.prerequisites].sort((left, right) => {
        const leftKey = `${left.entity}\u0000${left.id}`;
        const rightKey = `${right.entity}\u0000${right.id}`;
        return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
      })),
    }));
  }
  images.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  const declarationFingerprint = annotationDeclarationFingerprint(declarations, images.map((image) => image.family));

  const fact: DeleteFact = deepFreeze({
    version: DELETE_FACT_VERSION,
    kind: DELETE_FACT_KIND,
    documentId,
    declarationFingerprint,
    contribution: deepFreeze({
      kind: 'text.delete',
      deletedSpans: Object.freeze(spans),
      gapAnchor,
      text: deletedText,
      scalarCount: scalars,
      annotations: Object.freeze(images),
      from: fromUtf16,
      to: toUtf16,
      ...(inserted === undefined ? {} : { inserted: deepFreeze({
        kind: 'text.insert' as const,
        opId: inserted.opId,
        anchor: inserted.anchor,
        text: inserted.text,
        scalarCount: inserted.scalarCount,
        ...(inserted.at === undefined ? {} : { at: inserted.at }),
      }) }),
    }),
    ...(annotationTransition === undefined ? {} : {
      annotationTransition: deepFreeze({
        before: annotationTransition.before.map(canonicalStoredAnnotationImage),
        after: annotationTransition.after.map(canonicalStoredAnnotationImage),
      }),
    }),
  });
  assertDeleteFactLimits(fact, limits);
  return fact;
}

function assertDeleteFactLimits(fact: DeleteFact, limits?: DeleteFactLimits): void {
  const resolved = { ...DEFAULT_LIMITS, ...limits };
  const bytes = Buffer.byteLength(JSON.stringify(fact));
  if (bytes > resolved.maxBytes) fail(`delete fact is ${bytes} bytes, above the ${resolved.maxBytes} byte limit`);
  if (fact.contribution.annotations.length > resolved.maxAnnotationImages) fail('delete fact carries too many annotation images');
}

function canonicalStoredAnnotationImage(image: StoredAnnotationImage): StoredAnnotationImage {
  return {
    id: image.id,
    family: image.family,
    ...(image.empty === undefined ? {} : { empty: image.empty }),
    ...(image.cardinality === undefined ? {} : { cardinality: image.cardinality }),
    fields: deepFreeze(Object.fromEntries(Object.keys(image.fields).sort().map((name) => [name, image.fields[name]]))),
    protectedTargetIds: Object.freeze([...image.protectedTargetIds].sort()),
    memberships: Object.freeze([...image.memberships]
      .sort((left, right) => left.ordinal - right.ordinal)
      .map((membership) => deepFreeze({ ordinal: membership.ordinal, start: membership.start, end: membership.end }))),
    prerequisites: Object.freeze([...image.prerequisites].sort((left, right) => {
      const a = `${left.entity}\u0000${left.id}`;
      const b = `${right.entity}\u0000${right.id}`;
      return a < b ? -1 : a > b ? 1 : 0;
    })),
    orphan: image.orphan ?? null,
    ...(image.rangeOffsets === undefined ? {} : {
      rangeOffsets: Object.freeze([...image.rangeOffsets]
        .sort((left, right) => left.ordinal - right.ordinal)
        .map((range) => Object.freeze({ ordinal: range.ordinal, start: range.start, end: range.end }))),
    }),
  };
}

// ---------------------------------------------------------------------------
// Canonical parsing (exact-key, declaration-shaped validation)
// ---------------------------------------------------------------------------

function exactKeys(value: object, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseScalarSpan(value: unknown, where: string): ScalarSpan {
  if (!Array.isArray(value) || value.length !== 3) fail(`${where} must be [opId, first, count]`);
  const [opId, first, count] = value as unknown[];
  let parsedOp: OpId;
  try {
    parsedOp = assertOpId(opId);
  } catch (error) {
    throw new TypeError(`${where} has an invalid operation ID: ${(error as Error).message}`);
  }
  if (!isSafeNonNegativeInt(first) || !isSafeNonNegativeInt(count) || count < 1) fail(`${where} must carry a non-negative first ordinal and a positive count`);
  return Object.freeze([parsedOp, first, count]);
}

function parseRelativeRanges(value: unknown, scalarCountLimit: number, where: string): RelativeRange[] {
  if (!Array.isArray(value)) fail(`${where} must be an array`);
  const seenOrdinals = new Set<number>();
  const ranges: RelativeRange[] = [];
  let previousOrdinal = -1;
  for (const entry of value) {
    if (!isPlainObject(entry) || !exactKeys(entry, ['ordinal', 'startScalar', 'endScalar'])) fail(`${where} entries must carry exactly { ordinal, startScalar, endScalar }`);
    const { ordinal, startScalar, endScalar } = entry as Record<string, unknown>;
    if (!isSafeNonNegativeInt(ordinal) || seenOrdinals.has(ordinal)) fail(`${where} ordinals must be unique non-negative integers`);
    if (ordinal <= previousOrdinal) fail(`${where} must be ordered by ascending unique ordinal`);
    previousOrdinal = ordinal;
    seenOrdinals.add(ordinal);
    if (!isSafeNonNegativeInt(startScalar) || !isSafeNonNegativeInt(endScalar)) fail(`${where} bounds must be non-negative safe integers`);
    if (startScalar >= endScalar || endScalar > scalarCountLimit) fail(`${where} must be forward and inside the deleted window`);
    ranges.push(deepFreeze({ ordinal, startScalar, endScalar }));
  }
  return ranges;
}

function parsePrerequisites(value: unknown, where: string): AnnotationPrerequisite[] {
  if (!Array.isArray(value)) fail(`${where} must be an array`);
  const prerequisites: AnnotationPrerequisite[] = [];
  let previous: string | null = null;
  for (const entry of value) {
    if (!isPlainObject(entry) || !exactKeys(entry, ['entity', 'id'])) fail(`${where} entries must carry exactly { entity, id }`);
    const { entity, id } = entry as Record<string, unknown>;
    if (typeof entity !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entity)) fail(`${where} entity must be an identifier`);
    if (typeof id !== 'string' || id.length === 0) fail(`${where} id must be a non-empty string`);
    const signature = `${entity}\u0000${id}`;
    if (previous !== null && signature <= previous) fail(`${where} must be sorted and unique`);
    previous = signature;
    prerequisites.push(Object.freeze({ entity, id }));
  }
  return prerequisites;
}

function parseInsertedContribution(value: unknown, where: string): NonNullable<DeleteContribution['inserted']> {
  if (!isPlainObject(value)) fail(`${where} must be an object`);
  const keys = ['kind', 'opId', 'anchor', 'text', 'scalarCount'];
  if (Object.hasOwn(value, 'at')) keys.push('at');
  if (!exactKeys(value, keys)) fail(`${where} has unknown or missing keys`);
  if (value.kind !== 'text.insert') fail(`${where}.kind must be 'text.insert'`);
  let opId: OpId;
  try {
    opId = assertOpId(value.opId);
  } catch (error) {
    throw new TypeError(`${where}.opId is invalid: ${(error as Error).message}`);
  }
  let anchor: Anchor;
  try {
    anchor = assertAnchor(value.anchor);
  } catch (error) {
    throw new TypeError(`${where}.anchor is invalid: ${(error as Error).message}`);
  }
  if (typeof value.text !== 'string' || value.text.length === 0) fail(`${where}.text must be a non-empty string`);
  let text: string;
  try {
    text = assertWellFormedText(value.text);
  } catch (error) {
    throw new TypeError(`${where}.text is malformed: ${(error as Error).message}`);
  }
  if (value.scalarCount !== scalarCount(text)) fail(`${where}.scalarCount must equal the inserted text scalar length`);
  if (Object.hasOwn(value, 'at') && !isSafeNonNegativeInt(value.at)) fail(`${where}.at must be a non-negative safe integer`);
  return deepFreeze({
    kind: 'text.insert',
    opId,
    anchor,
    text,
    scalarCount: value.scalarCount as number,
    ...(Object.hasOwn(value, 'at') ? { at: value.at as number } : {}),
  });
}

function parseAnnotationImage(value: unknown, scalarCountLimit: number, where: string, seenIds: Set<string>): AnnotationImage {
  if (!isPlainObject(value) || !exactKeys(value, ['id', 'family', 'fields', 'protectedTargetIds', 'ranges', 'expectedPostDelete', 'disposition', 'prerequisites'])) {
    fail(`${where} must carry exactly { id, family, fields, protectedTargetIds, ranges, expectedPostDelete, disposition, prerequisites }`);
  }
  const record = value as Record<string, unknown>;
  const { id, family, fields, protectedTargetIds, ranges, expectedPostDelete, disposition, prerequisites } = record;
  if (typeof id !== 'string' || id.length === 0) fail(`${where}.id must be a non-empty string`);
  if (seenIds.has(id)) fail(`${where} carries a duplicate annotation id '${id}'`);
  seenIds.add(id);
  if (typeof family !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(family)) fail(`${where}.family must be an identifier`);
  if (!isPlainObject(fields)) fail(`${where}.fields must be an object`);
  const fieldNames = Object.keys(fields);
  if (fieldNames.some((name, index) => index > 0 && fieldNames[index - 1] >= name)) fail(`${where}.fields keys must be canonically ordered`);
  for (const fieldValue of Object.values(fields)) jsonSerializable(fieldValue, `${where}.fields`);
  if (!Array.isArray(protectedTargetIds)) fail(`${where}.protectedTargetIds must be an array`);
  let previousTarget: string | null = null;
  for (const targetId of protectedTargetIds) {
    if (typeof targetId !== 'string' || targetId.length === 0) fail(`${where}.protectedTargetIds entries must be non-empty strings`);
    if (previousTarget !== null && targetId <= previousTarget) fail(`${where}.protectedTargetIds must be sorted and unique`);
    previousTarget = targetId;
  }
  const parsedRanges = parseRelativeRanges(ranges, scalarCountLimit, `${where}.ranges`);
  if (expectedPostDelete !== null && (typeof expectedPostDelete !== 'string' || expectedPostDelete.length === 0)) fail(`${where}.expectedPostDelete must be null or a digest string`);
  if (disposition !== 'deleted' && disposition !== 'retained') fail(`${where}.disposition must be 'deleted' or 'retained'`);
  if (disposition === 'deleted' && expectedPostDelete !== null) fail(`${where}: a deleted annotation must expect an absent post-delete state (expectedPostDelete null)`);
  if (disposition === 'retained' && typeof expectedPostDelete !== 'string') fail(`${where}: a retained annotation must carry its post-delete membership digest`);
  return deepFreeze({
    id,
    family,
    fields: deepFreeze({ ...fields }),
    protectedTargetIds: Object.freeze([...protectedTargetIds as string[]]),
    ranges: Object.freeze(parsedRanges),
    expectedPostDelete,
    disposition,
    prerequisites: Object.freeze(parsePrerequisites(prerequisites, `${where}.prerequisites`)),
  });
}

function jsonSerializable(value: unknown, where: string): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(`${where} must be finite`);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) jsonSerializable(entry, where);
    return;
  }
  if (isPlainObject(value)) {
    for (const entry of Object.values(value)) jsonSerializable(entry, where);
    return;
  }
  fail(`${where} must be JSON-serializable`);
}

/**
 * Validate and restore an exact canonical delete fact. Rejects unknown keys,
 * malformed spans/anchors/ranges, duplicate IDs, non-canonical array ordering,
 * inconsistent dispositions, and facts above the configured size limits.
 * Declaration-aware field/prerequisite validation happens where the compiled
 * declaration is available (`annotated-text-storage.ts`).
 */
export function parseDeleteFact(raw: unknown, limits?: DeleteFactLimits): DeleteFact {
  if (!isPlainObject(raw)) fail('fact must be an object');
  const record = raw as Record<string, unknown>;
  const baseKeys = ['version', 'kind', 'documentId', 'declarationFingerprint', 'contribution'];
  const expectedKeys = record.annotationTransition === undefined ? baseKeys : [...baseKeys, 'annotationTransition'];
  if (!exactKeys(record, expectedKeys)) {
    fail('fact must carry exactly { version, kind, documentId, declarationFingerprint, contribution } with optional annotationTransition');
  }
  if (record.version !== DELETE_FACT_VERSION) fail(`fact version must be ${DELETE_FACT_VERSION}`);
  if (record.kind !== DELETE_FACT_KIND) fail(`fact kind must be '${DELETE_FACT_KIND}'`);
  if (typeof record.documentId !== 'string' || record.documentId.length === 0) fail('documentId must be a non-empty string');
  if (typeof record.declarationFingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(record.declarationFingerprint)) fail('declarationFingerprint must be a SHA-256 digest');
  const contributionRaw = record.contribution;
  if (!isPlainObject(contributionRaw)) {
    fail('contribution must be an object');
  }
  const contribution = contributionRaw as Record<string, unknown>;
  const contributionKeys = ['kind', 'deletedSpans', 'gapAnchor', 'text', 'scalarCount', 'annotations'];
  if (Object.hasOwn(contribution, 'from') || Object.hasOwn(contribution, 'to')) contributionKeys.push('from', 'to');
  if (Object.hasOwn(contribution, 'inserted')) contributionKeys.push('inserted');
  if (!exactKeys(contribution, contributionKeys)) {
    fail('contribution must carry exactly { kind, deletedSpans, gapAnchor, text, scalarCount, annotations } with optional from/to and inserted');
  }
  if (contribution.kind !== 'text.delete') fail("contribution kind must be 'text.delete'");
  if (!Array.isArray(contribution.deletedSpans) || contribution.deletedSpans.length === 0) fail('deletedSpans must be a non-empty array');
  const spans: ScalarSpan[] = [];
  let previous: ScalarSpan | null = null;
  for (const span of contribution.deletedSpans) {
    const parsed = parseScalarSpan(span, 'deletedSpans entry');
    if (previous) {
      const order = compareOpIdValidated(previous[0], parsed[0]);
      if (order > 0 || (order === 0 && parsed[1] <= previous[1])) fail('deletedSpans must be canonically ordered');
      if (order === 0 && previous[1] + previous[2] >= parsed[1]) fail('deletedSpans of one operation must not overlap or be mergeable');
    }
    previous = parsed;
    spans.push(parsed);
  }
  let gapAnchor: Anchor;
  try {
    gapAnchor = assertAnchor(contribution.gapAnchor);
  } catch (error) {
    throw new TypeError(`gapAnchor is invalid: ${(error as Error).message}`);
  }
  if (typeof contribution.text !== 'string' || contribution.text.length === 0) fail('text must be a non-empty string');
  let text: string;
  try {
    text = assertWellFormedText(contribution.text);
  } catch (error) {
    throw new TypeError(`text is malformed: ${(error as Error).message}`);
  }
  if (contribution.scalarCount !== scalarCount(text)) fail('scalarCount must equal the deleted text scalar length');
  const scalars = contribution.scalarCount as number;
  const spanScalars = spans.reduce((total, span) => total + span[2], 0);
  if (spanScalars !== scalars) fail('deletedSpans must account for exactly scalarCount elements');
  if (!Array.isArray(contribution.annotations)) fail('annotations must be an array');
  const seenIds = new Set<string>();
  const images = contribution.annotations.map((entry, index) => parseAnnotationImage(entry, scalars, `annotations[${index}]`, seenIds));
  if (images.some((image, index) => index > 0 && images[index - 1].id >= image.id)) fail('annotations must be canonically ordered by id');

  let from: number | undefined;
  let to: number | undefined;
  if (Object.hasOwn(contribution, 'from') || Object.hasOwn(contribution, 'to')) {
    if (!isSafeNonNegativeInt(contribution.from) || !isSafeNonNegativeInt(contribution.to)
      || (contribution.to as number) <= (contribution.from as number)) {
      fail('from/to must be a forward non-empty offset window');
    }
    from = contribution.from as number;
    to = contribution.to as number;
  }

  const inserted = contribution.inserted === undefined
    ? undefined
    : parseInsertedContribution(contribution.inserted, 'contribution.inserted');

  const annotationTransition = record.annotationTransition === undefined
    ? undefined
    : parseAnnotationTransition(record.annotationTransition);
  const fact: DeleteFact = deepFreeze({
    version: DELETE_FACT_VERSION,
    kind: DELETE_FACT_KIND,
    documentId: record.documentId,
    declarationFingerprint: record.declarationFingerprint,
    contribution: deepFreeze({
      kind: 'text.delete',
      deletedSpans: Object.freeze(spans),
      gapAnchor,
      text,
      scalarCount: scalars,
      annotations: Object.freeze(images),
      ...(from === undefined ? {} : { from, to }),
      ...(inserted === undefined ? {} : { inserted }),
    }),
    ...(annotationTransition === undefined ? {} : { annotationTransition }),
  });
  assertDeleteFactLimits(fact, limits);
  return fact;
}

export function parseAnnotationTransition(value: unknown): Readonly<{
  before: readonly StoredAnnotationImage[];
  after: readonly StoredAnnotationImage[];
}> {
  if (!isPlainObject(value) || !exactKeys(value, ['after', 'before'])
    || !Array.isArray(value.before) || !Array.isArray(value.after)) {
    fail('annotationTransition must carry exactly { before, after } arrays');
  }
  const parseSide = (side: unknown[], where: string): StoredAnnotationImage[] => {
    const ids = new Set<string>();
    const images = side.map((entry, index) => parseStoredAnnotationImage(entry, `${where}[${index}]`, ids));
    if (images.some((image, index) => index > 0 && images[index - 1].id >= image.id)) {
      fail(`${where} must be canonically ordered by id`);
    }
    return images;
  };
  return deepFreeze({
    before: Object.freeze(parseSide(value.before, 'annotationTransition.before')),
    after: Object.freeze(parseSide(value.after, 'annotationTransition.after')),
  });
}

function parseStoredAnnotationImage(value: unknown, where: string, seenIds: Set<string>): StoredAnnotationImage {
  if (!isPlainObject(value)) {
    fail(`${where} must carry a complete annotation image`);
  }
  const imageKeys = ['cardinality', 'empty', 'family', 'fields', 'id', 'memberships', 'orphan', 'prerequisites', 'protectedTargetIds'];
  if (Object.hasOwn(value, 'rangeOffsets')) imageKeys.push('rangeOffsets');
  if (!exactKeys(value, imageKeys)) {
    fail(`${where} must carry a complete annotation image`);
  }
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || record.id.length === 0 || seenIds.has(record.id)) fail(`${where}.id must be unique and non-empty`);
  seenIds.add(record.id);
  if (typeof record.family !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(record.family)) fail(`${where}.family must be an identifier`);
  if (record.empty !== 'delete' && record.empty !== 'orphan') fail(`${where}.empty must be delete or orphan`);
  if (record.cardinality !== 'many' && record.cardinality !== 'one') fail(`${where}.cardinality must be many or one`);
  if (!isPlainObject(record.fields)) fail(`${where}.fields must be an object`);
  for (const field of Object.values(record.fields)) jsonSerializable(field, `${where}.fields`);
  if (!Array.isArray(record.protectedTargetIds)) fail(`${where}.protectedTargetIds must be an array`);
  const targets = record.protectedTargetIds as unknown[];
  if (targets.some((target, index) => {
    const previous = index > 0 ? targets[index - 1] : undefined;
    return typeof target !== 'string' || target.length === 0
      || (index > 0 && (typeof previous !== 'string' || previous >= target));
  })) {
    fail(`${where}.protectedTargetIds must be sorted and unique`);
  }
  if (!Array.isArray(record.memberships)) fail(`${where}.memberships must be an array`);
  const memberships: StoredMembershipEntry[] = [];
  for (const [index, rawMembership] of record.memberships.entries()) {
    if (!isPlainObject(rawMembership) || !exactKeys(rawMembership, ['end', 'ordinal', 'start'])
      || rawMembership.ordinal !== index) fail(`${where}.memberships must have dense ordinals`);
    try {
      memberships.push({
        ordinal: index,
        start: assertStructuralEndpoint(rawMembership.start),
        end: assertStructuralEndpoint(rawMembership.end),
      });
    } catch (error) {
      fail(`${where}.memberships[${index}] is invalid: ${(error as Error).message}`);
    }
  }
  if (record.orphan !== null) {
    if (!isPlainObject(record.orphan) || !exactKeys(record.orphan, ['lastRange', 'savedQuote']) || typeof record.orphan.savedQuote !== 'string') {
      fail(`${where}.orphan is invalid`);
    }
    const lastRange = record.orphan.lastRange;
    if (lastRange !== null && (!Array.isArray(lastRange) || lastRange.length !== 2 || lastRange.some((entry) => typeof entry !== 'number' || !Number.isSafeInteger(entry)))) {
      fail(`${where}.orphan.lastRange is invalid`);
    }
    if (memberships.length > 0) fail(`${where} cannot carry memberships and orphan state`);
  }
  let rangeOffsets: ReadonlyArray<{ ordinal: number; start: number; end: number }> | undefined;
  if (Object.hasOwn(record, 'rangeOffsets')) {
    if (!Array.isArray(record.rangeOffsets)) fail(`${where}.rangeOffsets must be an array`);
    rangeOffsets = (record.rangeOffsets as unknown[]).map((raw, index) => {
      if (!isPlainObject(raw) || !exactKeys(raw, ['end', 'ordinal', 'start'])
        || raw.ordinal !== index
        || !isSafeNonNegativeInt(raw.start) || !isSafeNonNegativeInt(raw.end)
        || (raw.end as number) <= (raw.start as number)) {
        fail(`${where}.rangeOffsets must contain dense forward ranges`);
      }
      return Object.freeze({ ordinal: index, start: raw.start as number, end: raw.end as number });
    });
    if (rangeOffsets.length !== memberships.length) fail(`${where}.rangeOffsets must match membership count`);
  }
  const prerequisites = parsePrerequisites(record.prerequisites, `${where}.prerequisites`);
  return canonicalStoredAnnotationImage({
    id: record.id,
    family: record.family,
    empty: record.empty,
    cardinality: record.cardinality,
    fields: record.fields,
    protectedTargetIds: targets as string[],
    memberships,
    prerequisites,
    orphan: record.orphan === null ? null : {
      savedQuote: (record.orphan as Record<string, unknown>).savedQuote as string,
      lastRange: (record.orphan as Record<string, unknown>).lastRange as readonly [number, number] | null,
    },
    ...(rangeOffsets === undefined ? {} : { rangeOffsets }),
  });
}

/** Canonical serialized bytes of a validated delete fact. */
export function serializeDeleteFact(fact: DeleteFact): string {
  return JSON.stringify(parseDeleteFact(fact));
}

export function isDeleteFact(value: unknown): value is DeleteFact {
  try {
    parseDeleteFact(value);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Applicability planning (compare-and-compensate preconditions)
// ---------------------------------------------------------------------------

function anchorExists(family: ContinuousTextFamily, anchor: Anchor): boolean {
  if (anchor[0] === 'root') return true;
  // Anchors survive tombstoning: any element record qualifies, deleted or not.
  const [op, ordinal] = anchor[1];
  return Object.hasOwn(family.checkpoint.elements, elementKeyOf(op, ordinal));
}

/**
 * Evaluate every pure Undo precondition of a delete fact against the CURRENT
 * family and annotation views. Validation finishes before any write is
 * constructed; a failed precondition yields a durable-noop plan, never a
 * partial compensation.
 *
 * Laws enforced here (design §1): compare-and-compensate (a changed annotation
 * blocks the whole move), erasure (absent prerequisites block it), and
 * isolation (the gap anchor must still exist, including as a tombstone).
 * Cardinality-one geometry is judged against the fresh insert at restore time
 * (Phase D), where the restored scalars exist.
 */
export function planDeleteUndo({ fact, family, annotations, declarations = [], prerequisiteLiveness, protectedTargetValidation }: {
  fact: DeleteFact;
  family: ContinuousTextFamily;
  annotations?: readonly LiveAnnotationView[];
  declarations?: Iterable<AnnotationDeclarationShape>;
  /** Required whenever the fact carries a ref prerequisite. */
  prerequisiteLiveness?: (prerequisite: AnnotationPrerequisite) => boolean;
  /** Required whenever the fact carries protected links; validates declaration relationship and target liveness. */
  protectedTargetValidation?: (protector: AnnotationImage, target: AnnotationImage | LiveAnnotationView) => boolean;
}): DeleteUndoPlan {
  const { contribution } = fact;
  if (!anchorExists(family, contribution.gapAnchor)) {
    return Object.freeze({ outcome: 'noop', code: 'missing-anchor', reason: 'the recorded gap anchor no longer exists in the document' });
  }
  let currentDeclarationFingerprint: string;
  try {
    currentDeclarationFingerprint = annotationDeclarationFingerprint(declarations, contribution.annotations.map((image) => image.family));
  } catch (error) {
    return Object.freeze({ outcome: 'noop', code: 'declaration-drift', reason: `annotation declaration drift: ${(error as Error).message}` });
  }
  if (currentDeclarationFingerprint !== fact.declarationFingerprint) {
    return Object.freeze({ outcome: 'noop', code: 'declaration-drift', reason: 'annotation declaration drift: current extension-row shape differs from the captured fact' });
  }
  const currentById = new Map((annotations ?? []).map((annotation) => [annotation.id, annotation]));
  for (const image of contribution.annotations) {
    if (image.disposition === 'deleted') {
      if (currentById.has(image.id)) {
        return Object.freeze({ outcome: 'noop', code: 'annotation-id-collision', reason: `annotation '${image.id}' was recreated while absent; restoring would overwrite a collaborator's edit` });
      }
      continue;
    }
    const current = currentById.get(image.id);
    if (!current) {
      return Object.freeze({ outcome: 'noop', code: 'annotation-changed', reason: `retained annotation '${image.id}' is missing` });
    }
    if (current.family !== image.family) {
      return Object.freeze({ outcome: 'noop', code: 'annotation-changed', reason: `retained annotation '${image.id}' changed family` });
    }
    if (JSON.stringify(canonicalFieldRecord(current.fields)) !== JSON.stringify(canonicalFieldRecord(image.fields))) {
      return Object.freeze({ outcome: 'noop', code: 'annotation-changed', reason: `retained annotation '${image.id}' changed fields` });
    }
    if (membershipDigest(current.memberships) !== image.expectedPostDelete) {
      return Object.freeze({ outcome: 'noop', code: 'annotation-changed', reason: `retained annotation '${image.id}' membership set moved after the delete` });
    }
  }
  const capturedById = new Map(contribution.annotations.map((image) => [image.id, image]));
  for (const image of contribution.annotations) {
    for (const prerequisite of image.prerequisites) {
      if (!prerequisiteLiveness || !prerequisiteLiveness(prerequisite)) {
        return Object.freeze({ outcome: 'noop', code: 'prerequisite-missing', reason: `prerequisite ${prerequisite.entity}:${prerequisite.id} could not be proven live` });
      }
    }
    for (const targetId of image.protectedTargetIds) {
      const target = capturedById.get(targetId) ?? currentById.get(targetId);
      if (!target || !protectedTargetValidation || !protectedTargetValidation(image, target)) {
        return Object.freeze({ outcome: 'noop', code: 'protected-target-invalid', reason: `protected target '${targetId}' could not be proven live and valid for '${image.id}'` });
      }
    }
  }
  return Object.freeze({ outcome: 'applied' });
}

function canonicalFieldRecord(fields: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(Object.keys(fields).sort().map((name) => [name, fields[name]]));
}

// ---------------------------------------------------------------------------
// Fresh-insert geometry
// ---------------------------------------------------------------------------

/**
 * The RGA element keys a restored RelativeRange will cover once Undo's fresh
 * insert contribution (`insertedOpId`) lands. Restored endpoints bind ONLY to
 * these fresh scalars — never to a collaborator's concurrent insertion at the
 * same gap.
 */
export function relativeRangeCovers(relative: RelativeRange, insertedOpId: OpId): string[] {
  const keys: string[] = [];
  for (let scalar = relative.startScalar; scalar < relative.endScalar; scalar += 1) {
    keys.push(elementKeyOf(insertedOpId, scalar));
  }
  return keys;
}

/**
 * The structural anchor Undo inserts at: exactly the recorded gap, resolved as
 * the surviving structural neighbor left of the deleted window. Root for
 * offset zero; otherwise the anchor captured in the fact.
 */
export function undoInsertAnchor(fact: DeleteFact): Anchor {
  return fact.contribution.gapAnchor;
}

/** Visible text of the surviving structural neighbor left of `offset`, for tests and diagnostics. */
export function structuralNeighborLeftOf(family: ContinuousTextFamily, offset: number): string | null {
  if (offset === 0) return null;
  const anchor = insertAnchorForOffset(family, offset);
  if (anchor[0] === 'root') return null;
  const element = family.checkpoint.elements[elementKeyOf(anchor[1][0], anchor[1][1])];
  return element ? element.scalar : null;
}

// Re-export for storage-side producers so both modules share one canonicalizer.
export { resolveOffsetToEndpoint };
