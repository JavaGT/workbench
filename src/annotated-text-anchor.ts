// Geometry anchors: where an annotation sits when it is not a span of the text.
//
// A `text-range` anchor is a membership of the text stream (see
// annotated-text-storage.ts). The three geometry kinds below are a place on
// a media timeline or on a PDF page. They do not move when the text is edited,
// so they never enter the text membership tables. Each one is stored as one
// row per annotation in `<prefix>_anchor` (see annotated-text-anchor-store.ts).
//
// This module is the only grammar for geometry anchors: declaration, region
// transitions, replay, storage reads and tests all call it.

import { ValidationError } from './field-strategy.ts';
import { isObjectRecord } from './object-record.ts';

export const ANNOTATED_TEXT_ANCHOR_KINDS = ['text-range', 'time-range', 'time-moment', 'page-region'] as const;
export type AnnotatedTextAnchorKind = (typeof ANNOTATED_TEXT_ANCHOR_KINDS)[number];
export type AnnotatedTextGeometryKind = Exclude<AnnotatedTextAnchorKind, 'text-range'>;

/** A place on a media timeline or a PDF page, in whole milliseconds or normalized page units. */
export type AnnotatedTextGeometryAnchor =
  /** Milliseconds from the start of the source media: `startMs` < `endMs`, both >= 0. */
  | Readonly<{ kind: 'time-range'; startMs: number; endMs: number }>
  /** One instant in source milliseconds (a "moment" code): `atMs` >= 0. */
  | Readonly<{ kind: 'time-moment'; atMs: number }>
  /** One rectangle on one 1-based page. Coordinates are fractions of the page, origin top-left, all in [0, 1]. */
  | Readonly<{ kind: 'page-region'; pageNo: number; x: number; y: number; width: number; height: number }>;

// Sorted keys: this order is the canonical JSON order used in digests.
const GEOMETRY_KEYS: Readonly<Record<AnnotatedTextGeometryKind, readonly string[]>> = Object.freeze({
  'time-range': Object.freeze(['endMs', 'kind', 'startMs']),
  'time-moment': Object.freeze(['atMs', 'kind']),
  'page-region': Object.freeze(['height', 'kind', 'pageNo', 'width', 'x', 'y']),
});

// Rectangles may touch the page edge; floating-point noise up to this much past 1 is allowed (matches Scope's PDF rect check).
const PAGE_EDGE_TOLERANCE = 1e-9;

export function isGeometryAnchorKind(kind: unknown): kind is AnnotatedTextGeometryKind {
  return kind === 'time-range' || kind === 'time-moment' || kind === 'page-region';
}

/**
 * Normalize a declared `appliesTo` (one kind or a list) to a sorted list of
 * anchor kinds. Returns null for an empty list, an unknown kind, or a repeat;
 * the caller words the error for its own declaration site.
 */
export function normalizeAppliesTo(appliesTo: unknown): readonly AnnotatedTextAnchorKind[] | null {
  const list: unknown = typeof appliesTo === 'string' ? [appliesTo] : appliesTo;
  if (!Array.isArray(list) || list.length === 0) return null;
  if (!list.every((kind) => ANNOTATED_TEXT_ANCHOR_KINDS.includes(kind as AnnotatedTextAnchorKind))) return null;
  const unique = [...new Set(list as AnnotatedTextAnchorKind[])].sort();
  return unique.length === list.length ? Object.freeze(unique) : null;
}

function fail(message: string): never {
  throw new ValidationError(`annotated-text anchor ${message}`);
}

function safeInteger(value: unknown, label: string, min: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    fail(`${label} must be an integer of at least ${min}`);
  }
  return value;
}

function unitFraction(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    fail(`${label} must be a finite number from 0 to 1`);
  }
  return value;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): void {
  const own = Object.keys(value).sort();
  if (own.length !== keys.length || own.some((key, index) => key !== keys[index])) {
    fail(`must have exactly the keys ${keys.join(', ')}`);
  }
}

/**
 * Parse and validate one geometry anchor. Fails closed on unknown keys, a
 * wrong kind, negative or inverted times, a page below 1, and any rectangle
 * that has no area or lies outside the page.
 */
export function parseGeometryAnchor(value: unknown): AnnotatedTextGeometryAnchor {
  if (!isObjectRecord(value)) fail('must be an object');
  const kind = value.kind;
  if (!isGeometryAnchorKind(kind)) fail(`kind must be one of time-range, time-moment, page-region`);
  exactKeys(value, GEOMETRY_KEYS[kind]);
  if (kind === 'time-range') {
    const startMs = safeInteger(value.startMs, 'startMs', 0);
    const endMs = safeInteger(value.endMs, 'endMs', 0);
    if (endMs <= startMs) fail('time-range needs endMs greater than startMs');
    return Object.freeze({ kind, startMs, endMs });
  }
  if (kind === 'time-moment') {
    return Object.freeze({ kind, atMs: safeInteger(value.atMs, 'atMs', 0) });
  }
  const pageNo = safeInteger(value.pageNo, 'pageNo', 1);
  const x = unitFraction(value.x, 'x');
  const y = unitFraction(value.y, 'y');
  const width = unitFraction(value.width, 'width');
  const height = unitFraction(value.height, 'height');
  if (width <= 0 || height <= 0) fail('page-region needs a width and height above 0');
  if (x + width > 1 + PAGE_EDGE_TOLERANCE || y + height > 1 + PAGE_EDGE_TOLERANCE) {
    fail('page-region must lie inside the page');
  }
  return Object.freeze({ kind, pageNo, x, y, width, height });
}

/** Canonical JSON of a parsed geometry anchor: fixed key order, no spaces. */
export function geometryAnchorJSON(anchor: AnnotatedTextGeometryAnchor): string {
  const record = anchor as unknown as Record<string, unknown>;
  return JSON.stringify(GEOMETRY_KEYS[anchor.kind].map((key) => [key, record[key]]));
}

/** Checks that a family allows the anchor kind an edit names. */
export function assertAnchorKindAllowed(allowed: readonly AnnotatedTextAnchorKind[], kind: AnnotatedTextAnchorKind): void {
  if (!allowed.includes(kind)) {
    throw new ValidationError(`annotated-text anchor kind '${kind}' is not declared for this annotation family`);
  }
}

/** The storage columns for one geometry anchor. Unused columns are null. */
export interface GeometryAnchorColumns {
  readonly kind: AnnotatedTextGeometryKind;
  readonly start_ms: number | null;
  readonly end_ms: number | null;
  readonly page_no: number | null;
  readonly x: number | null;
  readonly y: number | null;
  readonly width: number | null;
  readonly height: number | null;
}

/** Splits a parsed anchor into storage columns. A moment stores `atMs` as both start and end. */
export function geometryAnchorColumns(anchor: AnnotatedTextGeometryAnchor): GeometryAnchorColumns {
  if (anchor.kind === 'time-range') {
    return { kind: anchor.kind, start_ms: anchor.startMs, end_ms: anchor.endMs, page_no: null, x: null, y: null, width: null, height: null };
  }
  if (anchor.kind === 'time-moment') {
    return { kind: anchor.kind, start_ms: anchor.atMs, end_ms: anchor.atMs, page_no: null, x: null, y: null, width: null, height: null };
  }
  return { kind: anchor.kind, start_ms: null, end_ms: null, page_no: anchor.pageNo, x: anchor.x, y: anchor.y, width: anchor.width, height: anchor.height };
}

/** Rebuilds and re-validates an anchor from its storage columns. Corrupt rows fail closed. */
export function geometryAnchorFromColumns(row: Readonly<Record<string, unknown>>): AnnotatedTextGeometryAnchor {
  const kind = row.kind;
  if (kind === 'time-range') return parseGeometryAnchor({ kind, startMs: row.start_ms, endMs: row.end_ms });
  if (kind === 'time-moment') return parseGeometryAnchor({ kind, atMs: row.start_ms });
  return parseGeometryAnchor({ kind, pageNo: row.page_no, x: row.x, y: row.y, width: row.width, height: row.height });
}

/** True when a declared family may hold a geometry anchor, so its document may have no text. */
export function declaresGeometryKind(annotations: readonly object[]): boolean {
  return annotations.some((entry) => {
    const appliesTo = (entry as { readonly appliesTo?: unknown }).appliesTo;
    return Array.isArray(appliesTo) && appliesTo.some(isGeometryAnchorKind);
  });
}
