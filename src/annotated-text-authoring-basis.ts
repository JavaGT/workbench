// Authoring position basis, wire-to-canonical redaction mapping, and stale
// plain-insert rebasing for annotated-text admission. Extracted from
// src/annotated-text-admit.ts to keep admission focused on edit kinds.

import { ValidationError, type FieldDescriptor } from './field-strategy.ts';
import {
  createTextFamily,
  insertAnchorForOffset,
  projectEndpointToOffset,
  textFamilyBasis,
  textFamilyVisibleLength,
  type ContinuousTextFamily,
} from './annotated-text-continuous.ts';
import { frontierDominates, hasTextElement } from './annotated-text.ts';
import {
  mapVisibleOffsetToCanonical,
  type AuthoringRedaction,
} from './annotated-text-recipient-projection.ts';
import { evaluateAnnotatedTextVisibility } from './annotated-text-snapshot.ts';
import type { Principal } from './principal.ts';

export interface AuthoringPosition {
  visible_at_issue: number;
  family_checkpoint: string;
  redactions?: string | null;
}

interface AuthoringRedactionContext {
  name: string;
  fieldName: string;
  descriptor: FieldDescriptor;
  record: { name: string; fields: Record<string, any> };
  db: any;
  principal: Principal | null | undefined;
}

export function assertOffsetInDocument(family: ContinuousTextFamily, offset: number, label: string): void {
  const length = textFamilyVisibleLength(family);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > length) {
    throw new ValidationError(`annotated-text ${label} offset ${offset} is outside the document`, { code: 'position-invalid' });
  }
}

// The recipient's wire→canonical offset basis, bound to its authoring
// position frame (the frame's `redactions` column carries the exact authoring
// entries `authoringRedactionsForRecipient` produced at issue time). An empty
// frame (fully-visible recipient) maps as identity.
export function parsedRedactions(position: AuthoringPosition | null): AuthoringRedaction[] {
  const raw = position?.redactions;
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

export function assertRedactionsBasesMatch(primary: AuthoringRedaction[], other: AuthoringRedaction[], label: string): void {
  if (primary.length === 0 && other.length === 0) return;
  if (JSON.stringify(primary) !== JSON.stringify(other)) {
    throw new ValidationError(`annotated-text ${label} authoring redaction bases differ; re-bootstrap the snapshot`, { code: 'position-stale' });
  }
}

// The acting principal's CURRENT wire→canonical basis at admit time. Uses the
// lightweight protector-only visibility evaluator so fully-visible documents
// skip loading/projecting unrelated annotations.
export async function currentAuthoringRedactions(ctx: AuthoringRedactionContext, row: any, family: ContinuousTextFamily): Promise<AuthoringRedaction[]> {
  const { db, record, fieldName, descriptor, principal } = ctx;
  let visibility;
  try {
    visibility = await evaluateAnnotatedTextVisibility({
      db, entity: record, row, principal, fieldName, descriptor, family,
    });
  } catch {
    throw new ValidationError(`${ctx.name}.${ctx.fieldName}.operation cannot revalidate the authoring basis; re-bootstrap the snapshot`, { code: 'position-stale' });
  }
  if (visibility.restricted) {
    throw new ValidationError(`${ctx.name}.${ctx.fieldName}.operation authoring redaction bases differ; re-bootstrap the snapshot`, { code: 'position-stale' });
  }
  return visibility.redactions;
}

/**
 * Map a redacted recipient's wire offsets to canonical. A redacted recipient
 * never holds raw canonical offsets (its projection removed the denied text),
 * so every submitted offset is a wire offset against its own frame. A range
 * pins its endpoints to the boundaries facing the range interior; a collapsed
 * point at a placeholder is the affinity-bound gap.
 */
export function mapWireRangeToCanonical(fromOffset: number, fromAffinity: 'left' | 'right', toOffset: number, toAffinity: 'left' | 'right', redactions: AuthoringRedaction[], isRange: boolean): { from: number; to: number } {
  const from = mapVisibleOffsetToCanonical(fromOffset, fromAffinity, redactions, isRange ? 'right' : null);
  const to = isRange
    ? mapVisibleOffsetToCanonical(toOffset, toAffinity, redactions, 'left')
    : from;
  return { from, to };
}

// Fail closed on any mapped edit that would reach hidden text: an endpoint
// strictly inside a denied interval, or a range that contains one (a selection
// spanning the placeholder). Honest wire offsets never trigger these — the
// gate is the corruption wall against forged or future-rotten offsets. The
// containment check is order-insensitive: a forged range whose endpoints pin
// to reversed boundaries (an equal-offset range at a marker with left/right
// affinities spans the hidden interval) maps backwards and is caught here too.
export function assertEditLandsInVisibleText(from: number, to: number, redactions: AuthoringRedaction[], label: string): void {
  const strictlyInside = (value: number) => redactions.some((redaction) => redaction.start < value && value < redaction.end);
  if (strictlyInside(from) || strictlyInside(to)) {
    throw new ValidationError(`annotated-text ${label} position maps inside a redacted interval`, { code: 'position-redacted' });
  }
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  if (redactions.some((redaction) => lo <= redaction.start && redaction.end <= hi)) {
    throw new ValidationError(`annotated-text ${label} selection spans a redacted interval`, { code: 'position-redacted' });
  }
}

function positionBasis(serialized: string): unknown {
  const parsed = JSON.parse(serialized);
  if (parsed?.version === 1 && typeof parsed.id === 'string' && Array.isArray(parsed.frontier)) return parsed;
  if (typeof parsed?.id === 'string' && Array.isArray(parsed?.checkpoint?.frontier)) {
    return { version: 1, id: parsed.id, frontier: parsed.checkpoint.frontier };
  }
  throw new ValidationError('annotated-text authoring basis is invalid', { code: 'position-stale' });
}

export function samePositionBasis(serialized: string, family: ContinuousTextFamily): boolean {
  return JSON.stringify(positionBasis(serialized)) === JSON.stringify(textFamilyBasis(family));
}

/**
 * Rebase a STALE plain-insert offset into the current family. The raw offset is
 * only meaningful against the family the position frame was issued for, so it
 * is never reused directly. Reconstruct that family from the lease-scoped
 * checkpoint basis by replaying only the operations the basis covers, resolve
 * the original offset to a structural anchor there, then project that anchor
 * into the current family. Fail closed on a missing or ambiguous anchor instead
 * of silently landing the text somewhere else.
 */
export function rebaseStaleInsertOffset(position: AuthoringPosition, rawOffset: number | undefined, family: ContinuousTextFamily): number {
  const stale = (message: string): never => {
    throw new ValidationError(`annotated-text authoring position is stale: ${message}; re-bootstrap the snapshot`, { code: 'position-stale' });
  };
  if (!Number.isSafeInteger(rawOffset) || rawOffset === undefined || rawOffset < 0) {
    throw new ValidationError('annotated-text insert offset is invalid', { code: 'position-invalid' });
  }

  const basis = positionBasis(position.family_checkpoint) as { version?: number; id: string; frontier: Array<[string, number]> };
  if (basis.id !== family.id) stale('checkpoint basis names another document');
  const issueFrontier = basis.frontier;
  let dominates = false;
  try {
    dominates = frontierDominates(family.checkpoint.frontier, issueFrontier);
  } catch {
    // malformed basis — fail closed below
  }
  if (!dominates) stale('checkpoint basis is not a prefix of the current family');

  // Replay only the operations covered by the issue-time frontier. Every
  // dependency of a covered operation is covered too, so the replay is exact.
  const currentCheckpoint = family.checkpoint;
  const countersAtIssue = new Map(issueFrontier);
  const covered = ([actor, counter]: [string, number]): boolean => (countersAtIssue.get(actor) ?? 0) >= counter;
  const operations: Record<string, any> = {};
  for (const [key, entry] of Object.entries(currentCheckpoint.operations ?? {})) {
    if (covered((entry as any).op[2])) operations[key] = entry;
  }
  for (const [, entry] of Object.entries(currentCheckpoint.pending ?? {})) {
    if (covered((entry as any).op[2])) stale('checkpoint basis has unresolved operations');
  }
  const issueCheckpoint = {
    version: 2,
    frontier: issueFrontier,
    operations,
    pending: {},
    maxPending: currentCheckpoint.maxPending,
    rebootstrapRequired: false,
  };
  let issueFamily!: ContinuousTextFamily;
  try {
    issueFamily = createTextFamily(family.id, issueCheckpoint);
  } catch {
    stale('checkpoint basis cannot be reconstructed');
  }
  assertOffsetInDocument(issueFamily, rawOffset, 'position at issue');

  // Resolve the original offset to a structural anchor AT ISSUE TIME.
  let anchor: any;
  try {
    anchor = rawOffset === 0 ? ['root'] : insertAnchorForOffset(issueFamily, rawOffset);
  } catch {
    throw new ValidationError('annotated-text insert offset cannot be resolved at issue', { code: 'position-invalid' });
  }
  const anchorKey = anchorKeyOf(anchor);

  // The anchor must still resolve in the CURRENT family.
  if (anchorKey !== 'root' && !hasTextElement(family.checkpoint, anchorKey)) {
    stale('structural anchor is gone');
  }
  let currentOffset!: number;
  try {
    currentOffset = anchorKey === 'root'
      ? 0
      : projectEndpointToOffset(family, {
        point: ['point', anchor, 'right'],
        basisFrontier: issueFrontier,
      });
  } catch {
    stale('structural anchor does not resolve in the current family');
  }
  // No ambiguity: re-resolving the rebased offset in the current family must
  // land on the very same anchor; a different anchor means the position is not
  // faithfully rebaseable, so fail closed.
  let resolvedKey!: string;
  try {
    const resolved = currentOffset === 0 ? ['root'] : insertAnchorForOffset(family, currentOffset);
    resolvedKey = anchorKeyOf(resolved);
  } catch {
    stale('rebased offset is ambiguous');
  }
  if (resolvedKey !== anchorKey) stale('rebased offset is ambiguous');
  assertOffsetInDocument(family, currentOffset, 'position');
  return currentOffset;
}

function anchorKeyOf(anchor: any): string {
  if (anchor[0] === 'root') return 'root';
  const op = anchor[1][0];
  return `${op[0]}:${op[1]}:${anchor[1][1]}`;
}
