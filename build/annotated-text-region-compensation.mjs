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


import {
  materializeText,
  projectEndpointToOffset,
  restoreTextFamilySerialized,
  textFamilyBasis,

} from './annotated-text-continuous.mjs';
import { loadAnnotationImages } from './annotated-text-storage.mjs';
import { coveredAnnotationIds } from './entity/annotated-text-covered-ids.mjs';
import { liveInsertWindow, targetInsertFromEvent, targetTextNoopWindow } from './entity/annotated-text-compensation-window.mjs';
import { annotationDeclarationsForLoad, regionDeclarationsFor } from './entity/annotated-text-region-declarations.mjs';
import {
  scalarIndexToUtf16Offset,



} from './annotated-text-delete-history.mjs';
import { ANNOTATED_TEXT_STALE, sha256Utf8 } from './annotated-text-region-limits.mjs';
import {
  computeAffectedClosure,
  digestAffectedClosure,
  regionImageFromStored,
  REGION_POSTIMAGE_DISAGREES,

} from './annotated-text-region-reducer.mjs';

import {
  planRegionEdit,

} from './annotated-text-region-plan.mjs';
import {
  constructV16RegionEvent,

} from './annotated-text-operated-event.mjs';
import { decodeLogRowData,                 } from './committed-log.mjs';
import { ValidationError } from './field-strategy.mjs';
import { getAnnotatedTextCompiledMetadata } from './annotated-text-field.mjs';
import { privateFactFromReceipt, parseCompoundApplicationTransition,                                   } from './compound-contribution-fact.mjs';













function noop(code                            , reason        )                           {
  return Object.freeze({ outcome: 'noop', code, reason });
}

/** SHA-256 actor for a compensation move (fresh per move action id — like the
 *  native compensation path, so per-actor CRDT local counters never collide
 *  across an undo/redo chain). */
export function compensationActor(entity        , field        , documentId        , principalId                    , scope        , actionId        )         {
  return sha256Utf8(`${entity}\u0000${field}\u0000${documentId}\u0000${principalId ?? ''}\u0000${scope}\u0000${actionId}`).slice(0, 32);
}

// ---------------------------------------------------------------------------
// Transaction-bound context loading (mirrors the field policy's admitAndPlan
// loader against the CURRENT state, but standalone so it can also serve the
// history move path).
// ---------------------------------------------------------------------------













/**
 * Load the CURRENT family, affected-annotation views, and compiled declarations
 * for one annotated document inside the move transaction.
 */
export function loadRegionCompensationContext(
  db          ,
  handle                                   ,
  documentId        ,
  fieldDescriptor         ,
  principal                                ,
  scope        ,
  actionId        ,
)                            {
  const prefix = `${handle.entity}_${handle.field}`;
  const compiledMeta = getAnnotatedTextCompiledMetadata(fieldDescriptor);
  if (!compiledMeta) throw new ValidationError(`${handle.entity}.${handle.field}.operation declaration is not compiled`);
  const descriptor = fieldDescriptor                             ;
  const state = db.prepare(
    `SELECT structure_version, family_checkpoint FROM ${prefix}_state WHERE document_id = ?`,
  ).get(documentId);
  if (!state) throw new ValidationError(`${handle.entity}.${handle.field}.operation document does not exist`);
  const family = restoreTextFamilySerialized(state.family_checkpoint          );
  const annotations = loadAnnotationImages(db, {
    prefix,
    documentId,
    declarations: annotationDeclarationsForLoad(compiledMeta, descriptor),
  });
  const stored                                                                     = annotations.map((image) => {
    const annConfig      = (descriptor.annotations                                                 )?.find((a) => a.annotationName === image.family);
    const meta      = compiledMeta.annotationHandles?.[image.family];
    return Object.freeze({
      id: image.id,
      family: image.family,
      fields: image.fields                           ,
      protectedTargetIds: [...image.protectedTargetIds],
      memberships: image.memberships                                        ,
      prerequisites: [...image.prerequisites],
      empty: annConfig?.empty ?? 'delete',
      cardinality: meta?.cardinality ?? 'many',
      orphan: image.orphan ?? null,
    });
  });
  const actor = compensationActor(handle.entity, handle.field, documentId, principal?.id, scope, actionId);
  let maxLamport = 0;
  for (const element of Object.values(family.checkpoint.elements)) {
    if ((element                        ).lamport && (element                       ).lamport > maxLamport) maxLamport = (element                       ).lamport;
  }
  return {
    family,
    structureVersion: state.structure_version          ,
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










function relativeRangesOf(image                 , deletedText        )                                   {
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
}





 )                                    {
  const captured = new Map                       ();
  for (const image of contribution?.contribution.annotations ?? []) {
    captured.set(image.id, {
      id: image.id,
      family: image.family,
      fields: image.fields,
      protectedTargetIds: image.protectedTargetIds,
      ranges: relativeRangesOf(image, deletedText),
    });
  }
  if (target.text.kind === 'none') {
    for (const image of target.witnessBefore ?? []) {
      let ranges                                                         ;
      try {
        ranges = image.memberships.map((membership) => Object.freeze({
          start: projectEndpointToOffset(family, membership.start) - from,
          end: projectEndpointToOffset(family, membership.end) - from,
        }));
      } catch (error) {
        // Only a genuinely lost anchor is recoverable target drift. Other
        // projection failures (a broken derived index, an untrusted family)
        // are internal bugs and must keep throwing.
        const message = (error         ).message ?? '';
        if (message.includes('anchor is lost') || message.includes('anchor element no longer exists') || message.includes('anchor element not found in checkpoint')) return null;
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
  target                     ,
  captured                                    ,
)                                                               {
  const transitions                         = [];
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
      }));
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
}



 )                                {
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
    const message = (error         ).message ?? '';
    if (message === REGION_POSTIMAGE_DISAGREES) {
      return Object.freeze({ outcome: 'noop', code: 'target-moved', reason: `target region is no longer safely compensable: ${REGION_POSTIMAGE_DISAGREES}` });
    }
    if ((error                                    ).failure?.code === ANNOTATED_TEXT_STALE) {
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
}




 )                           {
  const { family, annotations, declarations } = context;
  const text = materializeText(family);

  // Locate the target's inserted run in CURRENT coordinates (by opId, not by
  // stale offsets). Delete-only targets have no insert: their inverse is a pure
  // re-insert at the target's recorded window start.
  const insert = targetInsertFromEvent(target);
  const textNoop = targetTextNoopWindow(target);
  let from        ;
  let to        ;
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








/**
 * Read the target receipt's compound envelope + operated event and the root
 * origin envelope inside the move transaction.
 */
export function readMoveCompensationTarget(
  db          ,
  { scope, entity, field, rootActionId, targetActionId }                                                                                                ,
)                         {
  const receipt = db.prepare(
    'SELECT committedAt FROM _ActionReceipt WHERE scope = :scope AND actionId = :actionId',
  ).get({ scope, actionId: targetActionId })                                       ;
  if (!receipt) throw new TypeError('history move target receipt is missing');
  const envelope = privateFactFromReceipt(db, { scope, actionId: targetActionId, committedAt: receipt.committedAt })                                           ;
  const kind = envelope.kind;
  if (kind !== 'workbench.compound-origin' && kind !== 'workbench.compound-compensation') {
    throw new TypeError('history move target is not a compound contribution envelope');
  }

  const originReceipt = db.prepare(
    'SELECT committedAt FROM _ActionReceipt WHERE scope = :scope AND actionId = :actionId',
  ).get({ scope, actionId: rootActionId })                                       ;
  const originEnvelope = originReceipt
    ? privateFactFromReceipt(db, { scope, actionId: rootActionId, committedAt: originReceipt.committedAt })
    : null;

  const row = db.prepare(
    'SELECT scope, seq, eventType, eventData, actionId, committedAt FROM _Log WHERE scope = :scope AND actionId = :actionId AND eventType = :eventType ORDER BY seq LIMIT 1',
  ).get({ scope, actionId: targetActionId, eventType: `${entity}.${field}.operated` })                          ;

  let event                             = null;
  if (row) {
    const decoded = decodeLogRowData(row);
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)
        && (decoded                             ).wireVersion === 16) event = decoded                       ;
  }

  const contribution = (envelope.contributions[0]                                                                       ) ?? null;
  const originApplication = originEnvelope ? parseCompoundApplicationTransition(originEnvelope.application, 'history origin application') : null;
  return Object.freeze({ envelope, event, contribution, originApplication });
}
