// Annotation-update transition image capture and compare-and-compensate gate
// (#174). Extracted from src/annotated-text-crud.ts so CRUD stays focused on
// handler generation and history keeps one canonical image comparison.

import { canonicalEndpointJSON } from './annotated-text-delete-history-shared.ts';
import { annotationRangeRows, loadAnnotationImages } from './annotated-text-storage.ts';

/** One image side of an update transition: complete annotation state plus the document-wide range postimage. */
export interface AnnotationUpdateImage {
  fields: Record<string, unknown>;
  protectedTargetIds: string[];
  ranges: Array<{ annotationId: string; ordinal: number; start: unknown; end: unknown }>;
}

/**
 * Snapshot the live storage as an update-transition image: deserialized typed
 * cells, sorted protected edges, and the full membership relation in the same
 * canonical order the reducer writes (annotationId, ordinal).
 */
export function captureAnnotationUpdateImage(db: any, { prefix, documentId, annotationsDeclarations, annotationId }: { prefix: string; documentId: string; annotationsDeclarations: Array<{ annotationName: string; fields: Record<string, unknown> }>; annotationId: string }): AnnotationUpdateImage | null {
  const annotations = loadAnnotationImages(db, { prefix, documentId, declarations: annotationsDeclarations, deserializeFields: true });
  const target = annotations.find((candidate) => candidate.id === annotationId);
  if (!target) return null;
  const ranges = annotationRangeRows(db, prefix, documentId).map((row) => ({
    annotationId: row.annotation_id,
    ordinal: row.ordinal,
    start: JSON.parse(row.start_point),
    end: JSON.parse(row.end_point),
  }));
  return { fields: { ...target.fields }, protectedTargetIds: [...target.protectedTargetIds], ranges };
}

/** Canonical comparison form of an update image (sorted keys, canonical endpoints). */
function normalizeAnnotationUpdateImage(image: AnnotationUpdateImage) {
  return {
    fields: Object.fromEntries(Object.keys(image.fields).sort().map((name) => [name, image.fields[name] ?? null])),
    protectedTargetIds: [...image.protectedTargetIds].sort(),
    ranges: [...image.ranges]
      .map((entry) => ({
        annotationId: entry.annotationId,
        ordinal: entry.ordinal,
        start: JSON.parse(canonicalEndpointJSON(entry.start)),
        end: JSON.parse(canonicalEndpointJSON(entry.end)),
      }))
      .sort((left, right) => (left.annotationId < right.annotationId ? -1 : left.annotationId > right.annotationId ? 1 : left.ordinal - right.ordinal)),
  };
}

function annotationUpdateImagesEqual(left: AnnotationUpdateImage, right: AnnotationUpdateImage): boolean {
  return JSON.stringify(normalizeAnnotationUpdateImage(left)) === JSON.stringify(normalizeAnnotationUpdateImage(right));
}

/**
 * Compare-and-compensate gate for an update move: the LIVE document state
 * (typed cells + protected edges + the full membership relation) must equal
 * the expected transition side exactly, or the move is a durable no-op.
 */
export function liveStateMatchesAnnotationUpdateImage(db: any, options: { prefix: string; documentId: string; annotationsDeclarations: Array<{ annotationName: string; fields: Record<string, unknown> }>; annotationId: string; expected: AnnotationUpdateImage }): boolean {
  const live = captureAnnotationUpdateImage(db, {
    prefix: options.prefix, documentId: options.documentId,
    annotationsDeclarations: options.annotationsDeclarations, annotationId: options.annotationId,
  });
  if (!live) return false;
  return annotationUpdateImagesEqual(live, options.expected);
}
