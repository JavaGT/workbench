// Storage for geometry anchors (see annotated-text-anchor.ts for the grammar).
//
// One row per annotation that has a geometry anchor, in `<prefix>_anchor`. A
// text-range annotation has no row here; its place is its text membership.
// The table exists only when a family declares a geometry kind, so documents
// with text-only families keep exactly the schema they had before.

import type { DbHandle } from './driver.ts';
import {
  geometryAnchorColumns,
  geometryAnchorFromColumns,
  isGeometryAnchorKind,
  type AnnotatedTextAnchorKind,
  type AnnotatedTextGeometryAnchor,
} from './annotated-text-anchor.ts';

export function geometryAnchorTable(prefix: string): string {
  return `${prefix}_anchor`;
}

/** DDL for `<prefix>_anchor`. Returns no statements when no family declares a geometry kind. */
export function geometryAnchorStatements({ prefix, annotationTable, families }: {
  prefix: string;
  annotationTable: string;
  families: ReadonlyArray<{ readonly appliesTo: readonly AnnotatedTextAnchorKind[] }>;
}): string[] {
  const enabled = families.some((family) => family.appliesTo.some(isGeometryAnchorKind));
  if (!enabled) return [];
  const table = geometryAnchorTable(prefix);
  return [
    `CREATE TABLE IF NOT EXISTS ${table} (\n`
      + '  annotation_id TEXT PRIMARY KEY,\n'
      + '  document_id TEXT NOT NULL,\n'
      + "  kind TEXT NOT NULL CHECK (kind IN ('time-range', 'time-moment', 'page-region')),\n"
      + '  start_ms INTEGER,\n'
      + '  end_ms INTEGER,\n'
      + '  page_no INTEGER,\n'
      + '  x REAL,\n'
      + '  y REAL,\n'
      + '  width REAL,\n'
      + '  height REAL,\n'
      + "  CHECK ((kind = 'time-range' AND start_ms >= 0 AND end_ms > start_ms\n"
      + '      AND page_no IS NULL AND x IS NULL AND y IS NULL AND width IS NULL AND height IS NULL)\n'
      + "   OR (kind = 'time-moment' AND start_ms >= 0 AND end_ms = start_ms\n"
      + '      AND page_no IS NULL AND x IS NULL AND y IS NULL AND width IS NULL AND height IS NULL)\n'
      + "   OR (kind = 'page-region' AND start_ms IS NULL AND end_ms IS NULL AND page_no >= 1\n"
      + '      AND x >= 0 AND y >= 0 AND width > 0 AND height > 0\n'
      + '      AND x <= 1 AND y <= 1 AND width <= 1 AND height <= 1\n'
      + '      AND x + width <= 1.000000001 AND y + height <= 1.000000001)),\n'
      + `  FOREIGN KEY (annotation_id, document_id) REFERENCES ${annotationTable}(id, document_id) ON DELETE CASCADE\n`
      + ');',
    `CREATE INDEX IF NOT EXISTS idx_${table}_document ON ${table} (document_id);`,
  ];
}

/** Geometry anchors of one document, keyed by annotation id. Empty when the table does not exist. */
export function loadGeometryAnchors(db: DbHandle, prefix: string, documentId: string): Map<string, AnnotatedTextGeometryAnchor> {
  const table = geometryAnchorTable(prefix);
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  if (!exists) return new Map();
  const rows = db.prepare(`SELECT annotation_id, kind, start_ms, end_ms, page_no, x, y, width, height FROM ${table} WHERE document_id = ? ORDER BY annotation_id`)
    .all(documentId) as unknown as Array<Record<string, unknown> & { annotation_id: string }>;
  return new Map(rows.map((row) => [row.annotation_id, geometryAnchorFromColumns(row)]));
}

/** Stores or replaces the geometry anchor of one annotation. The caller has already validated the anchor. */
export function writeGeometryAnchor(db: DbHandle, prefix: string, documentId: string, annotationId: string, anchor: AnnotatedTextGeometryAnchor): void {
  const columns = geometryAnchorColumns(anchor);
  db.prepare(`INSERT OR REPLACE INTO ${geometryAnchorTable(prefix)}
      (annotation_id, document_id, kind, start_ms, end_ms, page_no, x, y, width, height)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    annotationId,
    documentId,
    columns.kind,
    columns.start_ms,
    columns.end_ms,
    columns.page_no,
    columns.x,
    columns.y,
    columns.width,
    columns.height,
  );
}
