// W3 (#145) slices 2/3 — compound-history APPLIED document compensation.
//
// The compound-origin/compensation envelope stores only the narrow application
// transition and one canonical delete contribution; the operated v16 event the
// target applied carries the rest of the provenance (from/to window, the text
// operations with the insert opId + anchor, and the annotation transitions).
// This module plans the APPLIED inverse against CURRENT state by:
//   1. resolving the target's inserted scalars in the live family via their opId
//      (robust to later collaborator inserts — only the target's own elements
//      are located, never a same-text lookalike),
//   2. building the inverse region descriptor (delete the target's insert,
//      re-insert the text the target removed, reverse every annotation
//      transition), and
//   3. running it through W1's shared reducer machinery (planRegionEdit +
//      constructV16RegionEvent) which re-validates basis/digests/closure and
//      emits a fresh v16 operated event.
//
// Where the design's rev-2 matrix says "unsafe to compensate", the planner
// returns a whole-compound NOOP (missing anchor, collaborator divergent
// memberships, digest/closure staleness, unsupported target). It never plans a
// partial compensation: a valid target that is unsafe against current state
// becomes noop. Malformed durable v16 data and application-CAS failures throw,
// rolling the whole move back in the caller.

import type { DbHandle } from './driver.ts';
import {
  materializeText,
  projectEndpointToOffset,
  restoreTextFamilySerialized,
  textFamilyBasis,
  type ContinuousTextFamily,
} from './annotated-text-continuous.ts';
import { loadAnnotationImages } from './annotated-text-storage.ts';
import { coveredAnnotationIds } from './entity/annotated-text-covered-ids.ts';
import { AnnotatedTextLostAnchorError } from './entity/annotated-text-lost-anchor.ts';
import { liveInsertWindow, targetInsertFromEvent, targetTextNoopWindow } from './entity/annotated-text-compensation-window.ts';
import { annotationDeclarationsForLoad, regionDeclarationsFor } from './entity/annotated-text-region-declarations.ts';
import {
  scalarIndexToUtf16Offset,
  type AnnotationImage,
  type DeleteFact,
  type StoredAnnotationImage,
} from './annotated-text-delete-history.ts';
import { ANNOTATED_TEXT_STALE, sha256Utf8 } from './annotated-text-region-limits.ts';
import type { AnnotatedTextGeometryAnchor } from './annotated-text-anchor.ts';
import {
  computeAffectedClosure,
  digestAffectedClosure,
  regionImageFromStored,
  REGION_POSTIMAGE_DISAGREES,
  type RegionDeclaration,
} from './annotated-text-region-reducer.ts';
import type { RegionEditTransition } from './annotated-text-region-descriptor.ts';
import {
  planRegionEdit,
  type RegionPlan,
} from './annotated-text-region-plan.ts';
import {
  constructV16RegionEvent,
  type CanonicalRegionEdit,
} from './annotated-text-operated-event.ts';
import { decodeLogRowData, type LogRowLike } from './committed-log.ts';
import { ValidationError } from './field-strategy.ts';
import { getAnnotatedTextCompiledMetadata } from './annotated-text-field.ts';
import { privateFactFromReceipt, parseCompoundApplicationTransition, type CompoundContributionEnvelope } from './compound-contribution-fact.ts';

export type RegionCompensationNoopCode = 'no-insert' | 'insert-partially-deleted' | 'target-moved' | 'missing-contribution-capture' | 'noop-target' | 'unsupported-target';

export type RegionCompensationResult =
  | Readonly<{
      outcome: 'applied';
      plan: RegionPlan;
      event: { version: 16; id: string; before: unknown; after: unknown; operation: Record<string, unknown>; facts: unknown };
      eventDataText: string;
      contribution: DeleteFact | null;
    }>
  | Readonly<{ outcome: 'noop'; code: RegionCompensationNoopCode; reason: string }>;

function noop(code: RegionCompensationNoopCode, reason: string): RegionCompensationResult {
  return Object.freeze({ outcome: 'noop', code, reason });
}

/** SHA-256 actor for a compensation move (fresh per move action id — like the
 *  native compensation path, so per-actor CRDT local counters never collide
 *  across an undo/redo chain). */
export function compensationActor(entity: string, field: string, documentId: string, principalId: string | undefined, scope: string, actionId: string): string {
  return sha256Utf8(`${entity}\u0000${field}\u0000${documentId}\u0000${principalId ?? ''}\u0000${scope}\u0000${actionId}`).slice(0, 32);
}

// ---------------------------------------------------------------------------
// Transaction-bound context loading (mirrors the field policy's admitAndPlan
// loader against the CURRENT state, but standalone so it can also serve the
// history move path).
// ---------------------------------------------------------------------------

export interface RegionCompensationContext {
  family: ContinuousTextFamily;
  structureVersion: number;
  annotations: readonly (StoredAnnotationImage & { empty?: string; cardinality?: string })[];
  declarations: readonly RegionDeclaration[];
  actor: string;
  lamport: number;
  owningScope: string;
  entity: string;
  field: string;
}

/**
 * Load the CURRENT family, affected-annotation views, and compiled declarations
 * for one annotated document inside the move transaction.
 */
export function loadRegionCompensationContext(
  db: DbHandle,
  handle: { entity: string; field: string },
  documentId: string,
  fieldDescriptor: unknown,
  principal: { type?: string; id?: string },
  scope: string,
  actionId: string,
): RegionCompensationContext {
  const prefix = `${handle.entity}_${handle.field}`;
  const compiledMeta = getAnnotatedTextCompiledMetadata(fieldDescriptor);
  if (!compiledMeta) throw new ValidationError(`${handle.entity}.${handle.field}.operation declaration is not compiled`);
  const descriptor = fieldDescriptor as { annotations?: unknown };
  const state = db.prepare(
    `SELECT structure_version, family_checkpoint FROM ${prefix}_state WHERE document_id = ?`,
  ).get(documentId);
  if (!state) throw new ValidationError(`${handle.entity}.${handle.field}.operation document does not exist`);
  const family = restoreTextFamilySerialized(state.family_checkpoint as string);
  const annotations = loadAnnotationImages(db, {
    prefix,
    documentId,
    declarations: annotationDeclarationsForLoad(compiledMeta, descriptor),
  });
  const stored: (StoredAnnotationImage & { empty: string; cardinality: string })[] = annotations.map((image) => {
    const annConfig: any = (descriptor.annotations as Array<{ annotationName: string }> | undefined)?.find((a) => a.annotationName === image.family);
    const meta: any = compiledMeta.annotationHandles?.[image.family];
    return Object.freeze({
      id: image.id,
      family: image.family,
      fields: image.fields as Record<string, unknown>,
      protectedTargetIds: [...image.protectedTargetIds],
      memberships: image.memberships as StoredAnnotationImage['memberships'],
      prerequisites: [...image.prerequisites],
      empty: annConfig?.empty ?? 'delete',
      cardinality: meta?.cardinality ?? 'many',
      orphan: image.orphan ?? null,
      ...(image.anchor ? { anchor: image.anchor } : {}),
    });
  });
  const actor = compensationActor(handle.entity, handle.field, documentId, principal?.id, scope, actionId);
  let maxLamport = 0;
  for (const element of Object.values(family.checkpoint.elements)) {
    if ((element as { lamport?: number }).lamport && (element as { lamport: number }).lamport > maxLamport) maxLamport = (element as { lamport: number }).lamport;
  }
  return {
    family,
    structureVersion: state.structure_version as number,
    annotations: stored,
    declarations: regionDeclarationsFor(compiledMeta, descriptor),
    actor,
    lamport: maxLamport + 1,
    // Composition validated that the declared field's owning scope equals the
    // outer action scope; the move operates in that same scope.
    owningScope: scope,
    entity: handle.entity,
    field: handle.field,
  };
}

// ---------------------------------------------------------------------------
// Inverse descriptor construction
// ---------------------------------------------------------------------------

interface ReversalImage {
  id: string;
  family: string;
  fields: Readonly<Record<string, unknown>>;
  protectedTargetIds: readonly string[];
  /** Window-relative UTF-16 ranges, the grammar of a region transition. */
  ranges: readonly Readonly<{ start: number; end: number }>[];
  anchor?: AnnotatedTextGeometryAnchor;
}

function relativeRangesOf(image: AnnotationImage, deletedText: string): { start: number; end: number }[] {
  return image.ranges.map((range) => Object.freeze({
    start: scalarIndexToUtf16Offset(deletedText, range.startScalar),
    end: scalarIndexToUtf16Offset(deletedText, range.endScalar),
  }));
}

/**
 * The pre-target images needed to reverse `remove`/`range.set` transitions.
 * Normal targets carry them in the delete contribution; a text no-op has no
 * contribution, so its own `witnessBefore` is the preimage authority. Both
 * sources normalize to the same window-relative range shape.
 */
function capturedReversalImages({
  target,
  contribution,
  deletedText,
  family,
  from,
}: {
  target: CanonicalRegionEdit;
  contribution: DeleteFact | null;
  deletedText: string;
  family: ContinuousTextFamily;
  from: number;
}): Map<string, ReversalImage> | null {
  const captured = new Map<string, ReversalImage>();
  for (const image of contribution?.contribution.annotations ?? []) {
    captured.set(image.id, {
      id: image.id,
      family: image.family,
      fields: image.fields,
      protectedTargetIds: image.protectedTargetIds,
      ranges: relativeRangesOf(image, deletedText),
    });
  }
  for (const image of target.witnessBefore ?? []) {
    if (image.anchor) captured.set(image.id, { id: image.id, family: image.family, fields: image.fields, protectedTargetIds: image.protectedTargetIds, ranges: [], anchor: image.anchor });
  }
  if (target.text.kind === 'none') {
    for (const image of target.witnessBefore ?? []) {
      if (image.anchor) continue;
      let ranges: ReadonlyArray<Readonly<{ start: number; end: number }>>;
      try {
        ranges = image.memberships.map((membership) => Object.freeze({
          start: projectEndpointToOffset(family, membership.start) - from,
          end: projectEndpointToOffset(family, membership.end) - from,
        }));
      } catch (error) {
        // Only a genuinely lost anchor is recoverable target drift. Other
        // projection failures (a broken derived index, an untrusted family)
        // are internal bugs and must keep throwing.
        if (error instanceof AnnotatedTextLostAnchorError) return null;
        throw error;
      }
      captured.set(image.id, {
        id: image.id,
        family: image.family,
        fields: image.fields,
        protectedTargetIds: image.protectedTargetIds,
        ranges,
      });
    }
  }
  return captured;
}

function reverseTransitions(
  target: CanonicalRegionEdit,
  captured: ReadonlyMap<string, ReversalImage>,
): { transitions: RegionEditTransition[]; noop: string | null } {
  const transitions: RegionEditTransition[] = [];
  for (const transition of target.transitions) {
    if (transition.kind === 'create') {
      transitions.push(Object.freeze({ kind: 'remove', annotationId: transition.annotation.id }));
      continue;
    }
    const image = captured.get(transition.annotationId);
    if (transition.kind === 'remove') {
      if (!image) return { transitions, noop: `removed annotation '${transition.annotationId}' was not captured by the target contribution` };
      transitions.push(Object.freeze({
        kind: 'create',
        annotation: Object.freeze({
          id: image.id,
          family: image.family,
          fields: image.fields,
          protectedTargetIds: image.protectedTargetIds,
        }),
        ranges: image.ranges,
        ...(image.anchor ? { anchor: image.anchor } : {}),
      }));
      continue;
    }
    if (transition.kind === 'anchor.set') {
      if (!image?.anchor) return { transitions, noop: `re-anchored annotation '${transition.annotationId}' was not captured by the target contribution` };
      transitions.push(Object.freeze({ kind: 'anchor.set', annotationId: transition.annotationId, anchor: image.anchor }));
      continue;
    }
    // range.set inverse: restore the ORIGINAL (pre-target) memberships from the
    // captured image, expressed as window-relative UTF-16 ranges.
    if (!image) return { transitions, noop: `re-ranged annotation '${transition.annotationId}' was not captured by the target contribution` };
    transitions.push(Object.freeze({
      kind: 'range.set',
      annotationId: transition.annotationId,
      ranges: image.ranges,
    }));
  }
  return { transitions, noop: null };
}

export type RegionCompensationEvent = Extract<RegionCompensationResult, { outcome: 'applied' }>['event'];

export type RegionCompensationBuildResult =
  | Readonly<{ outcome: 'applied'; plan: RegionPlan; event: RegionCompensationEvent; eventDataText: string }>
  | Readonly<{ outcome: 'noop'; code: 'target-moved'; reason: string }>;

/**
 * The single v16 construction seam for history compensation. Both the compound
 * planner and the native delete/replace planner prepare a v10 descriptor against
 * CURRENT state and delegate the plan + v16 emit here, so
 * `constructV16RegionEvent` keeps exactly one owning module (W1b authority gate).
 */
export function buildRegionCompensationEvent({
  descriptor,
  context,
  actionId,
}: {
  descriptor: unknown;
  context: RegionCompensationContext;
  actionId: string;
}): RegionCompensationBuildResult {
  const { family, structureVersion, annotations, declarations, actor, lamport } = context;
  try {
    const plan = planRegionEdit({
      descriptor,
      family,
      structureVersion,
      annotations,
      declarations,
      actor,
      lamport,
    });
    const built = constructV16RegionEvent(plan, {
      owningScope: context.owningScope,
      entity: context.entity ?? '',
      field: context.field ?? '',
      documentId: plan.descriptor.id,
      actionId,
    });
    return Object.freeze({ outcome: 'applied', plan, event: built.event, eventDataText: built.eventDataText });
  } catch (error) {
    // Only an actual postimage disagreement is a recoverable "target moved"
    // outcome. The other regionStaleError cases compare a descriptor built in
    // THIS transaction against the SAME context, so they signal an internal
    // bug, not collaborator interference — map them to a noop and they become
    // permanently invisible. Let them throw (and roll the move back) instead.
    const message = (error as Error).message ?? '';
    if (message === REGION_POSTIMAGE_DISAGREES) {
      return Object.freeze({ outcome: 'noop', code: 'target-moved', reason: `target region is no longer safely compensable: ${REGION_POSTIMAGE_DISAGREES}` });
    }
    if ((error as { failure?: { code?: unknown } }).failure?.code === ANNOTATED_TEXT_STALE) {
      // A stale error here means the descriptor built in this transaction
      // disagrees with the very context it was built from: an internal bug.
      // Rethrow as a plain error so the pipeline logs it as internal instead
      // of presenting it to the client as a retryable conflict.
      throw new Error(`internal region compensation disagreement: ${message}`);
    }
    throw error;
  }
}

/**
 * Plan the APPLIED compensation for one compound history move. `target` is the
 * parsed v16 operated event the target receipt applied; `contribution` is that
 * receipt's stored delete contribution (null for insert-only targets). On the
 * rev-2 matrix outcomes: an unsafe-to-compensate target yields `noop` (the
 * caller commits the whole-compound noop); anything malformed throws.
 */
export function planRegionCompensation({
  target,
  contribution,
  context,
  actionId,
}: {
  target: CanonicalRegionEdit;
  contribution: DeleteFact | null;
  context: RegionCompensationContext;
  actionId: string;
}): RegionCompensationResult {
  const { family, annotations, declarations } = context;
  const text = materializeText(family);

  // Locate the target's inserted run in CURRENT coordinates (by opId, not by
  // stale offsets). Delete-only targets have no insert: their inverse is a pure
  // re-insert at the target's recorded window start.
  const insert = targetInsertFromEvent(target);
  const textNoop = targetTextNoopWindow(target);
  let from: number;
  let to: number;
  if (textNoop) {
    // A recorded no-op has no insert scalars; reverse it over its own region so
    // the planner emits another no-op rather than an empty-region insert.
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
    if (target.from < 0 || target.from > text.length) return noop('target-moved', 'target window is outside the live document');
    from = target.from;
    to = target.from;
  }

  const covered = text.slice(from, to);
  const deletedText = textNoop ? covered : contribution?.contribution.text ?? '';
  // The inverse replaces the target's inserted text with the text the target
  // removed. For a text no-op the replacement equals the covered text, so the
  // planner emits another no-op. For an insert-only target the removed text is
  // empty (pure delete).
  const inverseReplacement = textNoop ? covered : deletedText;

  const captured = capturedReversalImages({ target, contribution, deletedText, family, from });
  if (!captured) return noop('target-moved', 'a text no-op target has unprojectable preimage ranges');
  const reversed = reverseTransitions(target, captured);
  if (reversed.noop) return noop('missing-contribution-capture', reversed.noop);

  // Descriptor digests from CURRENT state (mirrors the planner's validation).
  const declarationByName = new Map(declarations.map((d) => [d.annotationName, d]));
  const regionImages = annotations.map((image) => regionImageFromStored(image, declarationByName.get(image.family)));
  const namedIds = reversed.transitions
    .map((t) => (t.kind === 'create' ? t.annotation.id : t.annotationId));
  const closure = computeAffectedClosure({ annotations: regionImages, family, from, to, namedIds });
  const existingText = text.slice(from, to);
  const descriptor = Object.freeze({
    version: 10,
    kind: 'region.edit',
    id: family.id,
    basis: textFamilyBasis(family),
    from,
    to,
    coveredTextDigest: sha256Utf8(existingText),
    affectedClosureDigest: digestAffectedClosure(closure),
    expectedCoveredAnnotationIds: coveredAnnotationIds(annotations, family, from, to),
    replacement: inverseReplacement,
    transitions: reversed.transitions,
  });

  const built = buildRegionCompensationEvent({ descriptor, context, actionId });
  if (built.outcome === 'noop') return built;
  return Object.freeze({
    outcome: 'applied',
    plan: built.plan,
    event: built.event,
    eventDataText: built.eventDataText,
    contribution: built.plan.contribution,
  });
}

// ---------------------------------------------------------------------------
// Pipeline-facing move helper: read the root/target receipts inside the move
// transaction and plan the whole-compound outcome.
// ---------------------------------------------------------------------------

export interface MoveCompensationTarget {
  envelope: CompoundContributionEnvelope;
  event: CanonicalRegionEdit | null;
  contribution: import('./annotated-text-delete-history.ts').DeleteFact | null;
  originApplication: Readonly<{ before: unknown; after: unknown }> | null;
}

/**
 * Read the target receipt's compound envelope + operated event and the root
 * origin envelope inside the move transaction.
 */
export function readMoveCompensationTarget(
  db: DbHandle,
  { scope, entity, field, rootActionId, targetActionId }: { scope: string; entity: string; field: string; rootActionId: string; targetActionId: string },
): MoveCompensationTarget {
  const receipt = db.prepare(
    'SELECT committedAt FROM _ActionReceipt WHERE scope = :scope AND actionId = :actionId',
  ).get({ scope, actionId: targetActionId }) as { committedAt: string } | undefined;
  if (!receipt) throw new TypeError('history move target receipt is missing');
  const envelope = privateFactFromReceipt(db, { scope, actionId: targetActionId, committedAt: receipt.committedAt }) as unknown as CompoundContributionEnvelope;
  const kind = envelope.kind;
  if (kind !== 'workbench.compound-origin' && kind !== 'workbench.compound-compensation') {
    throw new TypeError('history move target is not a compound contribution envelope');
  }

  const originReceipt = db.prepare(
    'SELECT committedAt FROM _ActionReceipt WHERE scope = :scope AND actionId = :actionId',
  ).get({ scope, actionId: rootActionId }) as { committedAt: string } | undefined;
  const originEnvelope = originReceipt
    ? privateFactFromReceipt(db, { scope, actionId: rootActionId, committedAt: originReceipt.committedAt })
    : null;

  const row = db.prepare(
    'SELECT scope, seq, eventType, eventData, actionId, committedAt FROM _Log WHERE scope = :scope AND actionId = :actionId AND eventType = :eventType ORDER BY seq LIMIT 1',
  ).get({ scope, actionId: targetActionId, eventType: `${entity}.${field}.operated` }) as LogRowLike | undefined;

  let event: CanonicalRegionEdit | null = null;
  if (row) {
    const decoded = decodeLogRowData(row);
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)
        && (decoded as { wireVersion?: unknown }).wireVersion === 16) event = decoded as CanonicalRegionEdit;
  }

  const contribution = (envelope.contributions[0] as import('./annotated-text-delete-history.ts').DeleteFact | undefined) ?? null;
  const originApplication = originEnvelope ? parseCompoundApplicationTransition(originEnvelope.application, 'history origin application') : null;
  return Object.freeze({ envelope, event, contribution, originApplication });
}
