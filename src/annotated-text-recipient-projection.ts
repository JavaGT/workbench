// Public recipient projection for the blockless annotated-text model (issue #33).
//
// The canonical document is ONE continuous text plus document-scoped
// annotation ranges. A denied protector redacts its range (inline placeholder)
// or, when unprojectable, restricts the whole document (fail closed — never
// partial disclosure). Ranges are mapped from canonical offsets to
// recipient-visible offsets (hidden intervals removed).

import { getAnnotatedTextCompiledMetadata, resolveDeclarationMeasurementExtension } from './annotated-text-field.ts';
import {
  canonicalToWireIntervals,
  coversWholeDocument,
  offsetIntervalsIntersect,
  sortAndMergeIntervals,
} from './annotated-text-ranges.ts';
import type { OffsetInterval } from './annotated-text-ranges.ts';

// Snapshot minting needs the canonical intervals to bind an authoring token,
// but those intervals must never serialize with the recipient.
const recipientRedactionIntervals = new WeakMap<any, any>();

export function authoringRedactionsForRecipient(recipient: any) {
  return recipientRedactionIntervals.get(recipient) ?? [];
}

// The authoring redaction entry a recipient's position frame carries: the
// hidden interval's CANONICAL [start, end) plus the wire (recipient-visible)
// marker position `visibleStart` where it renders. This is the inverse
// coordinate table of the projection: the recipient edits against wire
// offsets, the server maps them back to canonical before planning.
export interface AuthoringRedaction {
  visibleStart: number;
  start: number;
  end: number;
}

/**
 * Map a redacted recipient's WIRE offset (an index into the projected
 * recipient text, where every denied interval is a zero-width marker at its
 * `visibleStart`) to the canonical offset that offset edits. A collapsed
 * offset AT a marker is the non-editable-gap boundary: affinity selects the
 * visible neighbor ('left' → the interval's canonical start, 'right' → its
 * end). A RANGE endpoint pins to the boundary facing the range's interior
 * (`side` 'right' for a range starting at a marker, 'left' for one ending
 * there), so a selection adjacent to a placeholder deletes visible text only.
 */
export function mapVisibleOffsetToCanonical(offset: number, affinity: 'left' | 'right', redactions: readonly AuthoringRedaction[], side: 'left' | 'right' | null = null): number {
  let hidden = 0;
  for (const redaction of redactions) {
    if (offset < redaction.visibleStart) break;
    if (offset === redaction.visibleStart) {
      if (side === 'left') return redaction.start;
      if (side === 'right') return redaction.end;
      return affinity === 'right' ? redaction.end : redaction.start;
    }
    hidden += redaction.end - redaction.start;
  }
  return offset + hidden;
}

function fail(message: string): never { throw new Error(`annotated-text recipient projection: ${message}`); }

/**
 * The one protector-activation policy, shared by canonical snapshot projection
 * and recipient projection. A protecting annotation is active only when it is
 * not orphaned, owns at least one range, and either covers the whole document
 * or intersects a protected target's range. A whole-document protector covers
 * every target; a rangeless protector or target can never activate.
 *
 * Stale protectedTargetIds are invalid canonical state and fail closed through
 * `onUnknownTarget`. All targets are validated before the result is returned,
 * so an early activating target cannot hide a later stale one.
 */
export function isProtectorActive({
  protectedTargetIds,
  ownRanges,
  knownTargetIds,
  rangesForTarget,
  textLength,
  orphan = false,
  onUnknownTarget,
}: {
  protectedTargetIds: readonly string[] | null | undefined;
  ownRanges: readonly OffsetInterval[];
  knownTargetIds: ReadonlySet<string>;
  rangesForTarget: (targetId: string) => readonly OffsetInterval[] | undefined;
  textLength: number;
  orphan?: boolean;
  onUnknownTarget?: (targetId: string) => void;
}): boolean {
  if (orphan || !protectedTargetIds?.length || ownRanges.length === 0) return false;
  const wholeDocument = coversWholeDocument(ownRanges, textLength);
  let active = false;
  for (const targetId of protectedTargetIds) {
    if (!knownTargetIds.has(targetId)) onUnknownTarget?.(targetId);
    const targetRanges = rangesForTarget(targetId);
    if (wholeDocument || (targetRanges && offsetIntervalsIntersect(ownRanges, targetRanges))) active = true;
  }
  return active;
}

function freeze(value: any) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key in value) {
      if (Object.hasOwn(value, key)) freeze(value[key]);
    }
    Object.freeze(value);
  }
  return value;
}

function exact(value: any, keys: string[], label: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) fail(`${label} has invalid shape`);
}

const recipientSources = new WeakSet<object>();

export interface AnnotatedTextRecipientAnnotation {
  id: string;
  family: string;
  fields: Record<string, any>;
  owner?: string;
  protectedTargetIds?: string[];
}

export interface AnnotatedTextRecipientRange {
  annotationId: string;
  start: number;
  end: number;
  anchoredStart?: unknown;
  anchoredEnd?: unknown;
}

type CanonicalRanges = AnnotatedTextRecipientRange | AnnotatedTextRecipientRange[];

function rangesOf(value: CanonicalRanges | undefined): readonly AnnotatedTextRecipientRange[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

export interface AnnotatedTextRecipientMeasurement {
  id: string;
  family: string;
  formatVersion: number;
  payload: any;
}

export interface AnnotatedTextRecipientOrphan {
  id: string;
  family: string;
  fields: Record<string, any>;
  savedQuote: string;
  savedRange: [number, number];
  owner?: string;
}

interface CanonicalAnnotatedText {
  kind: string;
  version: number;
  text: string;
  annotations: AnnotatedTextRecipientAnnotation[];
  ranges: AnnotatedTextRecipientRange[];
  measurements: AnnotatedTextRecipientMeasurement[];
  capabilityHints: string[];
  orphans?: AnnotatedTextRecipientOrphan[];
}

export interface AnnotatedTextRecipientDecisions {
  version: number;
  protectors: Array<{ protectorId: string; outcome: string }>;
  capabilityHints: string[];
}

export interface AnnotatedTextRecipientSource {
  readonly version: 1;
  readonly text: string;
  readonly rangeFormat: 'offset' | 'anchored';
  readonly annotations: readonly AnnotatedTextRecipientAnnotation[];
  readonly ranges: readonly AnnotatedTextRecipientRange[];
  readonly measurements: readonly AnnotatedTextRecipientMeasurement[];
  readonly orphans: readonly AnnotatedTextRecipientOrphan[];
}

/** Mint the only source capability accepted by the recipient policy. */
export function createAnnotatedTextRecipientSource(source: AnnotatedTextRecipientSource): AnnotatedTextRecipientSource {
  exact(source, ['version', 'text', 'rangeFormat', 'annotations', 'ranges', 'measurements', 'orphans'], 'source');
  if (Object.getPrototypeOf(source) !== Object.prototype) fail('source must be a plain capability object');
  if (typeof source.text !== 'string' || !['offset', 'anchored'].includes(source.rangeFormat)
      || !Array.isArray(source.annotations) || !Array.isArray(source.ranges)
      || !Array.isArray(source.measurements) || !Array.isArray(source.orphans)) fail('source data is invalid');
  const capability = Object.freeze(source);
  recipientSources.add(capability);
  return capability;
}

function freezeArray<T>(values: T[]): readonly T[] {
  return Object.freeze(values);
}

function pointShape(value: any): string {
  const anchor = value[1];
  return anchor[0] === 'root'
    ? `r:${value[2]}`
    : `e:${anchor[1][0][0]}:${anchor[1][0][1]}:${anchor[1][1]}:${value[2]}`;
}

function internValue(value: object, values: object[], byIdentity: WeakMap<object, number>, byShape: Map<string, number>, shapeOf: (value: any) => string): number {
  const known = byIdentity.get(value);
  if (known !== undefined) return known;
  const shape = shapeOf(value);
  const matching = byShape.get(shape);
  if (matching !== undefined) {
    byIdentity.set(value, matching);
    return matching;
  }
  const index = values.length;
  values.push(value);
  byIdentity.set(value, index);
  byShape.set(shape, index);
  return index;
}

export function projectAnnotatedTextRecipient({ source, descriptor, decisions }: {
  source: AnnotatedTextRecipientSource;
  descriptor: any;
  decisions: AnnotatedTextRecipientDecisions;
}): any {
  const meta = getAnnotatedTextCompiledMetadata(descriptor);
  if (!meta) fail('descriptor must be compiled');
  exact(source, ['version', 'text', 'rangeFormat', 'annotations', 'ranges', 'measurements', 'orphans'], 'source');
  if (!recipientSources.has(source)) fail('source was not created by the recipient source factory');
  exact(decisions, ['version', 'protectors', 'capabilityHints'], 'decisions');
  if (source.version !== 1 || decisions.version !== 1 || typeof source.text !== 'string' ||
      !['offset', 'anchored'].includes(source.rangeFormat) || !Array.isArray(source.annotations) || !Array.isArray(source.ranges) ||
      !Array.isArray(source.measurements) || !Array.isArray(source.orphans) ||
      !Array.isArray(decisions.protectors) || !Array.isArray(decisions.capabilityHints)) fail('invalid version or collection');

  const canonicalText = source.text;
  const rangeFormat = source.rangeFormat;
  if (typeof canonicalText !== 'string' || !['offset', 'anchored'].includes(rangeFormat)) fail('source text or range format is invalid');
  const textLength = canonicalText.length;
  const annotations = new Map<string, AnnotatedTextRecipientAnnotation>();
  for (const annotation of source.annotations) {
    const keys = annotation?.protectedTargetIds === undefined
      ? (annotation?.owner === undefined ? ['id', 'family', 'fields'] : ['id', 'family', 'fields', 'owner'])
      : (annotation?.owner === undefined ? ['id', 'family', 'fields', 'protectedTargetIds'] : ['id', 'family', 'fields', 'owner', 'protectedTargetIds']);
    exact(annotation, keys, 'annotation');
    if (typeof annotation.id !== 'string' || annotations.has(annotation.id) || !Object.hasOwn(meta.annotationHandles, annotation.family)) fail('annotation is invalid');
    if (annotation.protectedTargetIds !== undefined && (!Object.hasOwn(meta.protectingFamilies, annotation.family) || !Array.isArray(annotation.protectedTargetIds) || annotation.protectedTargetIds.some((id: unknown, i: number, all: unknown[]) => typeof id !== 'string' || (i > 0 && (typeof all[i - 1] !== 'string' || (all[i - 1] as string) >= id))))) fail('protector targets are invalid');
    annotations.set(annotation.id, annotation);
  }

  // Document-scoped ranges: absolute offsets. An annotation may own ZERO or MORE
  // (disjoint) ranges: an exclusive 'one'-cardinality apply trims the overlapped
  // middle of a same-family annotation into left/right remnants, so a single
  // annotation is no longer guaranteed one contiguous range.
  const relevantRangeIds = new Set<string>();
  for (const annotation of annotations.values()) {
    if (!Object.hasOwn(meta.protectingFamilies, annotation.family) || !annotation.protectedTargetIds?.length) continue;
    relevantRangeIds.add(annotation.id);
    for (const targetId of annotation.protectedTargetIds) relevantRangeIds.add(targetId);
  }
  const rangeByAnnotation = new Map<string, CanonicalRanges>();
  let anchoredRangeCount = 0;
  let rangeCount = 0;
  for (const range of source.ranges) {
    const anchored = range?.anchoredStart !== undefined || range?.anchoredEnd !== undefined;
    exact(range, anchored ? ['annotationId', 'start', 'end', 'anchoredStart', 'anchoredEnd'] : ['annotationId', 'start', 'end'], 'range');
    if (anchored && (range.anchoredStart === undefined || range.anchoredEnd === undefined)) fail('range is invalid');
    const annotation = annotations.get(range.annotationId);
    if (!annotation || !Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) ||
        range.start < 0 || range.end < range.start || range.end > textLength) fail('range is invalid');
    if (relevantRangeIds.has(range.annotationId)) {
      const own = rangeByAnnotation.get(range.annotationId);
      if (Array.isArray(own)) own.push(range);
      else if (own) rangeByAnnotation.set(range.annotationId, [own, range]);
      else rangeByAnnotation.set(range.annotationId, range);
    }
    rangeCount += 1;
    if (anchored) anchoredRangeCount += 1;
  }

  const orphanIds = new Set<string>();
  const disclosableOrphans: AnnotatedTextRecipientOrphan[] = [];
  for (const orphan of source.orphans) {
    exact(orphan, orphan?.owner === undefined ? ['id', 'family', 'fields', 'savedQuote', 'savedRange'] : ['id', 'family', 'fields', 'owner', 'savedQuote', 'savedRange'], 'orphan');
    if (typeof orphan.id !== 'string' || orphanIds.has(orphan.id) || !Object.hasOwn(meta.annotationHandles, orphan.family) ||
        typeof orphan.savedQuote !== 'string' || !Array.isArray(orphan.savedRange) || orphan.savedRange.length !== 2 ||
        !Number.isSafeInteger(orphan.savedRange[0]) || !Number.isSafeInteger(orphan.savedRange[1]) || orphan.savedRange[0] < 0 || orphan.savedRange[1] < orphan.savedRange[0]) fail('orphan is invalid');
    if (annotations.has(orphan.id)) fail('orphan id conflicts with active annotation');
    orphanIds.add(orphan.id);
    disclosableOrphans.push(orphan);
  }

  const measurementIds = new Set<string>();
  const measurements: AnnotatedTextRecipientMeasurement[] = [];
  for (const measurement of source.measurements) {
    exact(measurement, ['id', 'family', 'formatVersion', 'payload'], 'measurement');
    if (typeof measurement.id !== 'string' || measurementIds.has(measurement.id) ||
        !Object.hasOwn(meta.measurementHandles, measurement.family) || !Number.isSafeInteger(measurement.formatVersion) || measurement.formatVersion < 1) fail('measurement is invalid');
    measurementIds.add(measurement.id);
    measurements.push(measurement);
  }

  // Protector activation uses the one shared policy. isProtectorActive also
  // validates EVERY protectedTargetIds entry before returning, so a stale id
  // fails closed even when an earlier target already activates.
  const knownTargetIds = new Set(annotations.keys());
  const active = new Set<string>();
  for (const annotation of annotations.values()) {
    if (!Object.hasOwn(meta.protectingFamilies, annotation.family) || !annotation.protectedTargetIds?.length) continue;
    if (isProtectorActive({
      protectedTargetIds: annotation.protectedTargetIds,
      ownRanges: rangesOf(rangeByAnnotation.get(annotation.id)),
      knownTargetIds,
      rangesForTarget: (targetId) => {
        const ranges = rangeByAnnotation.get(targetId);
        return ranges === undefined ? undefined : rangesOf(ranges);
      },
      textLength,
      onUnknownTarget: (targetId) => fail(`protector '${annotation.id}' names an unknown protected target '${targetId}'`),
    })) active.add(annotation.id);
  }

  const outcomes = new Map<string, string>();
  for (const decision of decisions.protectors) {
    exact(decision, ['protectorId', 'outcome'], 'protector decision');
    if (!active.has(decision.protectorId) || outcomes.has(decision.protectorId) || !['allow', 'deny'].includes(decision.outcome)) fail('protector decisions must exactly match active protectors');
    outcomes.set(decision.protectorId, decision.outcome);
  }
  if (outcomes.size !== active.size) fail('protector decisions must exactly match active protectors');
  const capabilityHints = new Set<string>();
  for (const hint of decisions.capabilityHints) {
    if (typeof hint !== 'string' || !Object.hasOwn(meta.capabilityHandles ?? {}, hint) || capabilityHints.has(hint)) fail('capability hints must be unique declared capabilities');
    capabilityHints.add(hint);
  }

  // A denied protector redacts its own range. If the range is the whole
  // document, restrict the document (fail closed) and return NO text.
  const deniedIntervals: Array<{ start: number; end: number; placeholder: any }> = [];
  let restricted = false;
  for (const id of active) {
    if (outcomes.get(id) !== 'deny') continue;
    const ownRanges = rangesOf(rangeByAnnotation.get(id));
    if (coversWholeDocument(ownRanges, textLength)) {
      restricted = true;
      break;
    }
    for (const range of ownRanges) {
      deniedIntervals.push({ start: range.start, end: range.end, placeholder: meta.protectingFamilies[annotations.get(id)!.family].placeholder });
    }
  }
  if (restricted) {
    // Restricted recipients are review-only and receive no authoring hints.
    const result = { kind: 'workbench.annotatedText.recipient', version: 1, restricted: true, text: '', ranges: freezeArray([]), annotations: freezeArray([]), measurements: freezeArray([]), capabilityHints: freezeArray([]), orphans: freezeArray([]) };
    recipientRedactionIntervals.set(result, []);
    return Object.freeze(result);
  }
  const merged = sortAndMergeIntervals(deniedIntervals);
  const wireIntervals = canonicalToWireIntervals(merged);

  // Build the recipient-visible text (hidden intervals replaced by their
  // placeholder) and map canonical offsets to visible offsets.
  let text = '';
  let offset = 0;
  const authoring: Array<{ visibleStart: number; start: number; end: number }> = [];
  const redactions = wireIntervals.map((interval, index) => {
    text += canonicalText.slice(offset, interval.start);
    offset = interval.end;
    authoring.push(Object.freeze({
      visibleStart: interval.visibleStart,
      start: interval.start,
      end: interval.end,
    }));
    return { start: interval.visibleStart, end: interval.visibleStart, placeholder: merged[index].placeholder };
  });
  text += canonicalText.slice(offset);

  const visibleOffsetFor = (canonicalOffset: number) => {
    let hidden = 0;
    for (const interval of wireIntervals) {
      if (canonicalOffset < interval.start) break;
      // An offset at or inside a hidden interval maps to the interval's visible
      // marker position (zero-width); never to an unrelated earlier offset.
      if (canonicalOffset <= interval.end) return interval.visibleStart;
      hidden += interval.end - interval.start;
    }
    return canonicalOffset - hidden;
  };

  // The protected things of DENIED protectors stay hidden even where
  // show-through would otherwise retain a fully-redacted annotation.
  const deniedProtectedTargets = new Set<string>();
  for (const id of active) {
    if (outcomes.get(id) !== 'deny') continue;
    for (const targetId of annotations.get(id)!.protectedTargetIds ?? []) deniedProtectedTargets.add(targetId);
  }

  const recipientRanges: Array<{ annotationId: string; start: any; end: any } | [string, number, number, number, number]> = [];
  const retainedAnnotationIds = new Set<string>();
  const visiblyRetainedAnnotationIds = new Set<string>();
  const offsetsUnchanged = authoring.length === 0;
  const fullyAnchored = authoring.length === 0 && rangeFormat === 'anchored' && anchoredRangeCount === rangeCount;
  const points: object[] = [];
  const frontiers: object[] = [];
  const pointByIdentity = new WeakMap<object, number>();
  const frontierByIdentity = new WeakMap<object, number>();
  const pointByShape = new Map<string, number>();
  const frontierByShape = new Map<string, number>();
  const appendRecipientRange = (annotationId: string, range: AnnotatedTextRecipientRange) => {
    const start = visibleOffsetFor(range.start);
    const end = visibleOffsetFor(range.end);
    if (end > start) {
      retainedAnnotationIds.add(annotationId);
      visiblyRetainedAnnotationIds.add(annotationId);
      if (fullyAnchored) {
        const anchoredStart = range.anchoredStart as { point: object; basisFrontier: object };
        const anchoredEnd = range.anchoredEnd as { point: object; basisFrontier: object };
        exact(anchoredStart, ['point', 'basisFrontier'], 'anchored range start');
        exact(anchoredEnd, ['point', 'basisFrontier'], 'anchored range end');
        recipientRanges.push([
          annotationId,
          internValue(anchoredStart.point, points, pointByIdentity, pointByShape, pointShape),
          internValue(anchoredStart.basisFrontier, frontiers, frontierByIdentity, frontierByShape, JSON.stringify),
          internValue(anchoredEnd.point, points, pointByIdentity, pointByShape, pointShape),
          internValue(anchoredEnd.basisFrontier, frontiers, frontierByIdentity, frontierByShape, JSON.stringify),
        ]);
      } else {
        recipientRanges.push(offsetsUnchanged ? { annotationId, start: range.start, end: range.end } : { annotationId, start, end });
      }
      return;
    }
    // Show-through: an annotation fully inside the redacted union still shows
    // at the zero-width marker, unless it is a denied protector's target.
    // The family's showThrough declaration controls field disclosure: the
    // fail-safe default 'hideFields' strips fields (they can quote hidden
    // text); 'marker' retains them (legacy); 'hide' drops range and record.
    const showThrough = (meta.annotationFields[annotations.get(annotationId)!.family]?.descriptor as { showThrough?: string } | undefined)?.showThrough ?? 'hideFields';
    if (showThrough !== 'hide' && start === end && redactions.some((redaction) => redaction.start === start) && !deniedProtectedTargets.has(annotationId)) {
      retainedAnnotationIds.add(annotationId);
      recipientRanges.push({ annotationId, start, end });
    }
  };
  for (const range of source.ranges) {
    const annotationId = range.annotationId;
    const family = annotations.get(annotationId)!.family;
    if (Object.hasOwn(meta.protectingFamilies, family)) continue;
    appendRecipientRange(annotationId, range);
  }
  const recipientAnnotations: AnnotatedTextRecipientAnnotation[] = [];
  for (const annotation of annotations.values()) {
    if (!retainedAnnotationIds.has(annotation.id)) continue;
    const showThrough = (meta.annotationFields[annotation.family]?.descriptor as { showThrough?: string } | undefined)?.showThrough ?? 'hideFields';
    if (!visiblyRetainedAnnotationIds.has(annotation.id) && showThrough === 'hideFields') {
      recipientAnnotations.push(freeze({ ...annotation, fields: {} }));
    } else {
      recipientAnnotations.push(freeze(annotation));
    }
  }

  // Fail closed under any redaction, like orphans: a measurement payload is
  // arbitrary extension JSON validated against the whole canonical document,
  // so it can embed hidden text or lengths. Without an explicit recipient
  // hook the measurement is withheld; a hook must return recipient-safe
  // aggregate data (or undefined to withhold). Fully-visible recipients are
  // unchanged and never invoke the hook.
  const recipientMeasurements: AnnotatedTextRecipientMeasurement[] = [];
  for (const measurement of measurements) {
    if (!redactions.length) { recipientMeasurements.push(measurement); continue; }
    const extension = resolveDeclarationMeasurementExtension(meta.measurementConfigs[measurement.family]);
    const hook = extension?.projectForRecipient;
    if (typeof hook !== 'function') continue;
    let projected: unknown;
    try {
      projected = hook(Object.freeze({
        version: 1 as const,
        formatVersion: measurement.formatVersion,
        payload: measurement.payload,
        text,
        redactions: Object.freeze(redactions.map((redaction) => Object.freeze({ visibleStart: redaction.start, placeholder: redaction.placeholder }))),
      }));
    } catch { fail(`measurement '${measurement.id}' recipient projection failed`); }
    if (projected === undefined) continue;
    try { JSON.stringify(projected); } catch { fail(`measurement '${measurement.id}' recipient projection is not JSON data`); }
    recipientMeasurements.push({ ...measurement, payload: projected });
  }

  const result = {
    kind: 'workbench.annotatedText.recipient', version: fullyAnchored ? 3 : 1,
    text,
    ...(fullyAnchored ? {
      points: freezeArray(points.map((point) => freeze(point))),
      frontiers: freezeArray(frontiers.map((frontier) => freeze(frontier))),
    } : {}),
    ranges: freezeArray(recipientRanges.map((range) => freeze(range))),
    annotations: freezeArray(recipientAnnotations),
    measurements: freezeArray(recipientMeasurements.map((measurement) => freeze(measurement))),
    capabilityHints: freezeArray([...capabilityHints].filter((hint) => (!redactions.length) || hint !== 'body.read')),
    orphans: freezeArray(disclosableOrphans
      .filter((orphan) => !Object.hasOwn(meta.protectingFamilies, orphan.family))
      // An orphan's savedQuote is HISTORICAL text (the range it lived in is
      // gone) and cannot be provenance-checked against the current text. Any
      // redaction for this recipient could have come to cover where that quote
      // originated, so fail closed: no redacted document discloses orphans.
      .filter(() => redactions.length === 0)
      .map(({ id, family, fields, savedQuote, owner }) => freeze({ id, family, fields: { ...fields }, savedQuote, ...(owner ? { owner } : {}) }))),
    ...(redactions.length ? { redactions: freezeArray(redactions.map((redaction) => freeze(redaction))) } : {}),
  };
  recipientRedactionIntervals.set(result, authoring);
  Object.freeze(authoring);
  return Object.freeze(result);
}

/**
 * @deprecated Retained canonical-array adapter (caret projection and existing
 * package tests still consume it). New code uses `projectAnnotatedTextRecipient`
 * with a minted `createAnnotatedTextRecipientSource` capability. Removal is a
 * breaking change requiring a changelog entry — see docs/annotated-text.md.
 */
export function projectAnnotatedTextForRecipient(canonical: CanonicalAnnotatedText, descriptor: any, decisions: AnnotatedTextRecipientDecisions): any {
  const canonicalKeys = ['kind', 'version', 'text', 'annotations', 'ranges', 'measurements', 'capabilityHints'];
  if (Object.hasOwn(canonical ?? {}, 'orphans')) canonicalKeys.push('orphans');
  exact(canonical, canonicalKeys, 'canonical');
  if (canonical.kind !== 'workbench.annotatedText.canonical' || canonical.version !== 1 || typeof canonical.text !== 'string' ||
      !Array.isArray(canonical.annotations) || !Array.isArray(canonical.ranges) || !Array.isArray(canonical.measurements) ||
      !Array.isArray(canonical.capabilityHints) || (canonical.orphans !== undefined && !Array.isArray(canonical.orphans))) fail('invalid version or collection');
  return projectAnnotatedTextRecipient({
    source: createAnnotatedTextRecipientSource({
      version: 1,
      text: canonical.text,
      rangeFormat: 'offset',
      annotations: canonical.annotations,
      ranges: canonical.ranges,
      measurements: canonical.measurements,
      orphans: canonical.orphans ?? [],
    }),
    descriptor,
    decisions,
  });
}
