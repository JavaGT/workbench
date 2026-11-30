// Target-provenance location helpers shared by the compound-history and native
// delete/replace compensation planners. They resolve a target's own inserted
// scalars in CURRENT document coordinates without touching the v16 envelope
// authority (which stays solely in annotated-text-region-compensation.ts).

import { scalarCount } from '../annotated-text.ts';
import { materializeText, type ContinuousTextFamily } from '../annotated-text-continuous.ts';
import { rgaTraversal } from '../annotated-text-family.ts';
import type { CanonicalOperatedEvent, CanonicalRegionEdit } from '../annotated-text-operated-event.ts';

interface TargetInsert {
  opId: readonly [string, number];
  text: string;
  anchor: unknown;
}

/** Extract the target's inserted text + opId from its operated text operations. */
export function targetInsertFromEvent(event: CanonicalRegionEdit): TargetInsert | null {
  const ops = event.text;
  if (ops.kind === 'insert' || ops.kind === 'replace') {
    const operation = ops.kind === 'insert' ? ops.operation : ops.operations[1];
    const op = operation as [string, number, [string, number], number, unknown, unknown];
    if (!Array.isArray(op) || op.length < 6 || op[0] !== 'workbench.text') return null;
    const payload = op[5];
    const insertPayload = Array.isArray(payload) && payload[0] === 'insert' ? payload : null;
    if (!insertPayload || typeof insertPayload[2] !== 'string') return null;
    return Object.freeze({ opId: op[2], text: insertPayload[2], anchor: insertPayload[1] });
  }
  return null;
}

/**
 * A v16 `text.kind: 'none'` target changed no text (its replacement equalled the
 * covered text). It has no insert scalars to locate, so neither planner may
 * mistake it for a delete-only gap. Both reverse it over its recorded region.
 */
export function targetTextNoopWindow(target: CanonicalOperatedEvent): { from: number; to: number } | null {
  return target.kind === 'region.edit' && target.text.kind === 'none'
    ? { from: target.from, to: target.to }
    : null;
}

/**
 * Locate the live scalars of the target's inserted run in the CURRENT family,
 * in RGA order. Returns the UTF-16 [from, to) window they occupy, or null when
 * any of the target's elements were deleted/absent (collaborator interference)
 * — which makes the inverse unsafe and the whole move a noop.
 *
 * The walk stays aligned with the family's TEXT materialization: tombstones
 * (deleted elements) contribute NOTHING to offsets, exactly like
 * `materializeText`, so a live target preceded by a deleted collaborator scalar
 * resolves to the same window the text slice verification uses (MAJOR 3).
 */
export function liveInsertWindow(family: ContinuousTextFamily, opId: readonly [string, number], text: string): { from: number; to: number } | null {
  const count = scalarCount(text);
  const keys = new Set(Array.from({ length: count }, (_, ordinal) => `${opId[0]}:${opId[1]}:${ordinal}`));
  let offset = 0;
  let first: number | null = null;
  let last = 0;
  let found = 0;
  for (const [, element] of rgaTraversal(family.checkpoint)) {
    if (element.deletedBy.length > 0) continue;
    const width = element.scalar.length;
    if (keys.has(`${element.op[0]}:${element.op[1]}:${element.ordinal}`)) {
      if (first === null) first = offset;
      last = offset + width;
      found += 1;
    } else if (first !== null && found === count) {
      break;
    }
    offset += width;
  }
  if (first === null || found !== count) return null;
  if (materializeText(family).slice(first, last) !== text) return null;
  return { from: first, to: last };
}
