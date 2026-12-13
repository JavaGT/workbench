// Entity-as-projection (Fork A, eng-review spec #3) — RED-GREEN.
// The materialized entity row is a PROJECTION of the committed event log.
// Handlers EMIT EVENTS ONLY. A projection consumer (in-txn) folds committed
// events into entity rows. A re-bootstrap (row read) and a resync (log fold via
// reducer) MUST agree — because the row IS the reducer fold materialized.

import { text, ref, link, grant, read, write, scope, everyone } from '../build/index.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

import workbench, { entity, generateFrameworkDDL } from '../build/internal.mjs';
import { createLog, withLog } from '../build/log.mjs';
import { materializeStoredRow } from '../build/entity/materialize-row.mjs';
import { createEntityProjection, createConditionalHistoryProjection, createConditionalCreateHistoryProjection } from '../build/entity/projection.mjs';
import { deletedRowAnchorTableDDL } from '../build/deleted-row-anchor.mjs';
import { parseEventType } from '../build/event-handle.mjs';

function captureSwallowed() {
  const lines = [];
  const log = createLog({ level: 'trace', output: (level, channel, message, ctx) => lines.push({ level, channel, message, ctx }) });
  return { lines, run: (operation) => withLog(log, operation) };
}

test('entity-projection: create — handler emits event — entity.projection writes row', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);

  const Note = entity('Note', {
        body: text(),
    owner: ref('User', { role: 'owner', readonly: true }),

    grant: () => [
      scope(({ is }) => is.owner()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write) : grant(read)),
    ],
  });

  for (const sql of Note.generateDDL()) db.exec(sql);
  const app = workbench({ db, entities: [Note] });
  const Note_b = app.entity(Note);

  const { createServer, durableMutationVariant } = await import('../build/pipeline.mjs');

  const server = createServer({
    handlers: {
      'Note.create': ({ payload, principal }) => {
        const data = { ...payload };
        data.id = randomUUID();
        data.owner = principal.id;
        return [{ type: 'Note.created', scope: 'Note:new', data }];
      },
    },
    authorize: () => true,
    db,
    pipeline: durableMutationVariant({
      projectionConsumers: [Note_b.projection],
    }),
  });

  const result = await server.dispatch({
    actionId: 'c1',
    type: 'Note.create',
    payload: { body: 'hello world' },
    principal: { id: 'u1' },
  });

  assert.equal(result.ok, true);
  assert.equal(result.deduped, false);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].type, 'Note.created');

  // The projection consumer wrote the row — verify it's in the table
  const row = db.prepare('SELECT * FROM Note WHERE body = ?').get('hello world');
  assert.ok(row, 'entity row written by projection consumer');
  assert.equal(row.body, 'hello world');
  assert.equal(row.owner, 'u1');
});

test('entity-projection: create — round-trip: row == reducer fold', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);

  const Note = entity('Note', {
        body: text(),
    owner: ref('User', { role: 'owner', readonly: true }),

    grant: () => [
      scope(({ is }) => is.owner()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write) : grant(read)),
    ],
  });

  for (const sql of Note.generateDDL()) db.exec(sql);
  const app = workbench({ db, entities: [Note] });
  const Note_b = app.entity(Note);

  const { createServer, durableMutationVariant } = await import('../build/pipeline.mjs');

  const server = createServer({
    handlers: {
      'Note.create': ({ payload, principal }) => {
        const data = { ...payload };
        data.id = randomUUID();
        data.owner = principal.id;
        return [{ type: 'Note.created', scope: 'Note:new', data }];
      },
    },
    authorize: () => true,
    db,
    pipeline: durableMutationVariant({
      projectionConsumers: [Note_b.projection],
    }),
  });

  const result = await server.dispatch({
    actionId: 'c1',
    type: 'Note.create',
    payload: { body: 'round-trip payload' },
    principal: { id: 'u1' },
  });

  const row = db.prepare('SELECT * FROM Note WHERE body = ?').get('round-trip payload');
  assert.ok(row);
  assert.equal(row.body, 'round-trip payload');
  assert.equal(row.owner, 'u1');

  // Fold the log event through the declared reducer — must match
  const logEvent = result.events[0];
  const reducerState = Note.verbs.created.reduce({}, logEvent);
  assert.equal(reducerState.body, 'round-trip payload');
  assert.equal(reducerState.owner, 'u1');
  assert.equal(reducerState.body, row.body, 'reducer fold matches materialized row');
  assert.equal(reducerState.owner, row.owner, 'reducer fold matches materialized row');
});

test('entity-projection: update — projection updates row', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);

  const Note = entity('Note', {
        body: text(),
    owner: ref('User', { role: 'owner', readonly: true }),

    grant: () => [
      scope(({ is }) => is.owner()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write) : grant(read)),
    ],
  });

  for (const sql of Note.generateDDL()) db.exec(sql);
  const app = workbench({ db, entities: [Note] });
  const Note_b = app.entity(Note);

  const row = Note_b.create({ body: 'original' });

  const { createServer, durableMutationVariant } = await import('../build/pipeline.mjs');

  const server = createServer({
    handlers: {
      'Note.update': ({ payload }) => [
        { type: 'Note.updated', scope: `Note:${row.id}`, data: { id: row.id, ...payload } },
      ],
    },
    authorize: () => true,
    db,
    pipeline: durableMutationVariant({
      projectionConsumers: [Note_b.projection],
    }),
  });

  const result = await server.dispatch({
    actionId: 'u1',
    type: 'Note.update',
    payload: { body: 'updated body' },
    principal: { id: 'u1' },
  });

  assert.equal(result.ok, true);
  const updated = Note_b.findById(row.id);
  assert.equal(updated.body, 'updated body');

  // Reducer fold matches
  const reducerState = Note.verbs.updated.reduce(
    { body: 'original' },
    result.events[0],
  );
  assert.equal(reducerState.body, 'updated body');
});

// A struct (link) field's cells persist on CREATE via flattenStruct; they must
// ALSO persist on UPDATE. The `.updated` projection reducer previously skipped
// struct fields, so a struct-cell change committed to the log but never
// materialized to the row — the row read (bootstrap) and the log fold (resync)
// disagreed. This asserts the update path flattens struct cells like create.
test('entity-projection: update — struct (link) cells persist to the row', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);

  const Doc = entity('Doc', {
        title: text(),
    linkShare: link({ tiers: ['view', 'comment', 'edit'], tier: 'view' }),
    owner: ref('User', { role: 'owner', readonly: true }),

    grant: () => [
      scope(({ is }) => is.owner()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write) : grant(read)),
    ],
  });

  for (const sql of Doc.generateDDL()) db.exec(sql);
  const app = workbench({ db, entities: [Doc] });
  const Doc_b = app.entity(Doc);

  const row = Doc_b.create({ title: 'memo', linkShare: { token: 'tok-1', tier: 'view' } });
  assert.equal(row.linkShare.tier, 'view');

  const { createServer, durableMutationVariant } = await import('../build/pipeline.mjs');

  const server = createServer({
    handlers: {
      'Doc.update': ({ payload }) => [
        { type: 'Doc.updated', scope: `Doc:${row.id}`, data: { id: row.id, ...payload } },
      ],
    },
    authorize: () => true,
    db,
    pipeline: durableMutationVariant({
      projectionConsumers: [Doc_b.projection],
    }),
  });

  const result = await server.dispatch({
    actionId: 'su1',
    type: 'Doc.update',
    payload: { linkShare: { tier: 'edit' } },
    principal: { id: 'u1' },
  });

  assert.equal(result.ok, true);

  // The row (bootstrap read) must reflect the struct-cell change.
  const updated = Doc_b.findById(row.id);
  assert.equal(updated.linkShare.tier, 'edit', 'struct cell persisted to row on update');
  // Partial struct update leaves the untouched cell intact.
  assert.equal(updated.linkShare.token, 'tok-1', 'untouched struct cell preserved');
});

// Two writers editing DIFFERENT struct cells with per-cell (partial) payloads
// must coexist end-to-end: the row write flattens only supplied cells, and the
// `.updated` reducer fold now merges supplied cells the same way — row == fold.
// (Before the fold merge, the fold dropped the sibling cell the row kept.)
async function setupDoc() {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);
  const Doc = entity('Doc', {
        title: text(),
    linkShare: link({ tiers: ['view', 'comment', 'edit'], tier: 'view' }),
    owner: ref('User', { role: 'owner', readonly: true }),

    grant: () => [
      scope(({ is }) => is.owner()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write) : grant(read)),
    ],
  });
  for (const sql of Doc.generateDDL()) db.exec(sql);
  const app = workbench({ db, entities: [Doc] });
  const Doc_b = app.entity(Doc);
  const { createServer, durableMutationVariant } = await import('../build/pipeline.mjs');
  const server = createServer({
    handlers: Doc_b.crudHandlers,
    authorize: () => true,
    db,
    pipeline: durableMutationVariant({ projectionConsumers: [Doc_b.projection] }),
  });
  const createRes = await server.dispatch({
    actionId: 'create-1', type: 'Doc.create',
    payload: { title: 'memo', linkShare: { token: 'tok-1', tier: 'view' } },
    principal: { id: 'u1' },
  });
  assert.equal(createRes.ok, true);
  return { db, Doc, Doc_b, server, createRes, id: createRes.events[0].data.id };
}

function foldDoc(Doc, createRes, updateResults) {
  let fold = Doc.verbs.created.reduce({}, createRes.events[0]);
  for (const r of updateResults) fold = Doc.verbs.updated.reduce(fold, r.events[0]);
  return fold;
}

test('entity-projection: update — partial struct payloads, different cells, coexist in row and fold', async () => {
  const { Doc, Doc_b, server, createRes, id } = await setupDoc();
  const upd = (actionId, linkShare) => server.dispatch({
    actionId, type: 'Doc.update', payload: { id, linkShare }, principal: { id: 'u1' },
  });
  const a = await upd('A1', { tier: 'edit' });
  const b = await upd('B1', { token: 'tok-2' });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);

  const row = Doc_b.findById(id);
  assert.deepEqual(row.linkShare, { token: 'tok-2', tier: 'edit' }, 'row keeps both writers\' cells');
  const fold = foldDoc(Doc, createRes, [a, b]);
  assert.deepEqual(fold.linkShare, { token: 'tok-2', tier: 'edit' }, 'fold keeps both writers\' cells');
  assert.deepEqual(fold.linkShare, row.linkShare, 'reducer fold matches materialized row');
});

test('entity-projection: update — partial struct payloads reverse order coexist in row and fold', async () => {
  const { Doc, Doc_b, server, createRes, id } = await setupDoc();
  const upd = (actionId, linkShare) => server.dispatch({
    actionId, type: 'Doc.update', payload: { id, linkShare }, principal: { id: 'u1' },
  });
  const b = await upd('B1', { token: 'tok-2' });
  const a = await upd('A1', { tier: 'edit' });
  assert.equal(b.ok, true);
  assert.equal(a.ok, true);

  const row = Doc_b.findById(id);
  assert.deepEqual(row.linkShare, { token: 'tok-2', tier: 'edit' }, 'row keeps both writers\' cells');
  const fold = foldDoc(Doc, createRes, [b, a]);
  assert.deepEqual(fold.linkShare, { token: 'tok-2', tier: 'edit' }, 'fold keeps both writers\' cells');
  assert.deepEqual(fold.linkShare, row.linkShare, 'reducer fold matches materialized row');
});

// Whole-struct payloads are last-writer-wins whole-value BY DESIGN here: each
// payload carries every cell, so the second commit's value replaces the first
// (its stale sibling cell clobbers). Intent (base-aware) merge would need the
// client's base/diff — future work, deliberately not claimed. The invariant
// kept is row == fold == the winning whole value.
test('entity-projection: update — whole-struct payloads are last-writer-wins whole value', async () => {
  const { Doc, Doc_b, server, createRes, id } = await setupDoc();
  const upd = (actionId, linkShare) => server.dispatch({
    actionId, type: 'Doc.update', payload: { id, linkShare }, principal: { id: 'u1' },
  });
  const a = await upd('A1', { token: 'tok-1', tier: 'edit' });
  const b = await upd('B1', { token: 'tok-2', tier: 'view' });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);

  const row = Doc_b.findById(id);
  assert.deepEqual(row.linkShare, { token: 'tok-2', tier: 'view' }, 'second whole payload wins whole value (tier reverts)');
  const fold = foldDoc(Doc, createRes, [a, b]);
  assert.deepEqual(fold.linkShare, row.linkShare, 'reducer fold matches materialized row');
});

test('entity-projection: update — non-struct field update unchanged by struct fold merge', async () => {
  const { Doc, Doc_b, server, createRes, id } = await setupDoc();
  const upd = await server.dispatch({
    actionId: 'T1', type: 'Doc.update', payload: { id, title: 'renamed' }, principal: { id: 'u1' },
  });
  assert.equal(upd.ok, true);

  const row = Doc_b.findById(id);
  assert.equal(row.title, 'renamed', 'value field replaced whole-value');
  assert.deepEqual(row.linkShare, { token: 'tok-1', tier: 'view' }, 'untouched struct preserved in row');
  const fold = foldDoc(Doc, createRes, [upd]);
  assert.equal(fold.title, 'renamed', 'reducer fold replaces value field whole-value');
  assert.deepEqual(fold.linkShare, row.linkShare, 'reducer fold matches materialized row');
});

// Struct review P2-3: `linkShare: []` passes struct validation (no keys to
// reject) and flattens to no columns, so the row is a no-op. The fold must
// agree: a non-record whole value supplies no cells and keeps the previous
// struct, instead of replacing it with the malformed payload.
test('entity-projection: update — empty-array struct payload is a no-op in row and fold', async () => {
  const { Doc, Doc_b, server, createRes, id } = await setupDoc();
  const upd = await server.dispatch({
    actionId: 'E1', type: 'Doc.update', payload: { id, linkShare: [] }, principal: { id: 'u1' },
  });
  assert.equal(upd.ok, true, 'empty array passes struct validation (pre-existing)');

  const row = Doc_b.findById(id);
  assert.deepEqual(row.linkShare, { token: 'tok-1', tier: 'view' }, 'row unchanged by empty-array payload');
  const fold = foldDoc(Doc, createRes, [upd]);
  assert.deepEqual(fold.linkShare, { token: 'tok-1', tier: 'view' }, 'fold unchanged by empty-array payload');
  assert.deepEqual(fold.linkShare, row.linkShare, 'reducer fold matches materialized row');
});

test('entity-projection: remove — projection deletes row', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);

  const Note = entity('Note', {
        body: text(),
    owner: ref('User', { role: 'owner', readonly: true }),

    grant: () => [
      scope(({ is }) => is.owner()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write) : grant(read)),
    ],
  });

  for (const sql of Note.generateDDL()) db.exec(sql);
  const app = workbench({ db, entities: [Note] });
  const Note_b = app.entity(Note);

  const row = Note_b.create({ body: 'delete me' });

  const { createServer, durableMutationVariant } = await import('../build/pipeline.mjs');

  const server = createServer({
    handlers: {
      'Note.remove': ({ payload }) => [
        { type: 'Note.removed', scope: `Note:${payload.id}`, data: { id: payload.id } },
      ],
    },
    authorize: () => true,
    db,
    pipeline: durableMutationVariant({
      projectionConsumers: [Note_b.projection],
    }),
  });

  const result = await server.dispatch({
    actionId: 'd1',
    type: 'Note.remove',
    payload: { id: row.id },
    principal: { id: 'u1' },
  });

  assert.equal(result.ok, true);
  const deleted = Note_b.findById(row.id);
  assert.equal(deleted, null, 'row deleted by projection consumer');

  // Reducer fold: _removed flag set
  const reducerState = Note.verbs.removed.reduce({ body: 'delete me' }, result.events[0]);
  assert.equal(reducerState._removed, true);
});

test('entity-projection: projection failure rolls back the whole txn', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);

  const Note = entity('Note', {
        body: text(),

    grant: () => [scope(() => everyone()).can(() => grant(read))],
  });

  for (const sql of Note.generateDDL()) db.exec(sql);
  workbench({ db, entities: [Note] }).entity(Note);

  const { createServer, durableMutationVariant } = await import('../build/pipeline.mjs');

  const server = createServer({
    handlers: {
      'Note.create': () => [
        { type: 'Note.created', scope: 'Note:new', data: { id: randomUUID(), body: 'fail' } },
      ],
    },
    authorize: () => true,
    db,
    pipeline: durableMutationVariant({
      projectionConsumers: [{
        eventTypes: ['Note.created'],
        apply: () => { throw new Error('projection failure'); },
      }],
    }),
  });

  const result = await server.dispatch({
    actionId: 'x', type: 'Note.create', payload: {}, principal: { id: 'u1' },
  });
  assert.deepEqual(result, {
    ok: false,
    failure: { category: 'internal', message: 'Internal error.' },
  });

  // Nothing persisted
  const logRows = db.prepare('SELECT * FROM _Log').all();
  assert.equal(logRows.length, 0, 'Log rollback on projection failure');
  const entityRows = db.prepare('SELECT * FROM Note').all();
  assert.equal(entityRows.length, 0, 'entity row rollback on projection failure');
});

// --- Swallowed-error diagnostics in materializeStoredRow (#210): a throwing
// pull-compute logs warn-unexpected once and retains the prior value; a
// corrupt strategy cell does the same at deserialize; non-strategy kinds
// skip silently with no diagnostic at all. Fallbacks are unchanged.
test('materialize: computed-pull throw logs warn once and retains the prior value', () => {
  const { lines, run } = captureSwallowed();
  const fields = {
    title: { kind: 'value', type: 'text' },
    shout: { kind: 'computed', mode: 'pull', compute: () => { throw new Error('pull exploded secret-row-value'); } },
  };
  const row = run(() => materializeStoredRow({ id: '1', title: 'hi', shout: 'stored-raw' }, fields));
  assert.equal(row.shout, 'stored-raw', 'failed pull-compute retains the prior value');
  assert.equal(row.title, 'hi');
  const diag = lines.filter((line) => line.ctx?.phase === 'computed-pull');
  assert.equal(diag.length, 1, 'exactly one computed-pull diagnostic');
  assert.equal(diag[0].level, 'warn');
  assert.equal(diag[0].ctx.classification, 'unexpected');
  assert.equal(diag[0].ctx.field, 'shout');
  assert.equal(JSON.stringify(lines).includes('secret-row-value'), false, 'error messages are never emitted');
});

test('materialize: corrupt strategy cell logs warn at deserialize and retains the raw cell', () => {
  const { lines, run } = captureSwallowed();
  const fields = { payload: { kind: 'value', type: 'json' } };
  const corrupt = run(() => materializeStoredRow({ id: '1', payload: '{corrupt-secret' }, fields));
  assert.equal(corrupt.payload, '{corrupt-secret', 'failed deserialize retains the raw stored cell');
  const diag = lines.filter((line) => line.ctx?.phase === 'deserialize');
  assert.equal(diag.length, 1, 'exactly one deserialize diagnostic');
  assert.equal(diag[0].level, 'warn');
  assert.equal(diag[0].ctx.classification, 'unexpected');
  assert.equal(diag[0].ctx.field, 'payload');
  const valid = run(() => materializeStoredRow({ id: '1', payload: '{"a":1}' }, fields));
  assert.deepEqual(valid.payload, { a: 1 }, 'valid cells still deserialize');
  assert.equal(lines.filter((line) => line.ctx?.phase === 'deserialize').length, 1, 'no diagnostic for a valid cell');
});

test('materialize: non-strategy kinds deserialize silently — no diagnostic, raw retained', () => {
  const { lines, run } = captureSwallowed();
  const fields = {
    note: { kind: 'ephemeral' },
    ann: { kind: 'annotatedText' },
  };
  const row = run(() => materializeStoredRow({ id: '1', note: 'raw-ephemeral', ann: 'raw-annotated' }, fields));
  assert.equal(row.note, 'raw-ephemeral');
  assert.equal(row.ann, 'raw-annotated');
  assert.equal(lines.length, 0, 'non-strategy kinds emit nothing, not even at trace');
});

test('projection: stored-computed failure rethrows with the original error as cause', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const projection = createEntityProjection({
      name: 'CauseNote',
      fields: { body: { kind: 'value', type: 'text' } },
      verbs: {
        created: { type: 'CauseNote.created' },
        updated: { type: 'CauseNote.updated' },
        removed: { type: 'CauseNote.removed' },
      },
      storedComputedFields: [['double', { compute: () => { throw new Error('compute-secret'); } }]],
      sideTableStrategyEntries: [],
    });
    const event = {
      type: 'CauseNote.created',
      handle: parseEventType('CauseNote.created'),
      data: { id: 'n1', body: 'hi' },
    };
    assert.throws(
      () => projection.apply(event, db),
      (err) => err.message === 'CauseNote.double computed.stored compute failed'
        && err.cause instanceof Error
        && err.cause.message === 'compute-secret',
    );
  } finally {
    db.close();
  }
});

function countingDb(realDb, preparations) {
  return new Proxy(realDb, {
    get(target, prop) {
      if (prop === 'prepare') {
        return (sql) => {
          preparations.push(sql);
          return target.prepare(sql);
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

const prepareCount = (preparations, sql) => preparations.filter((seen) => seen === sql).length;

test('projection: fixed-shape statements prepare once per db; payload shapes stay uncached; no cross-db leak', () => {
  const projection = createEntityProjection({
    name: 'ReuseNote',
    fields: { body: { kind: 'value', type: 'text' } },
    verbs: {
      created: { type: 'ReuseNote.created' },
      updated: { type: 'ReuseNote.updated' },
      removed: { type: 'ReuseNote.removed' },
    },
    storedComputedFields: [['shout', { compute: (row) => String(row.body ?? '').toUpperCase() }]],
    sideTableStrategyEntries: [],
  });
  const created = (id, body) => ({ handle: parseEventType('ReuseNote.created'), data: { id, body } });
  const updated = (id, body) => ({ handle: parseEventType('ReuseNote.updated'), data: { id, body } });
  const removed = (id) => ({ handle: parseEventType('ReuseNote.removed'), data: { id }, committedAt: '2026-01-01T00:00:00.000Z' });
  const makeDb = () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE ReuseNote (id TEXT PRIMARY KEY, body TEXT, shout TEXT)');
    db.exec(deletedRowAnchorTableDDL());
    const preparations = [];
    return { db, wrapped: countingDb(db, preparations), preparations };
  };
  const INSERT_SQL = 'INSERT INTO ReuseNote ("id", "body", "shout") VALUES (:id, :body, :shout)';
  const SELECT_STAR_SQL = 'SELECT * FROM ReuseNote WHERE id = :id';
  const UPDATE_SQL = 'UPDATE ReuseNote SET "body" = :body, "shout" = :shout WHERE id = :id';
  const DELETE_SQL = 'DELETE FROM ReuseNote WHERE id = ?';
  const first = makeDb();
  const second = makeDb();
  try {
    // Payload-shaped INSERT: prepared fresh for every apply (never cached).
    projection.apply(created('n1', 'hello'), first.wrapped);
    projection.apply(created('n2', 'world'), first.wrapped);
    assert.equal(prepareCount(first.preparations, INSERT_SQL), 2, 'variable INSERT is not cached');
    assert.equal(first.db.prepare('SELECT shout FROM ReuseNote WHERE id = ?').get('n1').shout, JSON.stringify('HELLO'));

    // Stored-computed update: the fixed `SELECT *` read is prepared once across
    // repeated applies, the payload UPDATE fresh each time, and the computed
    // value still derives from the merged row (declared order preserved).
    projection.apply(updated('n1', 'again'), first.wrapped);
    projection.apply(updated('n2', 'two chapters'), first.wrapped);
    assert.equal(prepareCount(first.preparations, SELECT_STAR_SQL), 1, 'fixed SELECT * prepared once');
    assert.equal(prepareCount(first.preparations, UPDATE_SQL), 2, 'variable UPDATE is not cached');
    const updatedRow = first.db.prepare('SELECT body, shout FROM ReuseNote WHERE id = ?').get('n1');
    assert.equal(updatedRow.body, 'again', 'computed recomputes from the updated value');
    assert.equal(updatedRow.shout, JSON.stringify('AGAIN'), 'computed recomputes from the updated value');

    // Fixed DELETE-by-id: prepared once across repeated removes.
    projection.apply(removed('n1'), first.wrapped);
    projection.apply(removed('n2'), first.wrapped);
    assert.equal(prepareCount(first.preparations, DELETE_SQL), 1, 'fixed DELETE prepared once');
    assert.equal(first.db.prepare('SELECT * FROM ReuseNote').all().length, 0, 'rows deleted');

    // Isolation: the SAME projection on a second db prepares its own
    // statements and writes only to that db.
    projection.apply(created('iso1', 'one'), second.wrapped);
    projection.apply(updated('iso1', 'uno'), second.wrapped);
    assert.equal(prepareCount(second.preparations, SELECT_STAR_SQL), 1, 'second db prepares its own SELECT *');
    assert.equal(prepareCount(first.preparations, SELECT_STAR_SQL), 1, 'first db cache untouched');
    assert.equal(second.db.prepare('SELECT shout FROM ReuseNote WHERE id = ?').get('iso1').shout, JSON.stringify('UNO'));
    assert.equal(first.db.prepare('SELECT * FROM ReuseNote WHERE id = ?').get('iso1'), undefined, 'no write leaked to first db');
    projection.apply(removed('iso1'), second.wrapped);
    assert.equal(prepareCount(second.preparations, DELETE_SQL), 1, 'second db prepares its own DELETE');
    assert.equal(prepareCount(first.preparations, DELETE_SQL), 1, 'first db DELETE count unchanged');
    assert.equal(second.db.prepare('SELECT * FROM ReuseNote WHERE id = ?').get('iso1'), undefined);
  } finally {
    first.db.close();
    second.db.close();
  }
});

test('projection: conditional-history PRAGMA-derived shapes prepare once per db', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE CondNote (id TEXT PRIMARY KEY, body TEXT)');
    db.exec('CREATE TABLE CondCreateNote (id TEXT PRIMARY KEY, body TEXT)');
    db.exec(deletedRowAnchorTableDDL());
    const seed = db.prepare('INSERT INTO CondNote (id, body) VALUES (?, ?)');
    seed.run('c1', 'old');
    seed.run('c2', 'old');
    const seedCreate = db.prepare('INSERT INTO CondCreateNote (id, body) VALUES (?, ?)');
    seedCreate.run('d1', 'keep');
    seedCreate.run('d2', 'keep');
    const preparations = [];
    const wrapped = countingDb(db, preparations);

    const history = createConditionalHistoryProjection({
      name: 'CondNote',
      verbs: { updated: { type: 'CondNote.updated' } },
    });
    const applyUpdate = (id) => history.apply(
      { data: { id } },
      wrapped,
      { privateFact: { before: { id, body: 'old' }, after: { id, body: 'new' } } },
    );
    applyUpdate('c1');
    applyUpdate('c2');
    assert.equal(prepareCount(preparations, 'PRAGMA table_info(CondNote)'), 1, 'PRAGMA prepared once');
    assert.equal(
      prepareCount(preparations, 'UPDATE CondNote SET "body" = :after_body WHERE "id" IS :before_id AND "body" IS :before_body'),
      1,
      'schema-derived UPDATE prepared once',
    );
    assert.equal(db.prepare('SELECT body FROM CondNote WHERE id = ?').get('c2').body, 'new');

    const removeProjection = createConditionalCreateHistoryProjection({
      name: 'CondCreateNote',
      verbs: { created: { type: 'CondCreateNote.created' }, removed: { type: 'CondCreateNote.removed' } },
    })[1];
    const applyRemove = (id) => removeProjection.apply(
      { type: 'CondCreateNote.removed', data: { id }, committedAt: '2026-01-01T00:00:00.000Z' },
      wrapped,
      { privateFact: { before: { id, body: 'keep' }, after: null } },
    );
    applyRemove('d1');
    applyRemove('d2');
    assert.equal(prepareCount(preparations, 'PRAGMA table_info(CondCreateNote)'), 1, 'PRAGMA prepared once');
    assert.equal(
      prepareCount(preparations, 'DELETE FROM CondCreateNote WHERE "id" IS :id AND "body" IS :body'),
      1,
      'schema-derived DELETE prepared once',
    );
    assert.equal(db.prepare('SELECT * FROM CondCreateNote').all().length, 0, 'rows deleted');
  } finally {
    db.close();
  }
});
