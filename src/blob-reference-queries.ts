// blob-reference-queries.mjs — compile a BlobCensus (S6/A3) into prepared
// reference-existence queries for the blob reaper's refcount/replaced sweeps.
// Extracted from blob-store.ts so that module stays within its file-size
// ratchet; the reaper is the only caller.

import type { BlobCensus } from './blob-census.ts';
import type { DbHandle } from './driver.ts';

export interface BlobReferenceQuery {
  query: { get(id: string): unknown };
}

// Compile the census's reference existence queries ONCE per sweep. A declared
// table that is not (yet) provisioned holds no rows and so references nothing
// (skipped after one catalog check) — the same discipline as the pre-#94
// reaper, extracted so the adopted + replaced sweeps share one query set.
export function prepareReferenceQueries(
  db: Pick<DbHandle, 'prepare'>,
  census: BlobCensus,
): BlobReferenceQuery[] {
  const existingTables = new Set<string>();
  const tableStmt = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
  for (const ref of census.references) {
    if (!existingTables.has(ref.table) && tableStmt.get(ref.table)) existingTables.add(ref.table);
  }
  return census.references
    .filter((ref) => existingTables.has(ref.table))
    .map((ref) => ({ query: db.prepare(`SELECT 1 FROM "${ref.table}" WHERE "${ref.column}" = ? LIMIT 1`) }));
}

// One reference is enough to keep a generation alive: the shared existence
// test used by the refcount + replaced sweeps.
export function isReferenced(referenceQueries: readonly BlobReferenceQuery[], id: string): boolean {
  for (const { query } of referenceQueries) {
    if (query.get(id)) return true;
  }
  return false;
}
