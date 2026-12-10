// Native v9 delete/replace history facts and their replay-safe witnesses.
//
// The delete algebra stays in annotated-text-delete-history.ts. This module
// adds the operation-level provenance native history needs: the exact inserted
// replacement, original window, and before/after annotation transitions. The
// compensation planner turns those witnesses into one v16 region event, so
// text and annotation changes replay through the existing projector together.

import {
  assertAnchor,
  assertOpId,
  assertWellFormedText,
  canonicalTextOp,
  scalarCount,
  type Anchor,
  type OpId,
} from '../annotated-text.ts';
import {
  captureDeleteContribution,
  parseDeleteFact,
  scalarIndexToUtf16Offset,
  type AnnotationDeclarationShape,
  type AnnotationImage,
  type DeleteFact,
  type StoredAnnotationImage,
} from '../annotated-text-delete-history.ts';
import {
  applyTextOperation,
  projectEndpointToOffset,
  type ContinuousTextFamily,
} from '../annotated-text-continuous.ts';
import { assertStructuralEndpoint, rgaTraversal } from '../annotated-text-family.ts';
import type { RegionEditTransition } from '../annotated-text-region-descriptor.ts';

export const NATIVE_TEXT_HISTORY_VERSION = 1;
export const NATIVE_TEXT_HISTORY_KIND = 'annotated-text.native-text-history';
export const NATIVE_COMPENSATION_VERSION = 1;
export const NATIVE_COMPENSATION_KIND = 'annotated-text.native-compensation';

export interface NativeTextInsertContribution {
  readonly kind: 'text.insert';
  readonly opId: OpId;
  readonly anchor: Anchor;
  readonly text: string;
  readonly scalarCount: number;
}

export interface NativeTextHistoryFact {
  readonly version: typeof NATIVE_TEXT_HISTORY_VERSION;
  readonly kind: typeof NATIVE_TEXT_HISTORY_KIND;
  readonly documentId: string;
  readonly editKind: 'text.delete' | 'text.replace';
  readonly from: number;
  readonly to: number;
  readonly deleteFact: DeleteFact;
  readonly insertContribution?: NativeTextInsertContribution;
  readonly beforeTransitions: readonly RegionEditTransition[];
  readonly afterTransitions: readonly RegionEditTransition[];
  readonly unsupportedOverlap?: boolean;
}

export interface NativeCompensationFact {
  readonly version: typeof NATIVE_COMPENSATION_VERSION;
  readonly kind: typeof NATIVE_COMPENSATION_KIND;
  readonly documentId: string;
  readonly linkage: Readonly<{
    rootActionId: string;
    targetActionId: string;
    direction: 'undo' | 'redo';
    outcome: 'applied' | 'noop';
  }>;
  /** Why a whole move no-op'd; null exactly when the compensation applied. */
  readonly noop: Readonly<{ code: string; reason: string }> | null;
  readonly origin: NativeTextHistoryFact;
}

const HISTORY_KEYS = Object.freeze([
  'version', 'kind', 'documentId', 'editKind', 'from', 'to', 'deleteFact',
  'insertContribution', 'beforeTransitions', 'afterTransitions', 'unsupportedOverlap',
]);
const COMPENSATION_KEYS = Object.freeze(['version', 'kind', 'documentId', 'linkage', 'noop', 'origin']);
const NOOP_KEYS = Object.freeze(['code', 'reason']);
const LINKAGE_KEYS = Object.freeze(['rootActionId', 'targetActionId', 'direction', 'outcome']);
const INSERT_KEYS = Object.freeze(['kind', 'opId', 'anchor', 'text', 'scalarCount']);
const RANGE_KEYS = Object.freeze(['start', 'end']);
const ANNOTATION_KEYS = Object.freeze(['id', 'family', 'fields', 'protectedTargetIds']);

function fail(message: string): never {
  throw new TypeError(`annotated-text native history: ${message}`);
}

function objectValue(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`);
  return Object.fromEntries(Object.entries(value));
}

function exactKeys(value: object, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function nonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) fail(`${label} must be a non-empty string.`);
  return value;
}

function safeInteger(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value)) fail(`${label} must be a safe integer.`);
  return Number(value);
}

function parseOpId(value: unknown): OpId {
  assertOpId(value);
  if (!Array.isArray(value) || value.length !== 2) fail('operation id must be a pair.');
  return Object.freeze([nonEmptyString(value[0], 'operation actor'), safeInteger(value[1], 'operation counter')]);
}

function parseAnchor(value: unknown): Anchor {
  assertAnchor(value);
  if (!Array.isArray(value) || value.length === 0) fail('anchor must be root or element.');
  if (value[0] === 'root' && value.length === 1) return Object.freeze(['root'] as const);
  if (value[0] === 'element' && value.length === 2 && Array.isArray(value[1]) && value[1].length === 2) {
    return Object.freeze(['element', [parseOpId(value[1][0]), safeInteger(value[1][1], 'anchor ordinal')]] as const);
  }
  return fail('anchor must be root or element.');
}

function parseRanges(value: unknown, label: string): readonly Readonly<{ start: number; end: number }>[] {
  if (!Array.isArray(value)) fail(`${label} must be an array.`);
  return Object.freeze(value.map((entry, index) => {
    const range = objectValue(entry, `${label}[${index}]`);
    if (!exactKeys(range, RANGE_KEYS)) fail(`${label}[${index}] must carry exactly start/end.`);
    const start = safeInteger(range.start, `${label}[${index}].start`);
    const end = safeInteger(range.end, `${label}[${index}].end`);
    if (end <= start) fail(`${label}[${index}] must be forward.`);
    return Object.freeze({ start, end });
  }));
}

function parseTransition(value: unknown, index: number): RegionEditTransition {
  const transition = objectValue(value, `transition[${index}]`);
  if (transition.kind === 'remove') {
    if (!exactKeys(transition, ['kind', 'annotationId'])) fail(`transition[${index}] remove has invalid keys.`);
    return Object.freeze({ kind: 'remove', annotationId: nonEmptyString(transition.annotationId, 'remove.annotationId') });
  }
  if (transition.kind === 'range.set') {
    if (!exactKeys(transition, ['kind', 'annotationId', 'ranges'])) fail(`transition[${index}] range.set has invalid keys.`);
    return Object.freeze({
      kind: 'range.set',
      annotationId: nonEmptyString(transition.annotationId, 'range.set.annotationId'),
      ranges: parseRanges(transition.ranges, `transition[${index}].ranges`),
    });
  }
  if (transition.kind === 'create') {
    if (!exactKeys(transition, ['kind', 'annotation', 'ranges'])) fail(`transition[${index}] create has invalid keys.`);
    const annotation = objectValue(transition.annotation, `transition[${index}].annotation`);
    if (!exactKeys(annotation, ANNOTATION_KEYS)) fail(`transition[${index}] create.annotation has invalid keys.`);
    const fields = objectValue(annotation.fields, 'create.annotation.fields');
    const fieldNames = Object.keys(fields);
    if (fieldNames.some((name, position) => position > 0 && fieldNames[position - 1] >= name)) fail('create.annotation.fields keys must be canonical.');
    const targets = annotation.protectedTargetIds;
    if (!Array.isArray(targets) || targets.some((id) => typeof id !== 'string' || id.length === 0)) fail('create.annotation.protectedTargetIds must be non-empty strings.');
    const sortedTargets = [...targets].sort();
    if (sortedTargets.some((id, position) => position > 0 && sortedTargets[position - 1] >= id)) fail('create.annotation.protectedTargetIds must be sorted and unique.');
    return Object.freeze({
      kind: 'create',
      annotation: Object.freeze({
        id: nonEmptyString(annotation.id, 'create.annotation.id'),
        family: nonEmptyString(annotation.family, 'create.annotation.family'),
        fields: Object.freeze({ ...fields }),
        protectedTargetIds: Object.freeze(sortedTargets),
      }),
      ranges: parseRanges(transition.ranges, `transition[${index}].ranges`),
    });
  }
  return fail(`transition[${index}] has an unknown kind.`);
}

function parseTransitions(value: unknown, label: string): readonly RegionEditTransition[] {
  if (!Array.isArray(value)) fail(`${label} must be an array.`);
  const transitions = value.map(parseTransition);
  const ids = transitions.map((transition) => transition.kind === 'create' ? transition.annotation.id : transition.annotationId);
  if (ids.some((id, position) => position > 0 && ids[position - 1] >= id)) fail(`${label} must be canonically ordered by annotation id.`);
  return Object.freeze(transitions);
}

function transitionId(transition: RegionEditTransition): string {
  return transition.kind === 'create' ? transition.annotation.id : transition.annotationId;
}

function relativeRanges(image: AnnotationImage, deletedText: string): readonly Readonly<{ start: number; end: number }>[] {
  return Object.freeze(image.ranges.map((range) => Object.freeze({
    start: scalarIndexToUtf16Offset(deletedText, range.startScalar),
    end: scalarIndexToUtf16Offset(deletedText, range.endScalar),
  })));
}

export function nativeBeforeTransitions(deleteFact: DeleteFact): readonly RegionEditTransition[] {
  const deletedText = deleteFact.contribution.text;
  return Object.freeze(deleteFact.contribution.annotations.map((image) => image.disposition === 'deleted'
    ? Object.freeze({
        kind: 'create' as const,
        annotation: Object.freeze({
          id: image.id,
          family: image.family,
          fields: image.fields,
          protectedTargetIds: image.protectedTargetIds,
        }),
        ranges: relativeRanges(image, deletedText),
      })
    : Object.freeze({
        kind: 'range.set' as const,
        annotationId: image.id,
        ranges: relativeRanges(image, deletedText),
      })));
}

function deletedWindow(family: ContinuousTextFamily, operation: unknown): { from: number; to: number } {
  const canonical = canonicalTextOp(operation);
  const payload = canonical[5];
  const spans = Array.isArray(payload) && payload[0] === 'delete' ? payload[1] : null;
  if (!Array.isArray(spans)) throw new TypeError('annotated text delete history has no delete operation');
  const keys = new Set<string>();
  for (const span of spans) {
    if (!Array.isArray(span) || span.length !== 3 || !Array.isArray(span[0]) || !Number.isSafeInteger(span[1]) || !Number.isSafeInteger(span[2])) {
      throw new TypeError('annotated text delete history has malformed scalar spans');
    }
    for (let ordinal = span[1]; ordinal < span[1] + span[2]; ordinal += 1) keys.add(`${span[0][0]}:${span[0][1]}:${ordinal}`);
  }
  let offset = 0;
  let from = -1;
  let to = -1;
  for (const [, element] of rgaTraversal(family.checkpoint)) {
    if (element.deletedBy.length > 0) continue;
    const width = element.scalar.length;
    if (keys.has(`${element.op[0]}:${element.op[1]}:${element.ordinal}`)) {
      if (from < 0) from = offset;
      to = offset + width;
    }
    offset += width;
  }
  if (from < 0 || to <= from) throw new TypeError('annotated text delete history has no live delete window');
  return { from, to };
}

function postMemberships(ranges: readonly unknown[]): Map<string, Array<StoredAnnotationImage['memberships'][number]>> {
  const byId = new Map<string, Array<StoredAnnotationImage['memberships'][number]>>();
  for (const value of ranges) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const range = Object.fromEntries(Object.entries(value));
    if (typeof range.annotationId !== 'string') continue;
    const entries = byId.get(range.annotationId) ?? [];
    entries.push({ ordinal: entries.length, start: range.start, end: range.end });
    byId.set(range.annotationId, entries);
  }
  return byId;
}

function insertContribution(operation: unknown): NativeTextInsertContribution {
  const canonical = canonicalTextOp(operation);
  const payload = canonical[5];
  if (!Array.isArray(payload) || payload[0] !== 'insert' || typeof payload[2] !== 'string') {
    throw new TypeError('annotated text replacement history has no insert contribution');
  }
  return {
    kind: 'text.insert',
    opId: canonical[2],
    anchor: payload[1],
    text: payload[2],
    scalarCount: scalarCount(payload[2]),
  };
}

function afterTransitions({
  deleteFact,
  facts,
  afterFamily,
  from,
}: {
  deleteFact: DeleteFact;
  facts: Record<string, unknown>;
  afterFamily: ContinuousTextFamily;
  from: number;
}): { transitions: readonly RegionEditTransition[]; unsupportedOverlap: boolean } {
  const rangesByAnnotation = new Map<string, Array<{ start: number; end: number }>>();
  for (const range of Array.isArray(facts.ranges) ? facts.ranges : []) {
    if (!range || typeof range !== 'object' || Array.isArray(range)) continue;
    const record = Object.fromEntries(Object.entries(range));
    if (typeof record.annotationId !== 'string') continue;
    const entries = rangesByAnnotation.get(record.annotationId) ?? [];
    entries.push({
      start: projectEndpointToOffset(afterFamily, assertStructuralEndpoint(record.start)) - from,
      end: projectEndpointToOffset(afterFamily, assertStructuralEndpoint(record.end)) - from,
    });
    rangesByAnnotation.set(record.annotationId, entries);
  }
  const emptied = new Map<string, { kind?: string }>();
  for (const entry of Array.isArray(facts.emptiedAnnotations) ? facts.emptiedAnnotations : []) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = Object.fromEntries(Object.entries(entry));
    if (typeof record.annotationId === 'string' && record.disposition && typeof record.disposition === 'object' && !Array.isArray(record.disposition)) {
      const disposition = Object.fromEntries(Object.entries(record.disposition));
      emptied.set(record.annotationId, { kind: typeof disposition.kind === 'string' ? disposition.kind : undefined });
    }
  }
  const capturedIds = new Set(deleteFact.contribution.annotations.map((image) => image.id));
  const transitions: RegionEditTransition[] = [];
  for (const image of deleteFact.contribution.annotations) {
    const disposition = emptied.get(image.id);
    if (disposition?.kind === 'deleted') transitions.push({ kind: 'remove', annotationId: image.id });
    else if (disposition?.kind === 'orphaned' || (rangesByAnnotation.get(image.id)?.length ?? 0) === 0) {
      transitions.push({ kind: 'range.set', annotationId: image.id, ranges: [] });
    } else transitions.push({ kind: 'range.set', annotationId: image.id, ranges: rangesByAnnotation.get(image.id) ?? [] });
  }
  const unsupportedOverlap = (Array.isArray(facts.annotationUpdates) ? facts.annotationUpdates.length : 0) > 0
    || (Array.isArray(facts.removedAnnotationIds) ? facts.removedAnnotationIds : []).some((id) => typeof id === 'string' && !capturedIds.has(id));
  return { transitions: Object.freeze(transitions), unsupportedOverlap };
}

export function captureNativeDeleteReplaceHistory({
  documentId,
  editKind,
  data,
  beforeFamily,
  beforeImages,
  declarations,
}: {
  documentId: string;
  editKind: 'text.delete' | 'text.replace';
  data: Record<string, unknown>;
  beforeFamily: ContinuousTextFamily;
  beforeImages: readonly StoredAnnotationImage[];
  declarations: Iterable<AnnotationDeclarationShape>;
}): NativeTextHistoryFact {
  const operation = data.operation as { kind?: unknown; operation?: unknown; operations?: unknown } | undefined;
  const operations = editKind === 'text.replace' ? operation?.operations : [operation?.operation];
  if (!Array.isArray(operations) || operations.length === 0) throw new TypeError('annotated text delete history has no text operation');
  const window = deletedWindow(beforeFamily, operations[0]);
  let afterFamily = beforeFamily;
  for (const raw of operations) afterFamily = applyTextOperation(afterFamily, canonicalTextOp(raw));
  const facts = data.facts && typeof data.facts === 'object' && !Array.isArray(data.facts)
    ? Object.fromEntries(Object.entries(data.facts))
    : {};
  const deleteFact = captureDeleteContribution({
    documentId,
    family: beforeFamily,
    fromUtf16: window.from,
    toUtf16: window.to,
    annotations: beforeImages,
    declarations,
    postDeleteMemberships: postMemberships(Array.isArray(facts.ranges) ? facts.ranges : []),
  });
  const after = afterTransitions({ deleteFact, facts, afterFamily, from: window.from });
  const inserted = editKind === 'text.replace' ? insertContribution(operations[1]) : undefined;
  return Object.freeze({
    version: NATIVE_TEXT_HISTORY_VERSION,
    kind: NATIVE_TEXT_HISTORY_KIND,
    documentId,
    editKind,
    from: window.from,
    to: window.to,
    deleteFact,
    ...(inserted === undefined ? {} : { insertContribution: inserted }),
    beforeTransitions: nativeBeforeTransitions(deleteFact),
    afterTransitions: after.transitions,
    ...(after.unsupportedOverlap ? { unsupportedOverlap: true } : {}),
  });
}

export function parseNativeTextInsertContribution(value: unknown): NativeTextInsertContribution {
  const insert = objectValue(value, 'insert contribution');
  if (!exactKeys(insert, INSERT_KEYS) || insert.kind !== 'text.insert') fail('insert contribution has invalid keys or kind.');
  const opId = parseOpId(insert.opId);
  const anchor = parseAnchor(insert.anchor);
  if (typeof insert.text !== 'string') fail('insert contribution text must be a string.');
  assertWellFormedText(insert.text);
  const count = safeInteger(insert.scalarCount, 'insert contribution scalarCount');
  if (count !== scalarCount(insert.text)) fail('insert contribution scalarCount does not match text.');
  return Object.freeze({
    kind: 'text.insert',
    opId,
    anchor,
    text: insert.text,
    scalarCount: count,
  });
}

export function parseNativeTextHistoryFact(value: unknown): NativeTextHistoryFact {
  const fact = objectValue(value, 'native text history fact');
  const required = HISTORY_KEYS.filter((key) => key !== 'insertContribution' && key !== 'unsupportedOverlap');
  if (required.some((key) => !Object.hasOwn(fact, key)) || Object.keys(fact).some((key) => !HISTORY_KEYS.includes(key))) fail('native text history fact has invalid keys.');
  if (fact.version !== NATIVE_TEXT_HISTORY_VERSION || fact.kind !== NATIVE_TEXT_HISTORY_KIND) fail('native text history fact has an unsupported version or kind.');
  const documentId = nonEmptyString(fact.documentId, 'documentId');
  if (fact.editKind !== 'text.delete' && fact.editKind !== 'text.replace') fail('editKind must be text.delete or text.replace.');
  const from = safeInteger(fact.from, 'from');
  const to = safeInteger(fact.to, 'to');
  if (from < 0 || to <= from) fail('native history window must be forward and in bounds.');
  const deleteFact = parseDeleteFact(fact.deleteFact);
  if (deleteFact.documentId !== documentId) fail('delete fact documentId does not match native history.');
  const hasInsert = Object.hasOwn(fact, 'insertContribution');
  if (fact.editKind === 'text.replace' && !hasInsert) fail('replace history requires an insert contribution.');
  if (fact.editKind === 'text.delete' && hasInsert) fail('delete history cannot carry an insert contribution.');
  const insertContribution = hasInsert ? parseNativeTextInsertContribution(fact.insertContribution) : undefined;
  const beforeTransitions = parseTransitions(fact.beforeTransitions, 'beforeTransitions');
  const afterTransitions = parseTransitions(fact.afterTransitions, 'afterTransitions');
  const expectedIds = deleteFact.contribution.annotations.map((image) => image.id);
  if (JSON.stringify(beforeTransitions.map(transitionId)) !== JSON.stringify(expectedIds)) fail('beforeTransitions must exactly cover the captured annotations.');
  if (JSON.stringify(afterTransitions.map(transitionId)) !== JSON.stringify(expectedIds)) fail('afterTransitions must exactly cover the captured annotations.');
  const unsupportedOverlap = fact.unsupportedOverlap ?? false;
  if (typeof unsupportedOverlap !== 'boolean') fail('unsupportedOverlap must be a boolean.');
  return Object.freeze({
    version: NATIVE_TEXT_HISTORY_VERSION,
    kind: NATIVE_TEXT_HISTORY_KIND,
    documentId,
    editKind: fact.editKind,
    from,
    to,
    deleteFact,
    ...(insertContribution === undefined ? {} : { insertContribution }),
    beforeTransitions,
    afterTransitions,
    ...(unsupportedOverlap ? { unsupportedOverlap: true } : {}),
  });
}

export function parseNativeCompensationFact(value: unknown): NativeCompensationFact {
  const fact = objectValue(value, 'native compensation fact');
  if (!exactKeys(fact, COMPENSATION_KEYS)) fail('native compensation fact has invalid keys.');
  if (fact.version !== NATIVE_COMPENSATION_VERSION || fact.kind !== NATIVE_COMPENSATION_KIND) fail('native compensation fact has an unsupported version or kind.');
  const linkage = objectValue(fact.linkage, 'linkage');
  if (!exactKeys(linkage, LINKAGE_KEYS)) fail('native compensation linkage has invalid keys.');
  const direction = linkage.direction;
  const outcome = linkage.outcome;
  if (direction !== 'undo' && direction !== 'redo') fail('linkage direction must be undo or redo.');
  if (outcome !== 'applied' && outcome !== 'noop') fail('linkage outcome must be applied or noop.');
  const origin = parseNativeTextHistoryFact(fact.origin);
  const documentId = nonEmptyString(fact.documentId, 'documentId');
  if (origin.documentId !== documentId) fail('native compensation origin documentId does not match.');
  let noop: Readonly<{ code: string; reason: string }> | null = null;
  if (outcome === 'noop') {
    const stored = objectValue(fact.noop, 'noop diagnostic');
    if (!exactKeys(stored, NOOP_KEYS)) fail('native compensation noop diagnostic has invalid keys.');
    noop = Object.freeze({
      code: nonEmptyString(stored.code, 'noop.code'),
      reason: nonEmptyString(stored.reason, 'noop.reason'),
    });
  } else if (fact.noop !== null) {
    fail('an applied native compensation cannot carry a noop diagnostic.');
  }
  return Object.freeze({
    version: NATIVE_COMPENSATION_VERSION,
    kind: NATIVE_COMPENSATION_KIND,
    documentId,
    linkage: Object.freeze({
      rootActionId: nonEmptyString(linkage.rootActionId, 'linkage.rootActionId'),
      targetActionId: nonEmptyString(linkage.targetActionId, 'linkage.targetActionId'),
      direction,
      outcome,
    }),
    noop,
    origin,
  });
}

export function isNativeTextHistoryFact(value: unknown): value is NativeTextHistoryFact {
  try { parseNativeTextHistoryFact(value); return true; } catch { return false; }
}

export function isNativeCompensationFact(value: unknown): value is NativeCompensationFact {
  try { parseNativeCompensationFact(value); return true; } catch { return false; }
}
