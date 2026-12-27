// Geometry anchors for annotated-text (#479): media time ranges, media moments and
// PDF page regions. Every write goes through the region.edit action pipeline.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import workbench, {
  admin, annotatedText, annotation, deny, durableHistory, entity, everyone, executeDDL, executeFrameworkDDL,
  grant, read, ref, scope, write,
} from '../build/internal.mjs';
import { defineSqliteSchema } from '../build/server.mjs';
import { importTextToFamily, serializeCompactTextFamilyCheckpoint } from '../build/annotated-text-continuous.mjs';
import { annotatedTextOperation } from '../build/annotated-text-region-operation.mjs';
import { loadGeometryAnchors } from '../build/annotated-text-anchor-store.mjs';
import { loadAnnotationImages } from '../build/annotated-text-storage.mjs';
import { exportAnnotatedText } from '../build/annotated-text-public.mjs';
import { annotatedTextCreateAction } from '../build/annotated-text-action.mjs';
import { readAnnotatedTextForRecipient } from '../build/annotated-text-snapshot.mjs';

const ACTOR = 'a'.repeat(32);
const PREFIX = 'MediaDoc_body';
const DECLARATIONS = [
  { annotationName: 'clip', fields: {} },
  { annotationName: 'mark', fields: {} },
  { annotationName: 'pdfRegion', fields: {} },
  { annotationName: 'both', fields: {} },
  { annotationName: 'note', fields: {} },
];

const schema = defineSqliteSchema({
  name: 'annotated-text-anchors',
  tables: [],
  externalTables: [{ name: 'Project', columns: ['id'] }],
});

function mediaEntity() {
  return entity('MediaDoc', {
    project: ref('Project'),
    owner: ref('User', { role: 'owner' }),
    body: annotatedText({
      project: 'project',
      owner: 'owner',
      annotations: [
        annotation('clip', { appliesTo: 'time-range', fields: {} }),
        annotation('mark', { appliesTo: 'time-moment', fields: {} }),
        annotation('pdfRegion', { appliesTo: 'page-region', fields: {} }),
        annotation('both', { appliesTo: ['time-range', 'page-region'], fields: {} }),
        annotation('note', { fields: {} }),
      ],
    }).can(async ({ is }) => ((await is.owner()) ? grant(read, write) : deny('only the document owner may write'))),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
}

// A document with NO text. Its continuous text family is empty, so geometry anchors are its only content.
async function setup({ admit = () => true } = {}) {
  const db = new DatabaseSync(':memory:');
  const Project = entity('Project', {
    owner: ref('User', { role: 'owner' }),
    grant: [scope(() => everyone()).can(async ({ is }) => ((await is.owner()) ? grant(read, write, admin) : deny('not project owner')))],
  });
  executeFrameworkDDL(db);
  db.exec('CREATE TABLE User (id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO User (id) VALUES ('u1'), ('u2')");
  executeDDL(Project, db);
  db.exec("INSERT INTO Project (id, owner) VALUES ('p1', 'u1')");
  const Doc = mediaEntity();
  executeDDL(Doc, db);
  db.exec("INSERT INTO MediaDoc (id, project, owner) VALUES ('doc-1', 'p1', 'u1')");
  db.prepare(`INSERT INTO ${PREFIX}_state (document_id, structure_version, family_checkpoint) VALUES (?, ?, ?)`)
    .run('doc-1', 1, serializeCompactTextFamilyCheckpoint(importTextToFamily('doc-1', ACTOR, '')));
  const region = annotatedTextOperation(Doc, { fieldName: 'body' });
  const app = workbench({
    db,
    schema,
    entities: [Project, Doc],
    history: durableHistory({ authorize: () => true, actions: {} }),
    annotatedTextAdmission: { families: ['clip', 'mark', 'pdfRegion', 'both'], admit },
    actions: [{
      type: 'media.apply',
      authorize: () => true,
      history: { cursor: 'eligible' },
      operations: [region],
      handler: ({ payload }) => {
        const descriptor = region.region.build(db, { id: payload.id, from: 0, to: 0, replacement: '', transitions: payload.transitions });
        return { events: [], annotatedText: [region.region(descriptor)], applicationTransition: { before: null, after: { documentId: payload.id } } };
      },
    }],
  });
  await app.start();
  return { db, app, region, Doc, Project };
}

let actionSeq = 0;
function dispatchTransitions(app, transitions, principal = 'u1') {
  actionSeq += 1;
  return app.dispatch({
    actionId: `media-${actionSeq}`,
    type: 'media.apply',
    scope: 'Project:p1',
    payload: { id: 'doc-1', transitions },
    principal: { type: 'user', id: principal, attributes: {} },
  });
}

function createTransition(id, family, anchor) {
  return { kind: 'create', annotation: { id, family, fields: {}, protectedTargetIds: [] }, ranges: [], anchor };
}

function storedImage(db, id) {
  return loadAnnotationImages(db, { prefix: PREFIX, documentId: 'doc-1', declarations: DECLARATIONS }).find((image) => image.id === id);
}

test('declaration: appliesTo is a sorted list of anchor kinds, text-range by default', () => {
  assert.deepEqual(annotation('x', { appliesTo: ['time-range', 'page-region'] }).appliesTo, ['page-region', 'time-range']);
  assert.deepEqual(annotation('x', { appliesTo: 'time-moment' }).appliesTo, ['time-moment']);
  assert.deepEqual(annotation('x').appliesTo, ['text-range']);
  assert.throws(() => annotation('x', { appliesTo: [] }), /appliesTo must be one or more of/);
  assert.throws(() => annotation('x', { appliesTo: ['time-range', 'time-range'] }), /appliesTo must be one or more of/);
  assert.throws(() => annotation('x', { appliesTo: 'frame' }), /appliesTo must be one or more of/);
  assert.throws(() => annotation('x', { appliesTo: 'time-range', cardinality: 'one' }), /requires appliesTo to include 'text-range'/);
});

test('DDL: only a family that declares a geometry kind adds the anchor table', async () => {
  const { db } = await setup();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'MediaDoc_body%'").all().map((row) => row.name);
  assert.ok(tables.includes(`${PREFIX}_anchor`), tables.join(','));

  const textOnly = new DatabaseSync(':memory:');
  executeFrameworkDDL(textOnly);
  textOnly.exec('CREATE TABLE User (id TEXT PRIMARY KEY)');
  executeDDL(entity('TextDoc', {
    project: ref('Project'),
    owner: ref('User', { role: 'owner' }),
    body: annotatedText({ project: 'project', owner: 'owner', annotations: [annotation('note', { fields: {} })] }),
  }), textOnly);
  const textTables = textOnly.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'TextDoc_body%'").all().map((row) => row.name);
  assert.equal(textTables.some((name) => name.endsWith('_anchor')), false, textTables.join(','));
  textOnly.close();
  db.close();
});

test('create: each geometry kind is stored as a typed anchor on an empty-text document', async () => {
  const { db, app } = await setup();
  const result = await dispatchTransitions(app, [
    createTransition('c1', 'clip', { kind: 'time-range', startMs: 1000, endMs: 2500 }),
    createTransition('m1', 'mark', { kind: 'time-moment', atMs: 4000 }),
    createTransition('r1', 'pdfRegion', { kind: 'page-region', pageNo: 3, x: 0.1, y: 0.2, width: 0.3, height: 0.4 }),
  ]);
  assert.equal(result.ok, true, JSON.stringify(result).slice(0, 500));
  const anchors = loadGeometryAnchors(db, PREFIX, 'doc-1');
  assert.deepEqual(anchors.get('c1'), { kind: 'time-range', startMs: 1000, endMs: 2500 });
  assert.deepEqual(anchors.get('m1'), { kind: 'time-moment', atMs: 4000 });
  assert.deepEqual(anchors.get('r1'), { kind: 'page-region', pageNo: 3, x: 0.1, y: 0.2, width: 0.3, height: 0.4 });
  const image = storedImage(db, 'c1');
  assert.deepEqual(image.anchor, { kind: 'time-range', startMs: 1000, endMs: 2500 });
  assert.deepEqual(image.memberships, []);
  db.close();
});

test('create: a multi-kind family accepts each declared kind and refuses an undeclared one', async () => {
  const { db, app } = await setup();
  const ok = await dispatchTransitions(app, [
    createTransition('b1', 'both', { kind: 'time-range', startMs: 0, endMs: 10 }),
    createTransition('b2', 'both', { kind: 'page-region', pageNo: 1, x: 0, y: 0, width: 1, height: 1 }),
  ]);
  assert.equal(ok.ok, true, JSON.stringify(ok).slice(0, 500));
  const refused = await dispatchTransitions(app, [createTransition('w1', 'clip', { kind: 'page-region', pageNo: 1, x: 0, y: 0, width: 1, height: 1 })]);
  assert.equal(refused.ok, false);
  assert.equal(loadGeometryAnchors(db, PREFIX, 'doc-1').has('w1'), false);
  db.close();
});

test('reselect: anchor.set moves a geometry annotation to a new anchor of an allowed kind', async () => {
  const { db, app } = await setup();
  assert.equal((await dispatchTransitions(app, [createTransition('c1', 'clip', { kind: 'time-range', startMs: 1000, endMs: 2000 })])).ok, true);
  const moved = await dispatchTransitions(app, [{ kind: 'anchor.set', annotationId: 'c1', anchor: { kind: 'time-range', startMs: 5000, endMs: 6000 } }]);
  assert.equal(moved.ok, true, JSON.stringify(moved).slice(0, 500));
  assert.deepEqual(loadGeometryAnchors(db, PREFIX, 'doc-1').get('c1'), { kind: 'time-range', startMs: 5000, endMs: 6000 });
  const wrongKind = await dispatchTransitions(app, [{ kind: 'anchor.set', annotationId: 'c1', anchor: { kind: 'time-moment', atMs: 1 } }]);
  assert.equal(wrongKind.ok, false);
  assert.deepEqual(loadGeometryAnchors(db, PREFIX, 'doc-1').get('c1'), { kind: 'time-range', startMs: 5000, endMs: 6000 });
  db.close();
});

test('remove: removing a geometry annotation deletes its anchor row', async () => {
  const { db, app } = await setup();
  assert.equal((await dispatchTransitions(app, [createTransition('m1', 'mark', { kind: 'time-moment', atMs: 9 })])).ok, true);
  assert.equal(loadGeometryAnchors(db, PREFIX, 'doc-1').has('m1'), true);
  assert.equal((await dispatchTransitions(app, [{ kind: 'remove', annotationId: 'm1' }])).ok, true);
  assert.equal(loadGeometryAnchors(db, PREFIX, 'doc-1').has('m1'), false);
  assert.equal(storedImage(db, 'm1'), undefined);
  db.close();
});

test('validation: malformed geometry is refused before any write', async () => {
  const { db, region } = await setup();
  const bad = [
    ['negative start', { kind: 'time-range', startMs: -1, endMs: 10 }],
    ['inverted range', { kind: 'time-range', startMs: 10, endMs: 5 }],
    ['empty range', { kind: 'time-range', startMs: 10, endMs: 10 }],
    ['fractional ms', { kind: 'time-range', startMs: 1.5, endMs: 10 }],
    ['negative moment', { kind: 'time-moment', atMs: -4 }],
    ['page zero', { kind: 'page-region', pageNo: 0, x: 0, y: 0, width: 1, height: 1 }],
    ['page fractional', { kind: 'page-region', pageNo: 1.5, x: 0, y: 0, width: 1, height: 1 }],
    ['x past edge', { kind: 'page-region', pageNo: 1, x: 0.9, y: 0, width: 0.2, height: 1 }],
    ['y past edge', { kind: 'page-region', pageNo: 1, x: 0, y: 0.5, width: 1, height: 0.6 }],
    ['zero width', { kind: 'page-region', pageNo: 1, x: 0, y: 0, width: 0, height: 1 }],
    ['negative height', { kind: 'page-region', pageNo: 1, x: 0, y: 0, width: 1, height: -0.1 }],
    ['extra key', { kind: 'time-moment', atMs: 1, endMs: 2 }],
    ['unknown kind', { kind: 'frame', atMs: 1 }],
  ];
  for (const [label, anchor] of bad) {
    assert.throws(() => region.region.build(db, {
      id: 'doc-1', from: 0, to: 0, replacement: '',
      transitions: [createTransition(`v-${label.replace(/\W+/g, '-')}`, 'both', anchor)],
    }), /annotated-text anchor/, label);
  }
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${PREFIX}_anchor`).get().n, 0);
  db.close();
});

test('family kinds: a text-range family refuses a geometry anchor', async () => {
  const { db, app } = await setup();
  const result = await dispatchTransitions(app, [createTransition('n1', 'note', { kind: 'time-moment', atMs: 1 })]);
  assert.equal(result.ok, false);
  assert.equal(loadGeometryAnchors(db, PREFIX, 'doc-1').has('n1'), false);
  db.close();
});

test('authorization: a non-owner is denied and the owner is allowed to write geometry', async () => {
  const { db, app } = await setup();
  const outsider = await dispatchTransitions(app, [createTransition('c1', 'clip', { kind: 'time-range', startMs: 1, endMs: 2 })], 'u2');
  assert.equal(outsider.ok, false);
  assert.equal(loadGeometryAnchors(db, PREFIX, 'doc-1').has('c1'), false);
  const owner = await dispatchTransitions(app, [createTransition('c1', 'clip', { kind: 'time-range', startMs: 1, endMs: 2 })], 'u1');
  assert.equal(owner.ok, true, JSON.stringify(owner).slice(0, 500));
  db.close();
});

test('admission: the hook sees the anchor before and after, and a refusal leaves the stored anchor unchanged', async () => {
  const changes = [];
  let accept = true;
  const { db, app } = await setup({ admit: (change) => { changes.push(change); return accept; } });
  assert.equal((await dispatchTransitions(app, [createTransition('c1', 'clip', { kind: 'time-range', startMs: 1, endMs: 2 })])).ok, true);
  const created = changes.at(-1);
  assert.equal(created.before, null);
  assert.deepEqual(created.after.anchor, { kind: 'time-range', startMs: 1, endMs: 2 });

  accept = false;
  const refused = await dispatchTransitions(app, [{ kind: 'anchor.set', annotationId: 'c1', anchor: { kind: 'time-range', startMs: 5, endMs: 6 } }]);
  assert.equal(refused.ok, false);
  const moved = changes.at(-1);
  assert.deepEqual(moved.before.anchor, { kind: 'time-range', startMs: 1, endMs: 2 });
  assert.deepEqual(moved.after.anchor, { kind: 'time-range', startMs: 5, endMs: 6 });
  assert.deepEqual(loadGeometryAnchors(db, PREFIX, 'doc-1').get('c1'), { kind: 'time-range', startMs: 1, endMs: 2 });
  db.close();
});

test('export: the canonical export returns each geometry annotation with its typed anchor', async () => {
  const { db, app, Doc, Project } = await setup();
  assert.equal((await dispatchTransitions(app, [
    createTransition('c1', 'clip', { kind: 'time-range', startMs: 100, endMs: 900 }),
    createTransition('r1', 'pdfRegion', { kind: 'page-region', pageNo: 2, x: 0.25, y: 0.5, width: 0.5, height: 0.25 }),
  ])).ok, true);
  const exported = await exportAnnotatedText({
    app, entity: Doc, field: Doc.body, documentId: 'doc-1',
    expectedOwningScope: { entity: Project, id: 'p1' }, principal: { id: 'u1' },
  });
  const byId = new Map(exported.annotations.map((annotation) => [annotation.id, annotation]));
  assert.deepEqual(byId.get('c1').anchor, { kind: 'time-range', startMs: 100, endMs: 900 });
  assert.deepEqual(byId.get('r1').anchor, { kind: 'page-region', pageNo: 2, x: 0.25, y: 0.5, width: 0.5, height: 0.25 });
  db.close();
});

test('recipient read: a geometry annotation with no text ranges is disclosed with its anchor', async () => {
  const { db, app, Doc, Project } = await setup();
  assert.equal((await dispatchTransitions(app, [createTransition('c1', 'clip', { kind: 'time-range', startMs: 3, endMs: 4 })])).ok, true);
  const snapshot = await readAnnotatedTextForRecipient({
    app, entity: Doc, field: Doc.body, documentId: 'doc-1',
    expectedOwningScope: { entity: Project, id: 'p1' }, principal: { type: 'user', id: 'u1', attributes: {} },
  });
  const disclosed = snapshot.document?.annotations?.find((annotation) => annotation.id === 'c1');
  assert.deepEqual(disclosed?.anchor, { kind: 'time-range', startMs: 3, endMs: 4 }, JSON.stringify(snapshot).slice(0, 300));
  db.close();
});

test('create: an empty-text document is created by the create action, then takes geometry anchors', async () => {
  const { db, app, Doc } = await setup();
  const principal = { type: 'user', id: 'u1', attributes: {} };
  const created = await app.dispatch({
    actionId: 'media-create-empty',
    principal,
    scope: 'Project:p1',
    ...annotatedTextCreateAction(Doc, Doc.body, { id: 'doc-2', projectId: 'p1', ownerId: 'u1', source: { text: '' } }),
  });
  assert.equal(created.ok, true, JSON.stringify(created).slice(0, 400));
  const anchored = await app.dispatch({
    actionId: 'media-apply-empty',
    type: 'media.apply',
    scope: 'Project:p1',
    principal,
    payload: { id: 'doc-2', transitions: [createTransition('c9', 'clip', { kind: 'time-range', startMs: 0, endMs: 1 })] },
  });
  assert.equal(anchored.ok, true, JSON.stringify(anchored).slice(0, 400));
  assert.deepEqual(loadGeometryAnchors(db, PREFIX, 'doc-2').get('c9'), { kind: 'time-range', startMs: 0, endMs: 1 });
  db.close();
});
