// Replay-safe native v9 delete/replace compensation.
//
// Native origins carry before/after annotation witnesses. Each move locates the
// target's fresh inserted contribution in CURRENT state, then asks the existing
// v16 region planner to apply the opposite witness. Text, annotations, orphan
// state and protected edges therefore replay through one projector path.

import {
  materializeText,
  projectEndpointToOffset,
  textFamilyBasis,
  type ContinuousTextFamily,
} from '../annotated-text-continuous.ts';
import { canonicalTextOp, type Anchor, type OpId } from '../annotated-text.ts';
import { rgaTraversal } from '../annotated-text-family.ts';
import type { DbHandle } from '../driver.ts';
import * as eventHandles from '../event-handle.ts';
import { decodeLogRowData, type LogRowLike } from '../committed-log.ts';
import { annotationDeclarationFingerprint } from '../annotated-text-delete-history.ts';
import {
  computeAffectedClosure,
  digestAffectedClosure,
  regionImageFromStored,
  type RegionDeclaration,
} from '../annotated-text-region-reducer.ts';
import type { RegionEditTransition } from '../annotated-text-region-descriptor.ts';
import {
  buildRegionCompensationEvent,
  loadRegionCompensationContext,
  type RegionCompensationContext,
  type RegionCompensationEvent,
} from '../annotated-text-region-compensation.ts';
import { liveInsertWindow, targetInsertFromEvent } from './annotated-text-compensation-window.ts';
import {
  normalizeOperatedEvent,
  type CanonicalOperatedEvent,
  type CanonicalRegionEdit,
} from '../annotated-text-operated-event.ts';
import { sha256Utf8 } from '../annotated-text-region-limits.ts';
import {
  NATIVE_COMPENSATION_KIND,
  NATIVE_COMPENSATION_VERSION,
  NATIVE_TEXT_HISTORY_KIND,
  parseNativeCompensationFact,
  parseNativeTextHistoryFact,
  type NativeCompensationFact,
  type NativeTextHistoryFact,
} from './annotated-text-native-history.ts';

export type NativeTextCompensationResult =
  | Readonly<{
      outcome: 'applied';
      event: RegionCompensationEvent;
      eventDataText: string;
    }>
  | Readonly<{ outcome: 'noop'; code: 'insert-partially-deleted' | 'target-moved' | 'unsupported-target'; reason: string }>;

function noop(code: 'insert-partially-deleted' | 'target-moved' | 'unsupported-target', reason: string): NativeTextCompensationResult {
  return Object.freeze({ outcome: 'noop', code, reason });
}

function insertFromV14(target: CanonicalOperatedEvent): { opId: OpId; text: string } | null {
  if (target.kind === 'text.apply') {
    const operation = canonicalTextOp(target.operation);
    const payload = operation[5];
    return Array.isArray(payload) && payload[0] === 'insert' && typeof payload[2] === 'string'
      ? { opId: operation[2], text: payload[2] }
      : null;
  }
  if (target.kind === 'text.replace') {
    const operation = canonicalTextOp(target.operations[1]);
    const payload = operation[5];
    return Array.isArray(payload) && payload[0] === 'insert' && typeof payload[2] === 'string'
      ? { opId: operation[2], text: payload[2] }
      : null;
  }
  return null;
}

function targetInsert(target: CanonicalOperatedEvent): { opId: OpId; text: string } | null {
  if (target.kind === 'region.edit') return targetInsertFromEvent(target);
  return insertFromV14(target);
}

/**
 * A v16 `text.kind: 'none'` target changed no text (the planner emits it when
 * replacement equals the covered text). It has no insert scalars to locate, so
 * it must not be mistaken for a delete-only target: the inverse of a text no-op
 * is another text no-op, never a re-insert at the recorded gap.
 */
function targetTextNoopWindow(target: CanonicalOperatedEvent): { from: number; to: number } | null {
  return target.kind === 'region.edit' && target.text.kind === 'none'
    ? { from: target.from, to: target.to }
    : null;
}

function offsetForAnchor(family: ContinuousTextFamily, anchor: Anchor): number | null {
  if (anchor[0] === 'root') return 0;
  const key = `${anchor[1][0][0]}:${anchor[1][0][1]}:${anchor[1][1]}`;
  let offset = 0;
  for (const [, element] of rgaTraversal(family.checkpoint)) {
    if (`${element.op[0]}:${element.op[1]}:${element.ordinal}` === key) {
      return offset + (element.deletedBy.length === 0 ? element.scalar.length : 0);
    }
    if (element.deletedBy.length === 0) offset += element.scalar.length;
  }
  return null;
}

function canonicalFields(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(Object.fromEntries(Object.keys(fields).sort().map((name) => [name, fields[name]])));
}

function currentMatchesSource({
  origin,
  context,
  transitions,
  from,
  direction,
}: {
  origin: NativeTextHistoryFact;
  context: RegionCompensationContext;
  transitions: readonly RegionEditTransition[];
  from: number;
  direction: 'undo' | 'redo';
}): boolean {
  const currentById = new Map(context.annotations.map((image) => [image.id, image]));
  const capturedById = new Map(origin.deleteFact.contribution.annotations.map((image) => [image.id, image]));
  for (const transition of transitions) {
    const id = transition.kind === 'create' ? transition.annotation.id : transition.annotationId;
    const current = currentById.get(id);
    if (transition.kind === 'remove') {
      if (direction === 'undo' && current !== undefined) return false;
      if (direction === 'redo' && current === undefined) return false;
      continue;
    }
    if (transition.kind === 'create') {
      if (direction === 'undo') {
        if (current !== undefined) return false;
        continue;
      }
      if (current === undefined) return false;
      if (current.family !== transition.annotation.family) return false;
      if (canonicalFields(current.fields) !== canonicalFields(transition.annotation.fields)) return false;
      if (JSON.stringify([...current.protectedTargetIds].sort()) !== JSON.stringify([...transition.annotation.protectedTargetIds])) return false;
    } else {
      if (current === undefined || current.family !== capturedById.get(id)?.family) return false;
    }
    const actualRanges = current.memberships.map((membership) => ({
      start: projectEndpointToOffset(context.family, membership.start) - from,
      end: projectEndpointToOffset(context.family, membership.end) - from,
    }));
    const expectedRanges = transition.ranges;
    if (JSON.stringify(actualRanges) !== JSON.stringify(expectedRanges)) return false;
    if (expectedRanges.length === 0 && current.orphan == null) return false;
    if (expectedRanges.length > 0 && current.orphan != null) return false;
  }
  return true;
}

function coveredIds(
  annotations: RegionCompensationContext['annotations'],
  family: ContinuousTextFamily,
  from: number,
  to: number,
): string[] {
  const ids = new Set<string>();
  for (const image of annotations) {
    for (const membership of image.memberships) {
      const start = projectEndpointToOffset(family, membership.start);
      const end = projectEndpointToOffset(family, membership.end);
      if (Math.min(end, to) - Math.max(start, from) > 0) {
        ids.add(image.id);
        break;
      }
    }
  }
  return [...ids].sort();
}

function validateNativePrerequisites({
  origin,
  context,
  transitions,
  db,
}: {
  origin: NativeTextHistoryFact;
  context: RegionCompensationContext;
  transitions: readonly RegionEditTransition[];
  db: DbHandle;
}): string | null {
  const families = origin.deleteFact.contribution.annotations.map((image) => image.family);
  let fingerprint: string;
  try {
    fingerprint = annotationDeclarationFingerprint(context.declarations, families);
  } catch (error) {
    return error instanceof Error ? error.message : 'annotation declaration drift';
  }
  if (fingerprint !== origin.deleteFact.declarationFingerprint) return 'annotation declaration drift';
  const currentById = new Map(context.annotations.map((image) => [image.id, image]));
  const capturedById = new Map(origin.deleteFact.contribution.annotations.map((image) => [image.id, image]));
  const declarationByName = new Map(context.declarations.map((declaration) => [declaration.annotationName, declaration]));
  // Prerequisites are generated only from declared annotation ref fields. Probe
  // exactly that allowlist — a fact must not turn this into a table existence
  // oracle for arbitrary framework tables.
  const allowedPrerequisiteEntities = new Set<string>();
  for (const declaration of context.declarations) {
    for (const field of Object.values(declaration.fields ?? {})) {
      const descriptor = field as { type?: unknown; target?: unknown } | null | undefined;
      if (descriptor?.type !== 'ref') continue;
      const target = descriptor.target;
      const name = typeof target === 'string' ? target : (target as { name?: unknown } | null)?.name;
      if (typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) allowedPrerequisiteEntities.add(name);
    }
  }
  for (const image of origin.deleteFact.contribution.annotations) {
    for (const prerequisite of image.prerequisites) {
      if (!allowedPrerequisiteEntities.has(prerequisite.entity)) return `prerequisite entity '${prerequisite.entity}' is not a declared annotation ref target`;
      const table = `"${prerequisite.entity}"`;
      if (!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(prerequisite.id)) return `prerequisite ${prerequisite.entity}:${prerequisite.id} is missing`;
    }
    const protector = declarationByName.get(image.family);
    for (const targetId of image.protectedTargetIds) {
      const target = capturedById.get(targetId) ?? currentById.get(targetId);
      if (!target || protector?.protects !== target.family) return `protected target '${targetId}' is invalid for '${image.id}'`;
    }
  }
  for (const transition of transitions) {
    if (transition.kind !== 'range.set') continue;
    const current = currentById.get(transition.annotationId);
    if (!current) continue;
    const declaration = declarationByName.get(current.family);
    if ((declaration?.cardinality ?? current.cardinality) === 'one') return `cardinality-one annotation '${current.id}' cannot be range-restored`;
  }
  return null;
}

export function planNativeTextCompensation({
  origin,
  target,
  context,
  actionId,
  direction,
  db,
}: {
  origin: NativeTextHistoryFact;
  target: CanonicalOperatedEvent;
  context: RegionCompensationContext;
  actionId: string;
  direction: 'undo' | 'redo';
  db: DbHandle;
}): NativeTextCompensationResult {
  if (origin.unsupportedOverlap === true) {
    return noop('unsupported-target', 'native delete/replace overlapped an annotation field/removal policy that has no region transition witness');
  }
  const { family, annotations, declarations } = context;
  const text = materializeText(family);
  const insert = targetInsert(target);
  const textNoop = targetTextNoopWindow(target);
  let from: number;
  let to: number;
  if (textNoop) {
    // A recorded text no-op has no live insert scalars; reverse it over the
    // same recorded region so the planner emits another no-op instead of
    // mistaking it for a delete-only gap and re-inserting the covered text.
    if (textNoop.from < 0 || textNoop.from >= textNoop.to || textNoop.to > text.length) {
      return noop('target-moved', 'the recorded text no-op region is outside the live document');
    }
    from = textNoop.from;
    to = textNoop.to;
  } else if (insert) {
    const window = liveInsertWindow(family, insert.opId, insert.text);
    if (!window) return noop('insert-partially-deleted', 'target insert scalars are no longer live in the document');
    from = window.from;
    to = window.to;
  } else {
    const offset = offsetForAnchor(family, origin.deleteFact.contribution.gapAnchor);
    if (offset === null || offset > text.length) return noop('target-moved', 'the recorded delete gap is outside the live document');
    from = offset;
    to = offset;
  }

  const sourceTransitions = direction === 'undo' ? origin.afterTransitions : origin.beforeTransitions;
  if (!currentMatchesSource({ origin, context, transitions: sourceTransitions, from, direction })) {
    return noop('target-moved', 'affected annotation state no longer matches the expected history witness');
  }
  const replacement = textNoop
    ? text.slice(from, to)
    : direction === 'undo'
      ? origin.deleteFact.contribution.text
      : origin.insertContribution?.text ?? '';
  const transitions: readonly RegionEditTransition[] = (direction === 'undo'
    ? origin.beforeTransitions
    : origin.afterTransitions).filter((transition) => !(transition.kind === 'range.set' && transition.ranges.length === 0));
  const invalid = validateNativePrerequisites({ origin, context, transitions, db });
  if (invalid !== null) return noop('unsupported-target', invalid);
  const declarationByName = new Map(declarations.map((declaration: RegionDeclaration) => [declaration.annotationName, declaration]));
  const regionImages = annotations.map((image) => regionImageFromStored(image, declarationByName.get(image.family)));
  const namedIds = transitions.map((transition) => transition.kind === 'create' ? transition.annotation.id : transition.annotationId);
  const closure = computeAffectedClosure({ annotations: regionImages, family, from, to, namedIds });
  const descriptor = Object.freeze({
    version: 10 as const,
    kind: 'region.edit' as const,
    id: family.id,
    basis: textFamilyBasis(family),
    from,
    to,
    coveredTextDigest: sha256Utf8(text.slice(from, to)),
    affectedClosureDigest: digestAffectedClosure(closure),
    expectedCoveredAnnotationIds: coveredIds(annotations, family, from, to),
    replacement,
    transitions,
  });

  const built = buildRegionCompensationEvent({ descriptor, context, actionId });
  if (built.outcome === 'noop') return noop('target-moved', built.reason);
  return Object.freeze({
    outcome: 'applied',
    event: built.event,
    eventDataText: built.eventDataText,
  });
}

function isLogRowLike(value: unknown): value is LogRowLike {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = Object.fromEntries(Object.entries(value));
  return ['scope', 'seq', 'eventType', 'eventData', 'actionId', 'committedAt'].every((key) => Object.hasOwn(record, key));
}

function isCanonicalRegionEvent(value: unknown): value is CanonicalRegionEdit {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = Object.fromEntries(Object.entries(value));
  return record.kind === 'region.edit' && record.wireVersion === 16;
}

export type NativeCompensationApplication = Readonly<{
  events: readonly unknown[];
  privateFact: NativeCompensationFact;
  historyOutcome: 'applied' | 'noop';
}>;

export function compensateNativeTextHistory({
  db,
  name,
  fieldName,
  descriptor,
  scope,
  principal,
  actionId,
  payload,
  sourceFact,
}: {
  db: DbHandle;
  name: string;
  fieldName: string;
  descriptor: unknown;
  scope: string;
  principal: unknown;
  actionId: string;
  payload: {
    readonly id: string;
    readonly history: {
      readonly rootActionId: string;
      readonly targetActionId: string;
      readonly direction: 'undo' | 'redo';
    };
  };
  sourceFact: unknown;
}): NativeCompensationApplication | null {
  const origin = sourceFact && typeof sourceFact === 'object' && !Array.isArray(sourceFact)
    ? Object.fromEntries(Object.entries(sourceFact))
    : null;
  const nativeOrigin = origin?.kind === NATIVE_TEXT_HISTORY_KIND
    ? parseNativeTextHistoryFact(origin)
    : origin?.kind === NATIVE_COMPENSATION_KIND
      ? parseNativeCompensationFact(origin).origin
      : null;
  if (!nativeOrigin) return null;
  const direction = payload.history.direction;
  const linkage = {
    rootActionId: payload.history.rootActionId,
    targetActionId: payload.history.targetActionId,
    direction,
    outcome: 'noop' as const,
  };
  const noop = (code: string, reason: string): NativeCompensationApplication => ({
    events: Object.freeze([]),
    privateFact: Object.freeze({
      version: NATIVE_COMPENSATION_VERSION,
      kind: NATIVE_COMPENSATION_KIND,
      documentId: payload.id,
      linkage,
      noop: Object.freeze({ code, reason }),
      origin: nativeOrigin,
    }),
    historyOutcome: 'noop',
  });
  if (direction === 'redo' && origin?.kind === NATIVE_COMPENSATION_KIND && origin.linkage && typeof origin.linkage === 'object') {
    const priorLinkage = Object.fromEntries(Object.entries(origin.linkage));
    const prior = parseNativeCompensationFact(origin);
    if (priorLinkage.outcome === 'noop') {
      return noop(prior.noop?.code ?? 'prior-noop', prior.noop?.reason ?? 'redo of an already no-opped native compensation');
    }
  }
  const operatedType = eventHandles.native(name, fieldName, 'operated').type;
  const targetRow = db.prepare('SELECT * FROM _Log WHERE scope = ? AND actionId = ? AND eventType = ? ORDER BY seq LIMIT 1')
    .get(scope, payload.history.targetActionId, operatedType);
  if (!isLogRowLike(targetRow)) throw new TypeError('annotated text native compensation target event is missing');
  const decoded = decodeLogRowData(targetRow);
  const target = isCanonicalRegionEvent(decoded)
    ? decoded
    : normalizeOperatedEvent(decoded, { entity: name, field: fieldName });
  const context = loadRegionCompensationContext(
    db,
    { entity: name, field: fieldName },
    payload.id,
    descriptor,
    principal as { type?: string; id?: string },
    scope,
    actionId,
  );
  const planned = planNativeTextCompensation({ origin: nativeOrigin, target, context, actionId, direction, db });
  if (planned.outcome === 'noop') return noop(planned.code, planned.reason);
  const operatedHandle = eventHandles.native(name, fieldName, 'operated');
  return Object.freeze({
    events: Object.freeze([Object.freeze({
      handle: operatedHandle,
      type: operatedHandle.type,
      scope: context.owningScope,
      data: Object.freeze(planned.event),
    })]),
    privateFact: Object.freeze({
      version: NATIVE_COMPENSATION_VERSION,
      kind: NATIVE_COMPENSATION_KIND,
      documentId: payload.id,
      linkage: Object.freeze({ ...linkage, outcome: 'applied' as const }),
      noop: null,
      origin: nativeOrigin,
    }),
    historyOutcome: 'applied',
  });
}
