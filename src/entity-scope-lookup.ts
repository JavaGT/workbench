// Which scope a row's snapshot and live stream are keyed on.
//
// Usually `Entity:id`, but an annotated-text document is owned by its parent
// row's scope, and a retired (deleted) document has no row left to ask — its
// scope is recovered from the committed events that retired it. This is
// bootstrap bookkeeping, not authorization: the resolved scope is only ever a
// key for the snapshot pair and the replay position, and the row grant still
// runs on the row itself.

import type { FrameworkApp } from './http-routes-shared.ts';
import type { CrudEntity } from './http-crud-dispatch.ts';
import { rawRow } from './entity/query.ts';
import { decodeLogRowData } from './committed-log.ts';
import { scopeOf } from './scope-handle.ts';
import { resolveAnnotatedTextOwningScope } from './annotated-text-field.ts';
import { hasAnnotatedTextFields } from './entity-snapshot-projection.ts';

/**
 * Locate the owning scope of a deleted annotated-text document by decoding its
 * committed events through the strict log-row decoder (Finding 2, round 3).
 * Replaces the previous raw `json_extract(eventData, '$.id')` lookup, which
 * bypassed v16 validation: a tampered v16 row now throws instead of silently
 * mismatching. Newest-first, matching the prior query's ordering.
 */
function findRetiredAnnotatedDocumentScope(db: { prepare(sql: string): { get(...args: unknown[]): unknown; all(...args: unknown[]): unknown } }, documentId: string): string | undefined {
  const rows = db.prepare('SELECT scope, seq, eventType, eventData FROM _Log ORDER BY rowid DESC')
    .all() as Array<{ scope: unknown; seq: unknown; eventType: unknown; eventData: unknown }>;
  for (const row of rows) {
    let data: unknown;
    try {
      data = decodeLogRowData(row as never);
    } catch {
      // A tampered v16 row must not silently mismatch — rethrow so the tamper
      // surfaces rather than serving a wrong scope for a deleted document.
      throw new Error('retired annotated document lookup hit a tampered v16 event');
    }
    if (data && typeof data === 'object' && !Array.isArray(data)
      && (data as { id?: unknown }).id === documentId
      && typeof row.scope === 'string') {
      return row.scope;
    }
  }
  return undefined;
}

export function resolveEntityScopeKey(app: FrameworkApp, entity: CrudEntity, id: string): string {
  const db = app.db!;
  const row = hasAnnotatedTextFields(entity) ? rawRow(db, entity.name, id) : null;
  const annotatedEntry = Object.entries(entity.fields).find(([, field]) => field.kind === 'annotatedText');
  const [, descriptor] = annotatedEntry ?? [];
  const retiredScope = !row && descriptor
    ? findRetiredAnnotatedDocumentScope(db, id)
    : undefined;
  return descriptor
    ? (row ? resolveAnnotatedTextOwningScope(descriptor, entity.fields, row).key : (retiredScope as string | undefined) ?? scopeOf(entity.name, id).key)
    : scopeOf(entity.name, id).key;
}
