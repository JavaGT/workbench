// Compound v9 edits: several single edits admitted sequentially against the
// evolving in-memory document and committed as one transaction. A failure
// at any step leaves zero log rows and zero projected changes.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import workbench, {
  annotatedText, annotation, entity, everyone, executeDDL, executeFrameworkDDL,
  grant, read, ref, scope, text, write,
} from '../build/internal.mjs';
import { defineSqliteSchema } from '../build/server.mjs';
import {
  materializeText, projectEndpointToOffset, restoreTextFamilySerialized,
} from '../build/annotated-text-continuous.mjs';
import { annotationRangeRows } from '../build/annotated-text-storage.mjs';
import { withAuthoringBinding } from './annotated-text-authoring-fixture.mjs';

const SCOPE = 'Project:p1';
const ALICE = { type: 'user', id: 'alice', attributes: {} };
const PREFIX = 'CompoundDoc_body';

const schema = defineSqliteSchema({
  name: 'annotated-text-compound',
  tables: [],
  externalTables: [
    { name: 'Project', columns: ['id'] },
    { name: 'SpeakerProfile', columns: ['id'] },
  ],
});

function declaration() {
  const Project = entity('Project', {
    owner: ref('User'),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  const SpeakerProfile = entity('SpeakerProfile', {
    name: text(),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  const Document = entity('CompoundDoc', {
    project: ref('Project'),
    owner: ref('User'),
    body: annotatedText({
      project: 'project',
      owner: 'owner',
      annotations: [
        annotation('speakers', { appliesTo: 'text-range', cardinality: 'many', fields: { speaker: ref('SpeakerProfile') }, empty: 'delete' }),
      ],
    }).can(() => grant(read, write)),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  return { Project, SpeakerProfile, Document };
}

async function setup({ admit } = {}) {
  const db = new DatabaseSync(':memory:');
  const { Project, SpeakerProfile, Document } = declaration();
  executeFrameworkDDL(db);
  db.exec('CREATE TABLE User (id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO User (id) VALUES ('alice')");
  executeDDL(Project, db);
  db.exec("INSERT INTO Project (id, owner) VALUES ('p1', 'alice')");
  executeDDL(SpeakerProfile, db);
  db.exec("INSERT INTO SpeakerProfile (id, name) VALUES ('sp1', 'Ada'), ('sp2', 'Grace')");
  executeDDL(Document, db);
  const app = workbench({
    db,
    schema,
    entities: [Document],
    annotatedTextAdmission: admit ? { families: ['speakers'], admit } : undefined,
  });
  await app.start();
  const created = await app.dispatch({
    actionId: 'create', type: 'CompoundDoc.create', principal: ALICE,
    payload: { id: 'd1', project: 'p1', owner: 'alice', body: { version: 1, blocks: [{ text: 'hello world' }] } },
  });
  assert.equal(created.ok, true, created.failure?.message);
  const document = app.entities.get('CompoundDoc');
  const binding = () => {
    const row = db.prepare('SELECT * FROM CompoundDoc WHERE id = ?').get('d1');
    return withAuthoringBinding({
      db, entity: document, Document: document, row,
      principal: ALICE, fieldName: 'body', descriptor: document.fields.body,
    });
  };
  const authoring = (bind, mutationId) => ({ version: 1, stream: bind.streamToken, lease: bind.leaseToken, mutationId });
  function tokenizeFirst(edit, token) {
    if (!edit) return edit;
    return {
      ...edit,
      ...(edit.kind === 'text.insert' || edit.kind === 'annotation.paste'
        ? { at: { positionToken: token, offset: edit.at.offset, affinity: edit.at.affinity } }
        : edit.from
          ? {
              from: { positionToken: token, offset: edit.from.offset, affinity: edit.from.affinity },
              to: { positionToken: token, offset: edit.to.offset, affinity: edit.to.affinity },
            }
          : {}),
    };
  }
  async function dispatchEdit(actionId, edit) {
    const bind = await binding();
    return app.dispatch({
      actionId, principal: ALICE, scope: SCOPE, type: 'CompoundDoc.body.operation',
      payload: { version: 9, id: 'd1', authoring: authoring(bind, actionId), edit: tokenizeFirst(edit, bind.documentPositionToken) },
    });
  }
  async function dispatchCompound(actionId, edits) {
    const bind = await binding();
    const tokenized = edits.length > 0 ? tokenizeFirst(edits[0], bind.documentPositionToken) : undefined;
    return app.dispatch({
      actionId, principal: ALICE, scope: SCOPE, type: 'CompoundDoc.body.operation',
      payload: {
        version: 9, id: 'd1', authoring: authoring(bind, actionId),
        edit: { kind: 'compound', edits: edits.length > 0 ? [tokenized, ...edits.slice(1)] : [] },
      },
    });
  }
  return { db, app, dispatchEdit, dispatchCompound, binding, authoring };
}

function seedSpeaker(ctx, actionId) {
  return ctx.dispatchEdit(actionId, {
    kind: 'annotation.apply',
    annotation: { id: 's1', family: 'speakers', fields: { speaker: 'sp1' } },
    from: { offset: 0, affinity: 'left' },
    to: { offset: 11, affinity: 'right' },
  });
}

function documentState(db) {
  const state = db.prepare(`SELECT structure_version, family_checkpoint FROM ${PREFIX}_state WHERE document_id = 'd1'`).get();
  const family = restoreTextFamilySerialized(state.family_checkpoint);
  const ranges = annotationRangeRows(db, PREFIX, 'd1').map((row) => ({
    annotationId: row.annotation_id,
    start: projectEndpointToOffset(family, JSON.parse(row.start_point)),
    end: projectEndpointToOffset(family, JSON.parse(row.end_point)),
  }));
  const speakers = db.prepare(`SELECT annotation_id, speaker FROM ${PREFIX}_annotation_speakers ORDER BY annotation_id`).all();
  const logCount = db.prepare("SELECT COUNT(*) AS n FROM _Log WHERE scope = ?").get(SCOPE).n;
  return { text: materializeText(family), ranges, speakers, logCount };
}

const splitEdits = () => ([
  {
    kind: 'annotation.update',
    annotationId: 's1',
    fields: { speaker: 'sp2' },
    from: { offset: 0, affinity: 'left' },
    to: { offset: 5, affinity: 'right' },
  },
  {
    kind: 'annotation.apply',
    annotation: { id: 's2', family: 'speakers', fields: { speaker: 'sp1' } },
    from: { offset: 6, affinity: 'left' },
    to: { offset: 11, affinity: 'left' },
  },
  {
    kind: 'text.replace',
    from: { offset: 5, affinity: 'left' },
    to: { offset: 6, affinity: 'right' },
    text: '\n',
  },
]);

test('compound split commits update+apply+replace atomically as one action', async (t) => {
  const ctx = await setup();
  t.after(async () => { await ctx.app.shutdown(); ctx.db.close(); });
  assert.equal((await seedSpeaker(ctx, 'seed-s1')).ok, true);
  const before = documentState(ctx.db);

  const result = await ctx.dispatchCompound('compound-split', splitEdits());
  assert.equal(result.ok, true, result.failure?.message);

  const after = documentState(ctx.db);
  assert.equal(after.text, 'hello\nworld');
  assert.deepEqual(after.speakers.map((row) => ({ annotation_id: row.annotation_id, speaker: row.speaker })), [
    { annotation_id: 's1', speaker: 'sp2' },
    { annotation_id: 's2', speaker: 'sp1' },
  ]);
  assert.deepEqual(after.ranges, [
    { annotationId: 's1', start: 0, end: 5 },
    { annotationId: 's2', start: 6, end: 11 },
  ]);
  assert.equal(after.logCount - before.logCount, 3, 'one operated event per step, one action');
});

test('compound split works when other annotations follow the updated one in DB order', async (t) => {
  const ctx = await setup();
  t.after(async () => { await ctx.app.shutdown(); ctx.db.close(); });
  assert.equal((await seedSpeaker(ctx, 'seed-s1')).ok, true);
  // An unrelated annotation whose id sorts after s1: planners move the
  // updated s1 range last, projection reads ranges in annotation-id order.
  assert.equal((await ctx.dispatchEdit('seed-s9', {
    kind: 'annotation.apply',
    annotation: { id: 's9', family: 'speakers', fields: { speaker: 'sp2' } },
    from: { offset: 0, affinity: 'left' },
    to: { offset: 5, affinity: 'right' },
  })).ok, true);

  const result = await ctx.dispatchCompound('compound-split-order', splitEdits());
  assert.equal(result.ok, true, result.failure?.message);
  const after = documentState(ctx.db);
  assert.equal(after.text, 'hello\nworld');
  assert.deepEqual(after.ranges.map((range) => range.annotationId), ['s1', 's2', 's9']);
});

test('a failing later step rolls back the whole compound', async (t) => {
  const ctx = await setup();
  t.after(async () => { await ctx.app.shutdown(); ctx.db.close(); });
  assert.equal((await seedSpeaker(ctx, 'seed-s1')).ok, true);
  const before = documentState(ctx.db);

  const edits = splitEdits();
  edits[1] = {
    ...edits[1],
    from: { offset: 50, affinity: 'left' },
    to: { offset: 60, affinity: 'left' },
  };
  const result = await ctx.dispatchCompound('compound-bad-apply', edits);
  assert.equal(result.ok, false);

  const after = documentState(ctx.db);
  assert.deepEqual(after, before);
});

test('an admission refusal on a later step rolls back every step', async (t) => {
  const ctx = await setup({
    admit: (change) => change.annotationId !== 's2',
  });
  t.after(async () => { await ctx.app.shutdown(); ctx.db.close(); });
  assert.equal((await seedSpeaker(ctx, 'seed-s1')).ok, true);
  const before = documentState(ctx.db);

  const result = await ctx.dispatchCompound('compound-refused', splitEdits());
  assert.equal(result.ok, false);
  assert.deepEqual(documentState(ctx.db), before);
});

test('compound retry with the same actionId dedupes without new log rows', async (t) => {
  const ctx = await setup();
  t.after(async () => { await ctx.app.shutdown(); ctx.db.close(); });
  assert.equal((await seedSpeaker(ctx, 'seed-s1')).ok, true);

  // Dedupe is by canonical payload: an identical retry payload (same
  // authoring binding) returns the committed receipt without new log rows.
  const bind = await ctx.binding();
  const edits = splitEdits();
  const payload = {
    version: 9, id: 'd1', authoring: ctx.authoring(bind, 'compound-retry'),
    edit: {
      kind: 'compound',
      edits: [
        {
          ...edits[0],
          from: { positionToken: bind.documentPositionToken, offset: edits[0].from.offset, affinity: edits[0].from.affinity },
          to: { positionToken: bind.documentPositionToken, offset: edits[0].to.offset, affinity: edits[0].to.affinity },
        },
        ...edits.slice(1),
      ],
    },
  };
  const request = { actionId: 'compound-retry', principal: ALICE, scope: SCOPE, type: 'CompoundDoc.body.operation', payload };
  const firstRetry = await ctx.app.dispatch(request);
  assert.equal(firstRetry.ok, true, firstRetry.failure?.message);
  const afterRetryFirst = documentState(ctx.db);
  const retry = await ctx.app.dispatch(request);
  assert.equal(retry.ok, true, retry.failure?.message);
  assert.deepEqual(documentState(ctx.db), afterRetryFirst);
  assert.equal(documentState(ctx.db).logCount, afterRetryFirst.logCount);
});

test('compound bounds fail closed: empty, nested, and oversized step lists', async (t) => {
  const ctx = await setup();
  t.after(async () => { await ctx.app.shutdown(); ctx.db.close(); });
  assert.equal((await seedSpeaker(ctx, 'seed-s1')).ok, true);
  const before = documentState(ctx.db);

  const bind = await ctx.dispatchCompound('compound-empty', []);
  assert.equal(bind.ok, false);
  const nested = await ctx.dispatchCompound('compound-nested', [
    { kind: 'annotation.remove', annotationId: 's1' },
    { kind: 'compound', edits: [{ kind: 'annotation.remove', annotationId: 's1' }] },
  ]);
  assert.equal(nested.ok, false);
  const oversized = await ctx.dispatchCompound(
    'compound-oversized',
    Array.from({ length: 2049 }, () => ({ kind: 'annotation.remove', annotationId: 's1' })),
  );
  assert.equal(oversized.ok, false);
  assert.deepEqual(documentState(ctx.db), before);
});
