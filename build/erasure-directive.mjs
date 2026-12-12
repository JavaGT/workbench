import { createHash } from 'node:crypto';
import {               } from './driver.mjs';
import { applicationTable as resolveApplicationTable } from './application-table-guard.mjs';
import { invalidateDependencies } from './private-action-fact-dependency.mjs';
import { decodeLogRowData } from './committed-log.mjs';

const TOMBSTONE_TYPE = '$workbench.erased';
const TOMBSTONE_ACTION_ID = '$workbench.erased';
const TOMBSTONE_DATA = JSON.stringify({ version: 1 });





































                                       


















































function fail(message        )        { throw new TypeError(`invalid erasure directive: ${message}`); }
function text(value         , name        )         {
  if (typeof value !== 'string' || value.length === 0) fail(`${name} must be a non-empty string`);
  return value;
}
function integer(value         , name        )         {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) fail(`${name} must be a positive safe integer`);
  return value;
}
function keys(value         , allowed                     , name        )       {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${name} must be an object`);
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail(`${name}.${key} is not allowed`);
}
function digest(value         )         {
  return createHash('sha256').update(value          ).digest('hex');
}
function json(value         , name        )          {
  try { return JSON.parse(value          ); } catch { fail(`${name} must contain JSON`); }
}

// Strict log-row decode for the erasure census (Finding 2, review round 4):
// delegates ENTIRELY to the shared log-row decoder — no local JSON.parse of
// persisted eventData remains. A tampered v16 row fails the directive before
// subject matching; non-v16 rows keep plain parsing.
function decodeCensusEventData(row        )          {
  return decodeLogRowData(row);
}
function freeze   (value   )    {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    if (!Object.isFrozen(value)) Object.freeze(value);
  }
  return value;
}
function expiringView   (value   , open            , revoke                   , seen = new WeakMap                 ())    {
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value)     ;
  const source = value                                      ;
  const target                          = {};
  seen.set(value, target);
  for (const key of Object.keys(source)) {
    Object.defineProperty(target, key, {
      enumerable: true,
      get() { open(); return expiringView(source[key], open, revoke, seen); },
    });
  }
  if (Array.isArray(source)) {
    Object.defineProperties(target, {
      length: { get() { open(); return source.length; } },
      [Symbol.iterator]: { get() {
        open();
        return function* iterator() { for (const item of source) yield expiringView(item, open, revoke, seen); };
      } },
    });
  }
  const { proxy: view, revoke: revokeView } = Proxy.revocable(Object.freeze(target), {
    get(target, key, receiver) { open(); return Reflect.get(target, key, receiver); },
  });
  revoke.push(revokeView);
  seen.set(value, view);
  return view     ;
}
function identifier(name        , label = 'identifier')         {
  text(name, label);
  return `"${name.replaceAll('"', '""')}"`;
}
function columns(record         , name        )                           {
  if (!record || typeof record !== 'object' || Array.isArray(record) || Object.keys(record).length === 0) {
    fail(`${name} must be a non-empty record`);
  }
  return Object.entries(record                           );
}
function identifiers(entries                          )         { return entries.map(([name]) => identifier(name, 'column')).join(', '); }
function predicate(entries                          )         { return entries.map(([name]) => `${identifier(name, 'column')} = ?`).join(' AND '); }

/** Transaction-bound authority over explicitly declared application tables. */
function erasurePreparationCapabilities(db          , writeTables          , readTables          ) {
  const allowedWriteTables = new Set(writeTables);
  const allowedReadTables = new Set(readTables);
  let active = true;
  const revoke                    = [];
  const open = (operation        ) => { if (!active) fail(`application ${operation} are available only during erasure preparation`); };
  const safeTable = (table        , allowedTables                     , operation                    ) =>
    resolveApplicationTable(db, table, allowedTables, operation, fail);
  const writes                                     = Object.freeze({
    insert(table        , values                                   ) {
      open('writes');
      const entries = columns(values, 'values');
      return db.prepare(`INSERT INTO ${safeTable(table, allowedWriteTables, 'writes')} (${identifiers(entries)}) VALUES (${entries.map(() => '?').join(', ')})`)
        .run(...entries.map(([, value]) => value)).changes;
    },
    update(table        , values                                   , where                                   ) {
      open('writes');
      const changes = columns(values, 'values'); const filters = columns(where, 'where');
      return db.prepare(`UPDATE ${safeTable(table, allowedWriteTables, 'writes')} SET ${changes.map(([name]) => `${identifier(name, 'column')} = ?`).join(', ')} WHERE ${predicate(filters)}`)
        .run(...changes.map(([, value]) => value), ...filters.map(([, value]) => value)).changes;
    },
    delete(table        , where                                   ) {
      open('writes');
      const filters = columns(where, 'where');
      return db.prepare(`DELETE FROM ${safeTable(table, allowedWriteTables, 'writes')} WHERE ${predicate(filters)}`)
        .run(...filters.map(([, value]) => value)).changes;
    },
  });
  const reads                                    = Object.freeze({
    find(table        , where                                   ) {
      open('reads');
      const filters = columns(where, 'where');
      const rows = db.prepare(`SELECT * FROM ${safeTable(table, allowedReadTables, 'reads')} WHERE ${predicate(filters)}`)
        .all(...filters.map(([, value]) => value));
      return Object.freeze(rows.map((row) => expiringView(Object.freeze({ ...row }), () => open('reads'), revoke)));
    },
  });
  return {
    writes, reads,
    view   (value   )    { return expiringView(value, () => open('metadata'), revoke); },
    close() { active = false; for (const revokeView of revoke) revokeView(); },
  };
}
function pointer(value         , path        )          {
  if (path === '') return value;
  if (!path.startsWith('/')) fail(`identity pointer '${path}' must be RFC 6901`);
  let current          = value;
  for (const part of path.slice(1).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!current || typeof current !== 'object' || !Object.hasOwn(current, key)) return undefined;
    current = (current                           )[key];
  }
  return current;
}

function validateRule(rule         , name        )       {
  keys(rule, new Set(['kind', 'type', 'disposition', 'identityPointers']), name);
  const value = rule                                                                                         ;
  if (value.kind !== 'action' && value.kind !== 'event') fail(`${name}.kind must be action or event`);
  text(value.type, `${name}.type`);
  if (value.disposition !== 'target' && value.disposition !== 'retain') fail(`${name}.disposition must be target or retain`);
  if (!Array.isArray(value.identityPointers)) fail(`${name}.identityPointers must be an array`);
  for (const path of value.identityPointers) text(path, `${name}.identityPointers[]`);
}

const ENTITY_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Canonical shape of a typed erasure subject: `{ entity, id }`, identities only. */


function validateErasureSubject(subject         , name        )                 {
  keys(subject, new Set(['entity', 'id']), name);
  const value = subject                                      ;
  if (typeof value.entity !== 'string' || !ENTITY_NAME.test(value.entity)) fail(`${name}.entity must be an identifier`);
  if (typeof value.id !== 'string' || value.id.length === 0) fail(`${name}.id must be a non-empty string`);
  return freeze({ entity: value.entity, id: value.id });
}

/** Create a closed, inert declaration for a package-owned transaction erasure. */
export function erasureDirective(input         )                             {
  keys(input, new Set(['kind', 'version', 'owningScope', 'subject', 'erased', 'actions', 'census']), 'directive');
  const directive = input


   ;
  if (directive.kind !== 'workbench.erasure' || directive.version !== 1) fail('kind/version must be workbench.erasure/1');
  text(directive.owningScope, 'owningScope');
  text(directive.subject, 'subject');
  // v2 typed subject is optional for legacy v1 authors; when present it is
  // validated exactly and re-frozen so downstream consumers see canonical shape.
  const erased = directive.erased === undefined ? undefined : validateErasureSubject(directive.erased, 'erased');
  if (!Array.isArray(directive.actions) || directive.actions.length === 0) fail('actions must be a non-empty array');
  const census = directive.census                                          ;
  if (!directive.census || census.version !== 1 || !Array.isArray(census.rules)) fail('census must be version 1 with rules');
  const actions = directive.actions                         ;
  for (const [index, action] of actions.entries()) {
    keys(action, new Set(['scope', 'actionId', 'historyOrder', 'committedAt', 'receiptDigest', 'events']), `actions[${index}]`);
    text(action.scope, `actions[${index}].scope`); text(action.actionId, `actions[${index}].actionId`);
    integer(action.historyOrder, `actions[${index}].historyOrder`); text(action.committedAt, `actions[${index}].committedAt`);
    if (!/^[a-f0-9]{64}$/.test(action.receiptDigest)) fail(`actions[${index}].receiptDigest must be SHA-256 hex`);
    if (!Array.isArray(action.events)) fail(`actions[${index}].events must be an array`);
    for (const [eventIndex, event] of action.events.entries()) {
      keys(event, new Set(['scope', 'seq', 'actionId', 'eventType', 'committedAt', 'eventDataDigest']), `actions[${index}].events[${eventIndex}]`);
      text(event.scope, 'event.scope'); integer(event.seq, 'event.seq'); text(event.actionId, 'event.actionId');
      text(event.eventType, 'event.eventType'); text(event.committedAt, 'event.committedAt');
      if (!/^[a-f0-9]{64}$/.test(event.eventDataDigest)) fail('event.eventDataDigest must be SHA-256 hex');
    }
  }
  for (const [index, rule] of (census.rules                                ).entries()) validateRule(rule, `census.rules[${index}]`);
  return freeze({ ...(input                           ), ...(erased === undefined ? {} : { erased }) })                              ;
}

export function isErasureDirective(value         )                            {
  return (value                                         )?.kind === 'workbench.erasure'
    && (value                                            )?.version === 1;
}

/** Declare census inputs without exposing the prepared target manifest to the handler. */
export function erasureDirectivePreparation(input         )                               {
  keys(input, new Set(['owningScope', 'subject', 'erasureSubject', 'census']), 'preparation');
  const preparation = input                      ;
  text(preparation.owningScope, 'owningScope'); text(preparation.subject, 'subject');
  const erasureSubject = preparation.erasureSubject === undefined ? undefined : validateErasureSubject(preparation.erasureSubject, 'erasureSubject');
  const census = preparation.census                                          ;
  if (preparation.census == null || census.version !== 1 || !Array.isArray(census.rules)) fail('census must be version 1 with rules');
  for (const [index, rule] of (census.rules                                ).entries()) validateRule(rule, `census.rules[${index}]`);
  return freeze({ kind: 'workbench.erasure.preparation', version: 1, ...preparation, ...(erasureSubject === undefined ? {} : { erasureSubject }) })                                ;
}

export function isErasureDirectivePreparation(value         )                              {
  return (value                                         )?.kind === 'workbench.erasure.preparation'
    && (value                                            )?.version === 1;
}

function receiptDigest(row                         )         {
  return digest(JSON.stringify({
    actionType: row.actionType, actionData: row.actionData, principalKey: row.principalKey,
    sessionId: row.sessionId, operation: row.operation,
    eventRefs: Array.isArray(row.eventRefs) ? row.eventRefs : json(row.eventRefs, 'receipt event refs'),
  }));
}

function ruleMap(rules                              , kind                    )                                 {
  const map = new Map                           ();
  for (const rule of rules.filter((candidate) => candidate.kind === kind)) {
    if (map.has(rule.type)) fail(`duplicate ${kind} census rule '${rule.type}'`);
    map.set(rule.type, rule);
  }
  return map;
}

function matchesSubject(data         , rule                   , subject        )          {
  const values = rule.identityPointers.map((path) => pointer(data, path));
  const matches = values.some((value) => value === subject);
  if (rule.disposition === 'target' && !matches) return false;
  if (rule.disposition === 'retain' && matches) fail(`retain ${rule.kind} '${rule.type}' references the erasure subject`);
  return matches;
}

function censusTargets(db          , { owningScope, subject, census }                    , excludeActionId               )                                                                     {
  const actionRules = ruleMap(census.rules, 'action');
  const eventRules = ruleMap(census.rules, 'event');
  const receipts = db.prepare('SELECT * FROM _ActionReceipt WHERE scope = ? ORDER BY historyOrder').all(owningScope).filter((receipt) => receipt.actionId !== excludeActionId)                ;
  const rows = db.prepare('SELECT * FROM _Log WHERE scope = ? ORDER BY seq').all(owningScope).filter((row) => row.actionId !== excludeActionId)            ;
  const targetIds = new Set        ();
  for (const receipt of receipts) {
    const rule = actionRules.get(receipt.actionType);
    if (!rule) fail(`missing action census rule '${receipt.actionType}'`);
    if (matchesSubject(json(receipt.actionData, `action '${receipt.actionId}' data`), rule, subject)) targetIds.add(receipt.actionId);
  }
  for (const row of rows) {
    const rule = eventRules.get(row.eventType);
    if (!rule) fail(`missing event census rule '${row.eventType}'`);
    if (matchesSubject(decodeCensusEventData(row), rule, subject)) targetIds.add(row.actionId);
  }
  return { receipts, rows, targetIds };
}

/** Prepare an exact package-owned manifest from the current transaction snapshot. */
export function prepareErasureDirective(db          , input         , { excludeActionId = null }                                      = {})                             {
  const declared                     = isErasureDirectivePreparation(input)
    ? { owningScope: input.owningScope, subject: input.subject, census: input.census, ...(input.erasureSubject === undefined ? {} : { erasureSubject: input.erasureSubject }) }
    : (input                      );
  erasureDirectivePreparation(declared);
  const { receipts, rows, targetIds } = censusTargets(db, declared, excludeActionId);
  if (targetIds.size === 0) fail('structural census found no targets');
  const rowByKey = new Map(rows.map((row) => [`${row.scope}:${row.seq}`, row]));
  const actions                        = receipts.filter((receipt) => targetIds.has(receipt.actionId)).map((receipt) => {
    const refs = json(receipt.eventRefs, `receipt '${receipt.actionId}' refs`);
    if (!Array.isArray(refs)) fail(`receipt '${receipt.actionId}' refs must be an array`);
    return {
      scope: receipt.scope, actionId: receipt.actionId, historyOrder: receipt.historyOrder,
      committedAt: receipt.committedAt, receiptDigest: receiptDigest(receipt),
      events: refs.map((ref, index)                     => {
        const reference = ref                                             ;
        const row = rowByKey.get(`${reference?.scope}:${reference?.seq}`);
        if (!row || row.actionId !== receipt.actionId) fail(`receipt '${receipt.actionId}' has stale event ref at index ${index}`);
        return {
          scope: row.scope, seq: row.seq, actionId: row.actionId, eventType: row.eventType,
          committedAt: row.committedAt, eventDataDigest: digest(row.eventData),
        };
      }),
    };
  });
  if (actions.length !== targetIds.size) fail('structural census target has no owning receipt');
  const { owningScope, subject, census, erasureSubject } = declared;
  return erasureDirective({
    kind: 'workbench.erasure', version: 1, owningScope, subject, census,
    ...(erasureSubject === undefined ? {} : { erased: erasureSubject }),
    actions,
  });
}

function tableColumns(db          , table        )              {
  return new Set(db.prepare(`PRAGMA table_info(${identifier(table)})`).all().map((row) => String((row                     ).name)));
}

function deleteWhereIn(db          , table        , column        , values                   )         {
  let removed = 0;
  for (let index = 0; index < values.length; index += 500) {
    const chunk = values.slice(index, index + 500);
    removed += Number(db.prepare(`DELETE FROM ${identifier(table)} WHERE ${identifier(column)} IN (${chunk.map(() => '?').join(', ')})`).run(...chunk).changes);
  }
  return removed;
}

/**
 * Purge annotated-text checkpoint state for one erased entity (D-F4).
 *
 * Erasure tombstones `_Log` rows and deletes receipts, but the annotated-text
 * family checkpoint in `<entity>_<field>_state.family_checkpoint` is a
 * second durable copy of the document's text (operation registry included).
 * It previously survived erasure indefinitely whenever the entity row was
 * already gone, `foreign_keys` was off for the connection, or the row
 * itself survived preparation — retaining erased text in checkpoint bytes
 * long after the log copy died. This purge discovers the erased entity's
 * annotated-text state tables from the live schema (a `_state` table with
 * `document_id` + `family_checkpoint` columns), and deletes every
 * per-document row of that field's table family — state checkpoint,
 * annotations, orphan saved-quotes, ranges, memberships, measurements, and
 * annotation extension rows. Other documents and other entities are
 * untouched. Runs inside the caller's erasure transaction.
 */
export function purgeErasedAnnotatedTextState(db          , erased                                          )         {
  const subject = validateErasureSubject(erased, 'erased');
  const existing = new Set(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all().map((row) => String((row                     ).name)),
  );
  const deleteByDocument = (table        )         => (
    existing.has(table) && tableColumns(db, table).has('document_id')
      ? Number(db.prepare(`DELETE FROM ${identifier(table)} WHERE ${identifier('document_id')} = ?`).run(subject.id).changes)
      : 0
  );
  let removed = 0;
  for (const table of existing) {
    if (!table.startsWith(`${subject.entity}_`) || !table.endsWith('_state')) continue;
    const columns = tableColumns(db, table);
    if (!columns.has('document_id') || !columns.has('family_checkpoint')) continue;
    const prefix = table.slice(0, -'_state'.length);
    const annotationTable = `${prefix}_annotation`;
    let annotationIds           = [];
    if (existing.has(annotationTable) && tableColumns(db, annotationTable).has('document_id')) {
      annotationIds = db.prepare(`SELECT id FROM ${identifier(annotationTable)} WHERE ${identifier('document_id')} = ?`)
        .all(subject.id).map((row) => String((row                   ).id));
    }
    if (annotationIds.length > 0) {
      const orphanTable = `${prefix}_annotation_orphan_state`;
      if (existing.has(orphanTable) && tableColumns(db, orphanTable).has('annotation_id')) {
        removed += deleteWhereIn(db, orphanTable, 'annotation_id', annotationIds);
      }
      const protectedTable = `${prefix}_annotation_protected_target`;
      if (existing.has(protectedTable)) {
        const protectedColumns = tableColumns(db, protectedTable);
        if (protectedColumns.has('annotation_id')) removed += deleteWhereIn(db, protectedTable, 'annotation_id', annotationIds);
        if (protectedColumns.has('target_annotation_id')) removed += deleteWhereIn(db, protectedTable, 'target_annotation_id', annotationIds);
      }
      for (const candidate of existing) {
        if (!candidate.startsWith(`${annotationTable}_`) || candidate === orphanTable || candidate === protectedTable) continue;
        if (tableColumns(db, candidate).has('annotation_id')) {
          removed += deleteWhereIn(db, candidate, 'annotation_id', annotationIds);
        }
      }
    }
    removed += deleteByDocument(`${prefix}_membership`);
    removed += deleteByDocument(`${prefix}_range`);
    removed += deleteByDocument(`${prefix}_measurement`);
    removed += deleteByDocument(annotationTable);
    removed += deleteByDocument(table);
  }
  return removed;
}

/** Apply a validated directive inside an already-open durable transaction. */
export async function applyErasureDirective(db          , directive                  , {
  scope, actionId, actionContext, prepare, tables = [], readTables = [],
}











 )                {
  erasureDirective(directive);
  if (directive.owningScope !== scope) fail('owningScope must equal request scope');
  if (directive.actions.some((target) => target.scope !== scope || target.actionId === actionId)) {
    fail('targets must remain in the owning scope and cannot include the purge action');
  }

  // The retiring action's events are in this transaction but deliberately not
  // part of its historical erasure manifest.
  const { receipts, rows, targetIds: computedTargets } = censusTargets(db, directive, actionId);
  const targetById = new Map                             ();
  for (const target of directive.actions) {
    if (targetById.has(target.actionId)) fail(`duplicate target action '${target.actionId}'`);
    targetById.set(target.actionId, target);
  }

  if (computedTargets.size !== targetById.size || [...computedTargets].some((id) => !targetById.has(id))) {
    fail('manifest does not exactly match the structural census target set');
  }

  const receiptById = new Map(receipts.map((receipt) => [receipt.actionId, receipt]));
  const rowByKey = new Map(rows.map((row) => [`${row.scope}:${row.seq}`, row]));
  for (const target of directive.actions) {
    const receipt = receiptById.get(target.actionId);
    if (!receipt || receipt.historyOrder !== target.historyOrder || receipt.committedAt !== target.committedAt || receiptDigest(receipt) !== target.receiptDigest) {
      fail(`stale receipt target '${target.actionId}'`);
    }
    const refs = json(receipt.eventRefs, `receipt '${target.actionId}' refs`);
    if (!Array.isArray(refs) || refs.length !== target.events.length) fail(`event refs differ for '${target.actionId}'`);
    for (let index = 0; index < refs.length; index += 1) {
      const expected = target.events[index];
      const reference = refs[index]                                             ;
      const row = rowByKey.get(`${reference?.scope}:${reference?.seq}`);
      if (!row || row.scope !== expected.scope || row.seq !== expected.seq || row.actionId !== expected.actionId || row.eventType !== expected.eventType || row.committedAt !== expected.committedAt || digest(row.eventData) !== expected.eventDataDigest) {
        fail(`stale event target '${target.actionId}' at index ${index}`);
      }
    }
  }

  if (prepare !== undefined) {
    const capability = erasurePreparationCapabilities(db, tables, readTables);
    const context = freeze({
      action: actionContext,
      subject: { owningScope: directive.owningScope, id: directive.subject },
    });
    try {
      try {
        await prepare(Object.freeze({
          writes: capability.writes, reads: capability.reads,
          manifest: capability.view(directive), context: capability.view(context),
        }));
      }
      catch { throw new TypeError('erasure preparation failed'); }
    }
    finally { capability.close(); }
  }

  const ids = [...targetById.keys()];
  const tombstone = db.prepare('UPDATE _Log SET eventType = ?, eventData = ?, actionId = ? WHERE scope = ? AND actionId = ?');
  const deleteReceipt = db.prepare('DELETE FROM _ActionReceipt WHERE scope = ? AND actionId = ?');
  const deletePrivateFact = db.prepare('DELETE FROM _PrivateActionFact WHERE scope = ? AND actionId = ?');
  for (const id of ids) {
    tombstone.run(TOMBSTONE_TYPE, TOMBSTONE_DATA, TOMBSTONE_ACTION_ID, scope, id);
    deleteReceipt.run(scope, id);
    deletePrivateFact.run(scope, id);
  }

  // D-F4: tombstoning the log is not erasure while the annotated-text family
  // checkpoint still holds the erased document's operations and text. Purge
  // the typed subject's per-document checkpoint state (and its annotation
  // rows) in this same transaction; preparation may already have deleted
  // the entity row, but explicit purge also covers connections running with
  // foreign_keys off and rows preparation deliberately retained.
  if (directive.erased !== undefined) purgeErasedAnnotatedTextState(db, directive.erased);

  // Directive-time prerequisite invalidation (design §5): when the directive
  // carries a v2 typed subject, dependent private facts die BEFORE tombstoning
  // completes so no resurrection capability outlives the erasure. Dependency
  // rows cascade with their facts; the returned rows prune every cursor frame
  // that would still reference an unrestorable contribution — including frames
  // in other scopes whose sessions depended on the erased entity. A legacy
  // directive without a typed subject cannot certify this invalidation and
  // leaves the index alone.
  const invalidated = directive.erased === undefined
    ? []
    : invalidateDependencies(db, { entity: directive.erased.entity, entityId: directive.erased.id });
  const prunedInvalidated = new Set(invalidated.map((row) => `${row.scope}\u0000${row.actionId}`));

  const cursors = db.prepare('SELECT * FROM _HistoryCursor WHERE scope = ?').all(scope);
  const retired = new Set(ids);
  // Invalidation can reach facts outside the erasure scope (the dependency
  // index is global), so prune every affected scope's cursors too.
  const cursorScopes = [...new Set([scope, ...invalidated.map((row) => row.scope)])];
  const updateCursor = db.prepare('UPDATE _HistoryCursor SET past = ?, future = ? WHERE principalKey = ? AND sessionId = ? AND scope = ?');
  const retiredFrame = (cursorScope        , frame         )          => {
    if (typeof frame === 'string') return retired.has(frame);
    if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return false;
    const entry = frame                           ;
    // A frame is pruned when its root OR head references a retired action or
    // an invalidated (erasure-dependent) fact — otherwise reconstruction could
    // still offer an Undo whose compensation fact no longer exists. Invalidation
    // keys are scoped to the CURSOR's own scope, never the directive's.
    const rootRetired = typeof entry.rootActionId === 'string'
      && (retired.has(entry.rootActionId) || prunedInvalidated.has(`${cursorScope}\u0000${entry.rootActionId}`));
    const headRetired = typeof entry.headActionId === 'string'
      && (retired.has(entry.headActionId) || prunedInvalidated.has(`${cursorScope}\u0000${entry.headActionId}`));
    return rootRetired || headRetired;
  };
  for (const cursorScope of cursorScopes) {
    const cursorsInScope = cursorScope === scope
      ? cursors
      : db.prepare('SELECT * FROM _HistoryCursor WHERE scope = ?').all(cursorScope);
    for (const cursor of cursorsInScope) {
      const past = (json(cursor.past, 'history cursor past')             ).filter((frame) => !retiredFrame(cursorScope, frame));
      const future = (json(cursor.future, 'history cursor future')             ).filter((frame) => !retiredFrame(cursorScope, frame));
      updateCursor.run(JSON.stringify(past), JSON.stringify(future), cursor.principalKey, cursor.sessionId, cursorScope);
    }
  }
}
