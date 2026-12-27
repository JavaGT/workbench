// Atomic annotated-text replacement (JavaGT/workbench#484): one action replaces a
// document's text, annotations, ranges and measurements, keeps the document id, and
// keeps stable annotation ids. A refused replacement leaves every row as it was.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import workbench, {
  admin, annotatedText, annotation, deny, entity, everyone, grant, map, measurement, number, read, ref, scope, text, write,
} from '../build/index.mjs';
import {
  executeDDL, executeFrameworkDDL, registerAnnotatedTextContract, registerAnnotatedTextStructuralExtension,
} from '../build/internal.mjs';
import { annotatedTextCreateAction, annotatedTextReplaceAction, exportAnnotatedText } from '../build/annotated-text-public.mjs';
import { materializeText, restoreTextFamily } from '../build/annotated-text-continuous.mjs';
import { createLiveEnvelopeBuilder } from '../build/live-delivery-envelope.mjs';
import { withAuthoringBinding } from './annotated-text-authoring-fixture.mjs';

const WORDS = 'replaceWordsMeasurement';
registerAnnotatedTextContract(WORDS, Object.freeze({ kind: 'measurement' }));
registerAnnotatedTextStructuralExtension(WORDS, Object.freeze({
  version: 1,
  validate({ blockText, payload }) {
    if (!Array.isArray(payload?.onsets)) throw new Error('onsets are required');
    for (const onset of payload.onsets) {
      if (!Number.isSafeInteger(onset.audioStartMs) || onset.audioStartMs < 0 || onset.charEnd > blockText.length) throw new Error('invalid onset');
    }
  },
}));

const who = (id) => ({ type: 'user', id, attributes: {} });
const SCOPE = 'ReplaceProject:p1';
const TABLES = [
  'ReplaceDoc', 'ReplaceDoc_body_state', 'ReplaceDoc_body_annotation', 'ReplaceDoc_body_annotation_speech',
  'ReplaceDoc_body_annotation_codes', 'ReplaceDoc_body_measurement', 'ReplaceDoc_body_range',
  'ReplaceDoc_body_membership', 'ReplaceDoc_body_annotation_protected_target', 'ReplaceDoc_body_retired',
];

function words(audioStartMs) {
  return { version: 2, onsets: [{ charStart: 0, charEnd: 5, audioStartMs }] };
}

/** The import form used by replacements: two annotated ranges and one words measurement. */
function content({ text: body = 'Hello world', speech = 'turn-1', code = 'code-1', audioStartMs = 100 } = {}) {
  return {
    version: 1,
    blocks: [{ text: body, measurements: [{ family: 'words', payload: words(audioStartMs) }] }],
    ranges: [
      { annotationId: speech, family: 'speech', start: 0, end: 5, fields: { speaker: 'SPEAKER_A' } },
      { annotationId: code, family: 'codes', start: 6, end: 11, fields: { code: 'greeting' } },
    ],
  };
}

async function appFor(t, options = {}) {
  const db = new DatabaseSync(':memory:');
  const Project = entity('ReplaceProject', {
    owner: ref('User'),
    grant: [scope(() => everyone()).can(() => grant(read, write, admin))],
  });
  const Document = entity('ReplaceDoc', {
    project: ref(Project),
    owner: ref('User', { role: 'owner' }),
    editors: map(ref('User'), { role: ['editor'] }),
    generation: number(),
    label: text({ optional: true, nullable: true }),
    body: annotatedText({
      project: 'project',
      owner: 'owner',
      annotations: [
        annotation('speech', { fields: { speaker: text({ optional: true, nullable: true }) } }),
        annotation('codes', { fields: { code: text() } }),
      ],
      measurements: [measurement('words', { extension: WORDS })],
    }),
    grant: [scope(() => everyone()).can(async ({ is }) => (await is.owner()) || (await is.editor())
      ? grant(read, write)
      : deny('not a document editor'))],
  });
  executeFrameworkDDL(db);
  db.exec("CREATE TABLE User (id TEXT PRIMARY KEY); INSERT INTO User VALUES ('owner'), ('editor'), ('outsider')");
  executeDDL(Project, db);
  executeDDL(Document, db);
  db.exec("INSERT INTO ReplaceProject (id, owner) VALUES ('p1', 'owner')");
  const app = workbench({ db, entities: [Project, Document], ...options });
  await app.start();
  t.after(async () => { await app.shutdown(); db.close(); });
  return { app, db, Project, Document };
}

async function createDoc(ctx, { id = 'd1', source = content(), generation = 1 } = {}) {
  const result = await ctx.app.dispatch({
    actionId: `create-${id}`,
    principal: who('owner'),
    scope: SCOPE,
    ...annotatedTextCreateAction(ctx.Document, ctx.Document.body, {
      id,
      projectId: 'p1',
      ownerId: 'owner',
      fields: { generation },
      source: { text: source.blocks[0].text, ranges: source.ranges, measurements: source.blocks[0].measurements },
    }),
  });
  assert.equal(result.ok, true, result.failure?.message);
}

let actionCounter = 0;
function replace(ctx, input, actor = 'owner') {
  actionCounter += 1;
  return ctx.app.dispatch({
    actionId: `replace-${actionCounter}`,
    principal: who(actor),
    scope: SCOPE,
    ...annotatedTextReplaceAction(ctx.Document, ctx.Document.body, input),
  });
}

/** Every row that a replacement could touch, as one comparable string. */
function snapshotRows(db) {
  return JSON.stringify({
    tables: Object.fromEntries(TABLES.map((table) => [table, db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()])),
    log: db.prepare('SELECT COUNT(*) AS n FROM _Log').get().n,
  });
}

function stateOf(db) {
  return db.prepare('SELECT structure_version, family_checkpoint FROM ReplaceDoc_body_state WHERE document_id = ?').get('d1');
}

function textOf(db) {
  return materializeText(restoreTextFamily(JSON.parse(stateOf(db).family_checkpoint)));
}

test('timing-only replacement keeps annotation ids and replaces the words measurement in one commit', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  const before = stateOf(ctx.db);

  const result = await replace(ctx, {
    id: 'd1', expected: { generation: 1 }, annotatedText: content({ audioStartMs: 200 }), fields: { generation: 2, label: 'Renamed' },
  });

  assert.equal(result.ok, true, result.failure?.message);
  assert.deepEqual(ctx.db.prepare('SELECT id, family FROM ReplaceDoc_body_annotation ORDER BY id').all().map((row) => ({ ...row })),
    [{ id: 'code-1', family: 'codes' }, { id: 'turn-1', family: 'speech' }]);
  const [measurementRow] = ctx.db.prepare('SELECT family, payload FROM ReplaceDoc_body_measurement WHERE document_id = ?').all('d1');
  assert.equal(measurementRow.family, 'words');
  assert.equal(JSON.parse(measurementRow.payload).onsets[0].audioStartMs, 200);
  assert.deepEqual({ ...ctx.db.prepare('SELECT generation, label FROM ReplaceDoc WHERE id = ?').get('d1') }, { generation: 2, label: 'Renamed' });
  assert.equal(stateOf(ctx.db).structure_version, Number(before.structure_version) + 1, 'revision advances');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM ReplaceDoc_body_retired').get().n, 0, 'document is not retired');
});

test('replacement changes the text and ranges, and the export reads the new content', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);

  const result = await replace(ctx, {
    id: 'd1',
    annotatedText: content({ text: 'Goodbye there', speech: 'turn-1', code: 'code-1' }),
  });

  assert.equal(result.ok, true, result.failure?.message);
  assert.equal(textOf(ctx.db), 'Goodbye there');
  const exported = await exportAnnotatedText({
    app: ctx.app, entity: ctx.Document, field: ctx.Document.body, documentId: 'd1',
    expectedOwningScope: { entity: ctx.Project, id: 'p1' }, principal: who('owner'),
  });
  assert.equal(exported.text, 'Goodbye there');
  assert.deepEqual(exported.annotations.map((annotation) => annotation.id).sort(), ['code-1', 'turn-1']);
});

test('a words payload that fails its validator leaves the old document, measurements and revision intact', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  const before = snapshotRows(ctx.db);

  const result = await replace(ctx, { id: 'd1', annotatedText: content({ audioStartMs: -1 }) });

  assert.equal(result.ok, false);
  assert.equal(snapshotRows(ctx.db), before);
  assert.equal(textOf(ctx.db), 'Hello world');
});

test('a range outside the new text is refused and nothing is written', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  const before = snapshotRows(ctx.db);
  const bad = content();
  bad.ranges[0] = { ...bad.ranges[0], end: 999 };

  const result = await replace(ctx, { id: 'd1', annotatedText: bad });

  assert.equal(result.ok, false);
  assert.equal(snapshotRows(ctx.db), before);
});

test('an annotation id that belongs to another document is refused', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  await createDoc(ctx, { id: 'd2', source: content({ speech: 'turn-2', code: 'code-2' }) });
  const before = snapshotRows(ctx.db);

  const result = await replace(ctx, { id: 'd1', annotatedText: content({ speech: 'turn-2' }) });

  assert.equal(result.ok, false);
  assert.match(result.failure?.message ?? '', /belongs to another document/);
  assert.equal(snapshotRows(ctx.db), before);
});

test('a stale expected value refuses the replacement', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  const before = snapshotRows(ctx.db);

  const result = await replace(ctx, { id: 'd1', expected: { generation: 7 }, annotatedText: content({ audioStartMs: 300 }) });

  assert.equal(result.ok, false);
  assert.match(result.failure?.message ?? '', /stale/);
  assert.equal(snapshotRows(ctx.db), before);
});

test('a plain field that fails validation rolls back the content replacement too', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  const before = snapshotRows(ctx.db);

  const result = await replace(ctx, { id: 'd1', annotatedText: content({ audioStartMs: 300 }), fields: { label: 42 } });

  assert.equal(result.ok, false);
  assert.equal(snapshotRows(ctx.db), before);
});

test('a replacement without a declared project scope is refused', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  const before = snapshotRows(ctx.db);
  const action = annotatedTextReplaceAction(ctx.Document, ctx.Document.body, { id: 'd1', annotatedText: content({ audioStartMs: 300 }) });

  const result = await ctx.app.dispatch({ actionId: 'replace-no-scope', principal: who('owner'), ...action });

  assert.equal(result.ok, false);
  assert.equal(snapshotRows(ctx.db), before);
});

test('an outsider is refused and a document editor is allowed to replace', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  ctx.db.exec("INSERT INTO ReplaceDoc_editors (ReplaceDoc_id, member_id, role) VALUES ('d1', 'editor', 'editor')");
  const before = snapshotRows(ctx.db);

  const outsider = await replace(ctx, { id: 'd1', annotatedText: content({ audioStartMs: 300 }) }, 'outsider');
  assert.equal(outsider.ok, false);
  assert.equal(snapshotRows(ctx.db), before);

  const editor = await replace(ctx, { id: 'd1', annotatedText: content({ audioStartMs: 300 }) }, 'editor');
  assert.equal(editor.ok, true, editor.failure?.message);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM ReplaceDoc_body_measurement').get().n, 1);
});

test('after a replacement, an ordinary text edit on the new content succeeds', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  assert.equal((await replace(ctx, { id: 'd1', annotatedText: content({ text: 'Goodbye there', audioStartMs: 300 }) })).ok, true);

  const active = await withAuthoringBinding({
    db: ctx.db, entity: ctx.Document, Document: ctx.Document, row: ctx.db.prepare('SELECT * FROM ReplaceDoc WHERE id = ?').get('d1'),
    principal: who('owner'), fieldName: 'body', descriptor: ctx.Document.fields.body,
  });
  const edit = await ctx.app.dispatch({
    actionId: 'edit-after-replace',
    principal: who('owner'),
    scope: SCOPE,
    type: 'ReplaceDoc.body.operation',
    payload: {
      version: 9,
      id: 'd1',
      authoring: { version: 1, stream: active.streamToken, lease: active.leaseToken, mutationId: 'edit-after-replace' },
      edit: { kind: 'text.insert', at: { positionToken: active.documentPositionToken, offset: 0, affinity: 'right' }, text: 'A ' },
    },
  });

  assert.equal(edit.ok, true, edit.failure?.message);
  assert.equal(textOf(ctx.db), 'A Goodbye there');
});

test('the admission guard sees each changed annotation during a replacement, and a refusal rolls it back', async (t) => {
  const seen = [];
  let admit = true;
  const ctx = await appFor(t, {
    annotatedTextAdmission: { families: ['speech'], admit: (input) => { seen.push(input); return admit; } },
  });
  await createDoc(ctx);
  seen.length = 0;

  const speakerChanged = content();
  speakerChanged.ranges[0].fields = { speaker: 'SPEAKER_B' };
  assert.equal((await replace(ctx, { id: 'd1', annotatedText: speakerChanged })).ok, true);
  const admitted = seen.find((input) => input.annotationId === 'turn-1');
  assert.ok(admitted, 'the changed speech annotation reached the guard');
  assert.equal(admitted.actionType, 'ReplaceDoc.body.replace');
  assert.equal(admitted.family, 'speech');

  admit = false;
  const before = snapshotRows(ctx.db);
  const speakerRefused = content({ text: 'Goodbye there' });
  speakerRefused.ranges[0].fields = { speaker: 'SPEAKER_C' };
  const guardCallsBefore = seen.length;
  const refusedResult = await replace(ctx, { id: 'd1', annotatedText: speakerRefused });
  assert.ok(seen.length > guardCallsBefore, 'the guard was consulted for the refused replacement');
  assert.equal(refusedResult.ok, false);
  assert.equal(snapshotRows(ctx.db), before);
  assert.equal(textOf(ctx.db), 'Hello world');
});

test('the replacement is committed as one replaced event that tells live clients to take a new snapshot', async (t) => {
  const ctx = await appFor(t);
  await createDoc(ctx);
  assert.equal((await replace(ctx, { id: 'd1', annotatedText: content({ audioStartMs: 300 }) })).ok, true);

  const logged = ctx.db.prepare("SELECT * FROM _Log WHERE eventType = 'ReplaceDoc.body.replaced' ORDER BY seq DESC LIMIT 1").get();
  assert.ok(logged, 'replaced event is in the committed log');
  const envelopes = createLiveEnvelopeBuilder().buildEnvelope({
    entity: ctx.app.entities.get('ReplaceDoc'),
    event: { type: logged.eventType, scope: logged.scope, seq: logged.seq, committedAt: logged.committedAt, actionId: logged.actionId, data: JSON.parse(logged.eventData) },
    principal: who('owner'),
    row: ctx.db.prepare('SELECT * FROM ReplaceDoc WHERE id = ?').get('d1'),
    scope: 'ReplaceDoc:d1',
  });
  assert.deepEqual(envelopes, [{ type: 'resync', entity: 'ReplaceDoc', id: 'd1', seq: logged.seq, reason: 'annotated-text-snapshot-required' }]);
});
