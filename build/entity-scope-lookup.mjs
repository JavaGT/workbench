// Which scope a row's snapshot and live stream are keyed on.
//
// Usually `Entity:id`, but an annotated-text document is owned by its parent
// row's scope, and a retired (deleted) document has no row left to ask — its
// scope is recovered from the committed events that retired it. This is
// bootstrap bookkeeping, not authorization: the resolved scope is only ever a
// key for the snapshot pair and the replay position, and the row grant still
// runs on the row itself.



import { rawRow } from './entity/query.mjs';
import { catchupBudgets, decodeLogRowData } from './committed-log.mjs';
import { scopeOf } from './scope-handle.mjs';
import { resolveAnnotatedTextOwningScope } from './annotated-text-field.mjs';
import { hasAnnotatedTextFields } from './entity-snapshot-projection.mjs';

/**
 * Locate the owning scope of a deleted annotated-text document by decoding its
 * committed events through the strict log-row decoder (Finding 2, round 3).
 * Replaces the previous raw `json_extract(eventData, '$.id')` lookup, which
 * bypassed v16 validation: a tampered v16 row now throws instead of silently
 * mismatching. Newest-first, matching the prior query's ordering.
 */
function findRetiredAnnotatedDocumentScope(db                                                                                                  , documentId        , batchLimit        )                     {
  // Page newest-first in budget-sized batches (#332): one batch materialized at a time, stop at match; order/tamper-throw unchanged.
  let beforeRowid                = null;
  for (;;) {
    const page = db.prepare('SELECT rowid AS rowid, scope, seq, eventType, eventData FROM _Log WHERE (:before IS NULL OR rowid < :before) ORDER BY rowid DESC LIMIT :limit').all({ before: beforeRowid, limit: batchLimit })                                                                                                   ;
    if (page.length === 0) return undefined;
    for (const row of page) {
      let data         ;
      try { data = decodeLogRowData(row         ); } catch { throw new Error('retired annotated document lookup hit a tampered v16 event'); } // a tampered row must surface, never silently mismatch
      if (data && typeof data === 'object' && !Array.isArray(data) && (data                    ).id === documentId && typeof row.scope === 'string') {
        return row.scope;
      }
    }
    if (page.length < batchLimit) return undefined;
    beforeRowid = page[page.length - 1].rowid          ;
  }
}

export function resolveEntityScopeKey(app              , entity            , id        )         {
  const db = app.db ;
  const row = hasAnnotatedTextFields(entity) ? rawRow(db, entity.name, id) : null;
  const annotatedEntry = Object.entries(entity.fields).find(([, field]) => field.kind === 'annotatedText');
  const [, descriptor] = annotatedEntry ?? [];
  const retiredScope = !row && descriptor
    ? findRetiredAnnotatedDocumentScope(db, id, catchupBudgets(app).maxEvents)
    : undefined;
  return descriptor
    ? (row ? resolveAnnotatedTextOwningScope(descriptor, entity.fields, row).key : (retiredScope                      ) ?? scopeOf(entity.name, id).key)
    : scopeOf(entity.name, id).key;
}
