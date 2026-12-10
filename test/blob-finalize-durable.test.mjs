// Wave 5 — blob finalize as a durable, cursor-backed post-commit consumer.
// Mirrors durable-effects.test.mjs's proof shape for the same _ConsumerCursor
// pattern, applied to blob-lifecycle.mjs's finalize seam (blob-lifecycle.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { text, ref, blob, scope, grant, read, write, subscribe, principal } from '../build/index.mjs';
import workbench, { entity } from '../build/internal.mjs';
import { createBlobLifecycle } from '../build/blob-lifecycle.mjs';
import { createBlobStore } from '../build/blob-store.mjs';
import { generateDDL, generateFrameworkDDL, executeFrameworkDDL } from '../build/ddl.mjs';
import { declaredBlobField } from '../build/server.mjs';
import { createLog, setAmbientLog } from '../build/log.mjs';

function photoNote() {
  return entity('Note', {
    body: text(),
    photo: blob(),
    owner: ref('User', { role: 'owner', readonly: true }),
    grant: () => [
      scope(({ is }) => is.owner()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write, subscribe) : grant(read)),
    ],
  });
}

function tmpRoot() {
  return mkdtempSync(path.join(tmpdir(), 'express-blobfinal-'));
}

async function harness(t, options = {}) {
  const db = new DatabaseSync(':memory:');
  const root = tmpRoot();
  const app = workbench({ db, blobs: { root }, entities: [photoNote()], ...options });
  app.mount('/notes', app.entity('Note'));
  await app.ddl();
  app.listen(0, { principalOf: () => ({ id: 'u1' }) });
  await app.ready;
  t.after(async () => {
    await app.shutdown();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { app, db, root };
}

test('blob finalize consumer advances a per-scope _ConsumerCursor after finalizing', async (t) => {
  const { app, db } = await harness(t);
  const { id: blobId } = app.blobs.upload({ bytes: Buffer.from('photo-bytes'), mime: 'image/png' });

  const res = await app.dispatch({
    actionId: randomUUID(),
    type: 'Note.create',
    payload: { id: 'n1', body: 'hi', photo: blobId },
    principal: principal({ type: 'user', id: 'u1' }),
  });
  assert.equal(res.ok, true);

  const scopeKey = res.events[0].scope;
  assert.equal(app.blobs.stat(blobId).status, 'adopted');
  const cursor = db.prepare(
    'SELECT consumer, scope, lastSeq FROM _ConsumerCursor WHERE consumer = :c AND scope = :s',
  ).get({ c: 'blob.finalize', s: scopeKey });
  assert.equal(cursor.consumer, 'blob.finalize');
  assert.equal(cursor.lastSeq, 1);
});

test('an unengaged blob seam creates no durable consumer state', async (t) => {
  const db = new DatabaseSync(':memory:');
  const app = workbench({ db, entities: [entity('Plain', {
    title: text(),
    grant: () => grant(read, write, subscribe),
  })] });
  app.mount('/plain', app.entity('Plain'));
  await app.ddl();
  app.listen(0);
  t.after(async () => { await app.shutdown(); db.close(); });
  await app.ready;

  await app.dispatch({
    actionId: randomUUID(),
    type: 'Plain.create',
    payload: { id: 'p1', title: 'no blobs here' },
    principal: principal({ type: 'user', id: 'u1' }),
  });

  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM _ConsumerCursor WHERE consumer = ?').get('blob.finalize').n,
    0,
    'no blobs configured -> the blob.finalize seam never engages, so it leaves no cursor row',
  );
});

test('reconcileBlobFinalize finalizes a missed blob from _Log and is idempotent', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);
  const Note = photoNote();
  for (const sql of generateDDL(Note)) db.exec(sql);
  const root = tmpRoot();
  const store = createBlobStore({ root, db });

  const { id: blobId } = store.upload({ bytes: Buffer.from('recovered-photo'), mime: 'image/png' });
  db.exec('BEGIN IMMEDIATE');
  store.adopt(db, blobId);
  db.exec('COMMIT');
  assert.equal(store.stat(blobId).status, 'adopted');
  assert.ok(!existsSync(store._pathFor(blobId)), 'not yet finalized — simulating a crash between commit and the post-commit consumer');

  const scopeKey = 'Note:n-recover';
  Note.projection.apply(
    { type: 'Note.created', scope: scopeKey, data: { id: 'n-recover', body: 'x', photo: blobId } },
    db,
  );
  db.prepare('INSERT INTO _Log (scope, seq, eventType, eventData, actionId, committedAt) VALUES (?, ?, ?, ?, ?, ?)').run(
    scopeKey, 1, 'Note.created', JSON.stringify({ id: 'n-recover', body: 'x', photo: blobId }), 'create-note-recover', '2026-01-01T00:00:00.000Z',
  );

  const { reconcileBlobFinalize } = createBlobLifecycle({ blobs: store, entities: new Map([[Note.name, Note]]) });

  assert.deepEqual(await reconcileBlobFinalize(db), { finalized: 1 });
  assert.ok(existsSync(store._pathFor(blobId)), 'the missed finalize ran during recovery');
  assert.equal(
    db.prepare('SELECT lastSeq FROM _ConsumerCursor WHERE consumer = ? AND scope = ?').get('blob.finalize', scopeKey).lastSeq,
    1,
  );

  assert.deepEqual(await reconcileBlobFinalize(db), { finalized: 0 }, 're-running recovery is a no-op once the cursor is caught up');
  rmSync(root, { recursive: true, force: true });
  db.close();
});

// finalize() is a filesystem rename — it cannot be rolled back by the SQL
// transaction wrapping the cursor write, so it is deliberately at-least-once,
// not exactly-once: a blocked cursor write can leave the byte-level finalize
// already done while the durable checkpoint stays behind. That is safe only
// because finalize() is idempotent (blob-store.mjs), so the recovery sweep's
// replay of the same id is always a no-op. This test pins that contract down
// rather than asserting a stronger atomicity the implementation can't give.
test('a blocked cursor write leaves the checkpoint behind, but the idempotent finalize still converges on reconcile', async () => {
  const db = new DatabaseSync(':memory:');
  executeFrameworkDDL(db);
  const root = tmpRoot();
  const store = createBlobStore({ root, db });
  const Note = photoNote();
  for (const sql of generateDDL(Note)) db.exec(sql);

  const { id: blobId } = store.upload({ bytes: Buffer.from('atomic-photo'), mime: 'image/png' });
  db.exec('BEGIN IMMEDIATE');
  store.adopt(db, blobId);
  db.exec('COMMIT');

  const { blobFinalizeConsumer } = createBlobLifecycle({ blobs: store, entities: new Map([[Note.name, Note]]) });

  db.exec(`
    CREATE TRIGGER fail_blob_cursor
    BEFORE INSERT ON _ConsumerCursor
    BEGIN
      SELECT RAISE(ABORT, 'cursor blocked');
    END
  `);

  const event = { type: 'Note.created', scope: 'Note:n-atomic', seq: 1, data: { id: 'n-atomic', body: 'x', photo: blobId } };
  await blobFinalizeConsumer([event], { db });

  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM _ConsumerCursor WHERE consumer = ?').get('blob.finalize').n,
    0,
    'the checkpoint did not advance — the scope still reads as behind',
  );

  db.exec('DROP TRIGGER fail_blob_cursor');
  const { reconcileBlobFinalize } = createBlobLifecycle({ blobs: store, entities: new Map([[Note.name, Note]]) });
  db.prepare('INSERT INTO _Log (scope, seq, eventType, eventData, actionId, committedAt) VALUES (?, ?, ?, ?, ?, ?)').run(
    'Note:n-atomic', 1, 'Note.created', JSON.stringify(event.data), 'create-note-atomic', '2026-01-01T00:00:00.000Z',
  );
  await reconcileBlobFinalize(db);
  assert.ok(existsSync(store._pathFor(blobId)), 'the recovery sweep converges the checkpoint (a no-op re-finalize is safe)');
  assert.equal(
    db.prepare('SELECT lastSeq FROM _ConsumerCursor WHERE consumer = ? AND scope = ?').get('blob.finalize', 'Note:n-atomic').lastSeq,
    1,
  );
  rmSync(root, { recursive: true, force: true });
  db.close();
});

// Regression: a scope's cursor must not be advanced past an earlier failed
// event by a LATER same-scope event that succeeds in the same batch — that
// would permanently hide the earlier miss from every future reconcile sweep
// (lastSeq only ever advances). Selectively blocks only the FIRST event's
// cursor write (via a WHEN clause on the trigger) so the second, later event
// in the same scope would otherwise succeed and mask the first.
test('a same-scope event that fails does not get silently covered by a later same-scope success', async () => {
  const db = new DatabaseSync(':memory:');
  executeFrameworkDDL(db);
  const root = tmpRoot();
  const store = createBlobStore({ root, db });
  const Note = photoNote();
  for (const sql of generateDDL(Note)) db.exec(sql);

  const { id: blobA } = store.upload({ bytes: Buffer.from('photo-a'), mime: 'image/png' });
  const { id: blobB } = store.upload({ bytes: Buffer.from('photo-b'), mime: 'image/png' });
  db.exec('BEGIN IMMEDIATE');
  store.adopt(db, blobA);
  store.adopt(db, blobB);
  db.exec('COMMIT');

  db.exec(`
    CREATE TRIGGER block_first_cursor_write
    BEFORE INSERT ON _ConsumerCursor
    WHEN NEW.lastSeq = 1
    BEGIN
      SELECT RAISE(ABORT, 'first cursor write blocked');
    END
  `);

  const { blobFinalizeConsumer } = createBlobLifecycle({ blobs: store, entities: new Map([[Note.name, Note]]) });
  const events = [
    { type: 'Note.created', scope: 'Note:n-mono', seq: 1, data: { id: 'n-mono', body: 'x', photo: blobA } },
    { type: 'Note.updated', scope: 'Note:n-mono', seq: 2, data: { id: 'n-mono', body: 'y', photo: blobB } },
  ];
  await blobFinalizeConsumer(events, { db });

  assert.equal(
    db.prepare('SELECT lastSeq FROM _ConsumerCursor WHERE consumer = ? AND scope = ?').get('blob.finalize', 'Note:n-mono'),
    undefined,
    'the scope must still read as behind at seq 1, not skip ahead to the seq-2 event that would have succeeded',
  );
  assert.ok(!existsSync(store._pathFor(blobB)), 'the second event must not be processed once its scope is blocked — reconcile owns the replay, in order');

  db.exec('DROP TRIGGER block_first_cursor_write');
  db.prepare('INSERT INTO _Log (scope, seq, eventType, eventData, actionId, committedAt) VALUES (?, ?, ?, ?, ?, ?)').run(
    'Note:n-mono', 1, 'Note.created', JSON.stringify(events[0].data), 'create-note-mono', '2026-01-01T00:00:00.000Z',
  );
  db.prepare('INSERT INTO _Log (scope, seq, eventType, eventData, actionId, committedAt) VALUES (?, ?, ?, ?, ?, ?)').run(
    'Note:n-mono', 2, 'Note.updated', JSON.stringify(events[1].data), 'update-note-mono', '2026-01-01T00:00:01.000Z',
  );
  const { reconcileBlobFinalize } = createBlobLifecycle({ blobs: store, entities: new Map([[Note.name, Note]]) });
  await reconcileBlobFinalize(db);

  assert.ok(existsSync(store._pathFor(blobA)), 'reconcile finalizes the earlier missed event');
  assert.ok(existsSync(store._pathFor(blobB)), 'reconcile finalizes the later event too, in order');
  assert.equal(
    db.prepare('SELECT lastSeq FROM _ConsumerCursor WHERE consumer = ? AND scope = ?').get('blob.finalize', 'Note:n-mono').lastSeq,
    2,
  );
  rmSync(root, { recursive: true, force: true });
  db.close();
});

test('app.ready runs blob finalize recovery sweep before serving', async (t) => {
  const db = new DatabaseSync(':memory:');
  const root = tmpRoot();
  const Note = photoNote();
  const store = createBlobStore({ root, db });
  for (const sql of generateFrameworkDDL()) db.exec(sql);
  for (const sql of generateDDL(Note)) db.exec(sql);

  const { id: blobId } = store.upload({ bytes: Buffer.from('boot-recovered-photo'), mime: 'image/png' });
  db.exec('BEGIN IMMEDIATE');
  store.adopt(db, blobId);
  db.exec('COMMIT');
  const scopeKey = 'Note:n-boot';
  Note.projection.apply(
    { type: 'Note.created', scope: scopeKey, data: { id: 'n-boot', body: 'x', photo: blobId } },
    db,
  );
  db.prepare('INSERT INTO _Log (scope, seq, eventType, eventData, actionId, committedAt) VALUES (?, ?, ?, ?, ?, ?)').run(
    scopeKey, 1, 'Note.created', JSON.stringify({ id: 'n-boot', body: 'x', photo: blobId }), 'create-note-boot', '2026-01-01T00:00:00.000Z',
  );

  const app = workbench({ db, blobs: { root }, entities: [photoNote()] });
  app.mount('/notes', app.entity('Note'));
  app.listen(0);
  t.after(async () => { await app.shutdown(); db.close(); rmSync(root, { recursive: true, force: true }); });

  await app.ready;

  assert.ok(existsSync(store._pathFor(blobId)), 'the pre-existing crashed commit was finalized by the boot recovery sweep');
});

// S6/A3 — the finalize consumer resolves ids over the compiled census. An
// action-level declaration on a NON-entity table stays owned by the
// pending-blob pipeline (which finalizes it with digest verification) — the
// framework consumer touches only the census's entity-derived references, so
// behavior on the existing blob tables is unchanged.
test('finalize over the census: entity references are resolved, action-declared non-entity references are not', async () => {
  const db = new DatabaseSync(':memory:');
  executeFrameworkDDL(db);
  const root = tmpRoot();
  const store = createBlobStore({ root, db });
  const Note = photoNote();
  for (const sql of generateDDL(Note)) db.exec(sql);

  const lifecycle = createBlobLifecycle({
    blobs: store,
    entities: new Map([[Note.name, Note]]),
    declaredBlobFields: [
      declaredBlobField({ actionName: 'File.upload', field: 'blob', resourceField: 'id', owningResource: 'File', erasureCategory: 'deletable' }),
    ],
  });
  assert.deepEqual(
    lifecycle.census.references.map((r) => `${r.table}.${r.column}`),
    ['File.blob', 'Note.photo'],
    'the census carries both entity and action-level references',
  );
  assert.deepEqual(
    lifecycle.census.entityReferences.map((r) => `${r.table}.${r.column}`),
    ['Note.photo'],
    'only the entity blob field is entity-derived',
  );

  const { id: noteBlob } = store.upload({ bytes: Buffer.from('note-photo') });
  const { id: fileBlob } = store.upload({ bytes: Buffer.from('file-bytes') });
  db.exec('BEGIN IMMEDIATE');
  store.adopt(db, noteBlob);
  store.adopt(db, fileBlob);
  db.exec('COMMIT');

  await lifecycle.blobFinalizeConsumer([
    { type: 'Note.created', data: { id: 'n1', photo: noteBlob } },
    { type: 'File.uploaded', data: { id: 'f1', blob: fileBlob } },
  ]);

  assert.ok(existsSync(store._pathFor(noteBlob)), 'the entity blob field was finalized over the census');
  assert.ok(!existsSync(store._pathFor(fileBlob)), 'the action-declared reference on a non-entity table is left to the pending-blob pipeline');
  rmSync(root, { recursive: true, force: true });
  db.close();
});

test('uncursored finalize failure warns instead of being swallowed', async () => {
  const db = new DatabaseSync(':memory:');
  executeFrameworkDDL(db);
  const root = tmpRoot();
  const store = createBlobStore({ root, db });
  const Note = photoNote();
  for (const sql of generateDDL(Note)) db.exec(sql);
  const { id: blobId } = store.upload({ bytes: Buffer.from('uncursored'), mime: 'image/png' });

  const throwingStore = {
    finalize() { throw new Error('rename failed'); },
  };
  const { blobFinalizeConsumer } = createBlobLifecycle({
    blobs: throwingStore,
    entities: new Map([[Note.name, Note]]),
  });
  const warnings = [];
  setAmbientLog(createLog({
    level: 'warn',
    format: 'json',
    output: (...args) => warnings.push(args.join(' ')),
  }));
  try {
    // No seq on the event -> uncursored best-effort branch.
    await blobFinalizeConsumer([{ type: 'Note.created', data: { id: 'n1', photo: blobId } }]);
  } finally {
    setAmbientLog(null);
  }
  assert.ok(
    warnings.some((line) => line.includes('blob finalize consumer failed')),
    `expected finalize failure warning, got: ${JSON.stringify(warnings)}`,
  );
  rmSync(root, { recursive: true, force: true });
  db.close();
});
