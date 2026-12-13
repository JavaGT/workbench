import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import workbench, {
  annotatedText, annotation, annotationAction, entity, everyone, grant, measurement,
  protectingAnnotation, read, ref, registerAnnotatedTextContract, scope, write,
} from '../build/index.mjs';
import {
  executeDDL, executeFrameworkDDL, projectAnnotatedTextCaretSnapshot,
  projectAnnotatedTextSnapshot, registerAnnotatedTextStructuralExtension,
} from '../build/internal.mjs';
import {
  importTextToFamily, resolveOffsetToEndpoint, textFamilyCheckpoint,
} from '../build/annotated-text-continuous.mjs';
import { attachAnnotationRange } from '../build/annotated-text-storage.mjs';
import { materializeAnnotatedTextSnapshot, projectPendingAnnotatedTextDocument } from '../public/workbench-annotated-text-snapshot.mjs';
import { materializeAnnotatedTextSnapshot as clientSnapshot } from '../public/workbench-annotated-browser.mjs';

const suffix = 'snapshotT3';
registerAnnotatedTextContract(`${suffix}Measurement`, Object.freeze({ kind: 'measurement' }));
registerAnnotatedTextStructuralExtension(`${suffix}Measurement`, Object.freeze({
  version: 1,
  validate: function validate() {},
  edit: function edit() {},
  partition: function partition() {},
  combine: function combine() {},
}));
registerAnnotatedTextContract(`${suffix}Query`, Object.freeze({ kind: 'measurement-query' }));

function declaration() {
  return annotatedText({
    project: 'project',
    owner: 'owner',
    annotations: [annotation('coding', { actions: { revise: annotationAction({ change: () => ({ fields: {} }) }) } })],
    measurements: [measurement('words', {
      extension: `${suffix}Measurement`,
      queries: [`${suffix}Query`],
    })],
    capabilities: { read: Object.freeze({}) },
  });
}

function Doc() {
  return entity('AnnotationSnapshotDoc', {
    project: ref('Project'), owner: ref('User'), body: declaration(),
  });
}

function recipient(overrides = {}) {
  return {
    kind: 'workbench.annotatedText.recipient', version: 1,
    text: 'Hello world',
    ranges: [{ annotationId: 'a1', start: 6, end: 11 }],
    annotations: [{ id: 'a1', family: 'coding', fields: {} }],
    orphans: [],
    measurements: [{ id: 'm1', family: 'words', formatVersion: 1, payload: {} }],
    capabilityHints: [],
    ...overrides,
  };
}

test('materializes a blockless recipient into public immutable shapes', () => {
  const handle = Doc().body;
  const document = materializeAnnotatedTextSnapshot(recipient(), handle);
  assert.deepEqual(document, {
    kind: 'workbench.annotatedText.recipient', version: 1,
    text: 'Hello world',
    ranges: [{ annotationId: 'a1', start: 6, end: 11 }],
    annotations: [{ id: 'a1', family: 'coding', fields: {} }],
    orphans: [],
    measurements: [{ id: 'm1', family: 'words', formatVersion: 1, payload: {} }],
    capabilities: [],
  });
  assert.ok(Object.isFrozen(document));
  assert.ok(Object.isFrozen(document.capabilities));
  assert.ok(Object.isFrozen(document.ranges[0]));
  assert.ok(Object.isFrozen(document.annotations[0]));
  assert.ok(Object.isFrozen(document.annotations[0].fields));
  assert.ok(Object.isFrozen(document.orphans));
  assert.ok(Object.isFrozen(document.measurements[0]));
  // No block-era or binding-era keys leak into the public document. The raw
  // capabilityHints wire property stays absent; its validated names appear
  // only under `capabilities`.
  for (const absent of ['basis', 'authoring', 'blocks', 'blockGroups', 'memberships', 'capabilityHints']) {
    assert.equal(absent in document, false, `${absent} must not leak`);
  }
});

test('materialization validates then adopts parsed collections without rebuilding them', () => {
  const snapshot = recipient();
  const document = materializeAnnotatedTextSnapshot(snapshot, Doc().body);
  assert.equal(document.ranges, snapshot.ranges);
  assert.equal(document.annotations, snapshot.annotations);
  assert.equal(document.annotations[0].fields, snapshot.annotations[0].fields);
  assert.equal(document.orphans, snapshot.orphans);
  assert.equal(document.measurements, snapshot.measurements);
  assert.ok(Object.isFrozen(snapshot.annotations[0].fields));
});

test('materialization rejects unknown nested wire keys before installation', () => {
  const handle = Doc().body;
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({
    ranges: [{ annotationId: 'a1', start: 6, end: 11, hidden: true }],
  }), handle), /v1 ranges must be offset pairs/);
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({
    annotations: [{ id: 'a1', family: 'coding', fields: {}, hidden: true }],
  }), handle), /annotation is invalid/);
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({
    measurements: [{ id: 'm1', family: 'words', formatVersion: 1, payload: {}, hidden: true }],
  }), handle), /measurement is invalid/);
});

test('projects capabilityHints into the public capabilities array (restricted recipients are review-only)', () => {
  const document = materializeAnnotatedTextSnapshot(recipient({ capabilityHints: ['edit', 'body.read'] }));
  assert.deepEqual(document.capabilities, ['edit', 'body.read']);
  assert.ok(Object.isFrozen(document.capabilities));
  assert.equal('capabilityHints' in document, false);

  const plain = materializeAnnotatedTextSnapshot(recipient());
  assert.deepEqual(plain.capabilities, []);

  const restricted = materializeAnnotatedTextSnapshot(recipient({
    restricted: true,
    text: '',
    ranges: [],
    annotations: [],
    orphans: [],
    measurements: [],
  }));
  assert.equal(restricted.restricted, true);
  assert.equal(restricted.capabilities, null);
  // Restricted documents retain the full recipient shape with empty sensitive
  // collections (issue #33 contract).
  assert.deepEqual(restricted.orphans, []);
  assert.deepEqual(restricted.measurements, []);
});

test('materializes granted capability hints into capabilities and rejects malformed hints fail-closed', () => {
  const handle = Doc().body;
  assert.deepEqual(materializeAnnotatedTextSnapshot(recipient({ capabilityHints: ['read'] }), handle).capabilities, ['read']);
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ capabilityHints: ['read', 'read'] }), handle), /not a unique declared capability/);
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ capabilityHints: ['unknown'] }), handle), /not a unique declared capability/);
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ capabilityHints: ['read', 7] }), handle), /not a unique declared capability/);
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ capabilityHints: 'nope' }), handle), /capabilityHints must be an array/);
  // A call without a compiled handle still receives the projected names.
  const plain = materializeAnnotatedTextSnapshot(recipient());
  assert.deepEqual(plain.capabilities, []);
  assert.equal('capabilityHints' in plain, false);
});

test('materializes document-level redactions without expanding text', () => {
  const document = materializeAnnotatedTextSnapshot(recipient({
    text: 'before  after',
    redactions: [{ start: 7, end: 7, placeholder: '[Private]' }],
  }));
  assert.equal(document.text, 'before  after');
  assert.deepEqual(document.redactions, [{ start: 7, end: 7, placeholder: '[Private]' }]);
  assert.ok(Object.isFrozen(document.redactions[0]));

  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ redactions: 'nope' })), /redactions must be an array/);
  // Malformed markers (non-integer, negative, reversed, out-of-bounds, missing
  // placeholder) are rejected fail-closed.
  for (const bad of [
    [{ start: '7', end: 7, placeholder: 'x' }],
    [{ start: -1, end: 0, placeholder: 'x' }],
    [{ start: 7, end: 5, placeholder: 'x' }],
    [{ start: 0, end: 999, placeholder: 'x' }],
    [{ start: 0, end: 1 }],
  ]) {
    assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ text: 'abcdef', redactions: bad })), /redaction markers must be in-bounds/);
  }
  // Empty redactions array produces no redactions key at all.
  assert.equal('redactions' in materializeAnnotatedTextSnapshot(recipient({ redactions: [] })), false);
});

test('materializer rejects annotation families the handle does not declare', () => {
  const handle = Doc().body;
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({
    annotations: [{ id: 'x', family: 'undeclared', fields: {} }],
  }), handle), /family 'undeclared' is not declared/);
  // Declared families pass.
  const document = materializeAnnotatedTextSnapshot(recipient({
    annotations: [{ id: 'a1', family: 'coding', fields: {} }],
  }), handle);
  assert.equal(document.annotations[0].family, 'coding');
});

test('materializes annotation owner when present (pass-through)', () => {
  const document = materializeAnnotatedTextSnapshot(recipient({
    annotations: [{ id: 'a1', family: 'coding', fields: {}, owner: 'user-42' }],
  }));
  assert.equal(document.annotations[0].owner, 'user-42');
  assert.ok(Object.isFrozen(document.annotations[0]));
});

test('rejects incomplete or non-recipient envelopes', () => {
  const errors = [
    { ...recipient(), kind: 'other' },
    { ...recipient(), kind: undefined },
    { ...recipient(), version: 3 },
    { ...recipient(), text: undefined },
    { ...recipient(), ranges: 'nope' },
    { ...recipient(), annotations: 'nope' },
    { ...recipient(), measurements: 'nope' },
    'not-an-object',
    null,
  ];
  for (const bad of errors) {
    assert.throws(() => materializeAnnotatedTextSnapshot(bad), /complete blockless recipient envelope|v3 envelope has invalid shape/);
  }
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ orphans: 'nope' })), /orphans must be an array/);
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ redactions: 'nope' })), /redactions must be an array/);
  assert.throws(() => materializeAnnotatedTextSnapshot(recipient({ version: 2 })), /family replica|structural endpoints/);
});

test('materializes restricted flag and orphans without savedRange', () => {
  const document = materializeAnnotatedTextSnapshot(recipient({
    restricted: true,
    orphans: [{ id: 'o1', family: 'coding', fields: {}, owner: 'u1', savedQuote: 'old text' }],
  }));
  assert.equal(document.restricted, true);
  assert.deepEqual(document.orphans, [{ id: 'o1', family: 'coding', fields: {}, owner: 'u1', savedQuote: 'old text' }]);
  assert.equal('savedRange' in document.orphans[0], false);
  assert.ok(Object.isFrozen(document.orphans[0]));
  assert.ok(Object.isFrozen(document.orphans[0].fields));
});

test('strips authoring from public document', () => {
  const authoring = {
    version: 1, stream: 'stream-token', lease: 'lease-token', snapshot: 'snapshot-token', acknowledgementFence: 7,
    positionFrames: [{ positionToken: 'position-token' }],
    family: { id: 'd1', checkpoint: { version: 1, frontier: [], elements: {}, operations: {}, pending: {}, rebootstrapRequired: false } },
  };
  const document = materializeAnnotatedTextSnapshot(recipient({ authoring }));
  assert.equal(document.version, 1);
  assert.equal('authoring' in document, false);
  assert.equal('basis' in document, false);
  assert.equal(document.text, 'Hello world');
});

test('materializeAnnotatedTextSnapshot is re-exported from public/workbench-annotated-browser.mjs', () => {
  assert.equal(clientSnapshot, materializeAnnotatedTextSnapshot);
  const document = clientSnapshot(recipient());
  assert.equal(document.version, 1);
  assert.ok(Object.isFrozen(document));
});

test('projectPendingAnnotatedTextDocument splices absolute offsets', () => {
  const base = recipient();
  const insert = materializeAnnotatedTextSnapshot(base);
  const afterInsert = projectPendingAnnotatedTextDocument(insert, {
    payload: { version: 9, edit: { kind: 'text.insert', at: { offset: 6 }, text: 'brave ' } },
  });
  assert.equal(afterInsert.text, 'Hello brave world');
  assert.deepEqual(afterInsert.ranges, [{ annotationId: 'a1', start: 6, end: 17 }]);

  const afterDelete = projectPendingAnnotatedTextDocument(afterInsert, {
    payload: { version: 9, edit: { kind: 'text.delete', from: { offset: 6 }, to: { offset: 12 } } },
  });
  assert.equal(afterDelete.text, 'Hello world');

  const afterReplace = projectPendingAnnotatedTextDocument(insert, {
    payload: { version: 9, edit: { kind: 'text.replace', from: { offset: 6 }, to: { offset: 11 }, text: 'there' } },
  });
  assert.equal(afterReplace.text, 'Hello there');

  const afterAnnotationRemove = projectPendingAnnotatedTextDocument(insert, {
    payload: { version: 9, edit: { kind: 'annotation.remove', annotationId: 'a1' } },
  });
  assert.deepEqual(afterAnnotationRemove.ranges, []);
  assert.deepEqual(afterAnnotationRemove.annotations, []);
  assert.equal(afterAnnotationRemove.text, insert.text);
  assert.ok(Object.isFrozen(afterAnnotationRemove.ranges));
  assert.ok(Object.isFrozen(afterAnnotationRemove.annotations));

  // Non-v9 payloads are ignored and return the original document.
  assert.equal(projectPendingAnnotatedTextDocument(insert, { payload: { version: 8, edit: { kind: 'text.insert' } } }), insert);
  assert.equal(projectPendingAnnotatedTextDocument(insert, { payload: { version: 9, edit: null } }), insert);
  // Out-of-range offsets return the original document.
  assert.equal(projectPendingAnnotatedTextDocument(insert, {
    payload: { version: 9, edit: { kind: 'text.insert', at: { offset: 100 }, text: 'x' } },
  }), insert);
  assert.equal(projectPendingAnnotatedTextDocument(insert, {
    payload: { version: 9, edit: { kind: 'text.replace', from: { offset: 6 }, to: { offset: 5 }, text: 'x' } },
  }), insert);
  assert.ok(Object.isFrozen(afterInsert));
});

// ---------------------------------------------------------------------------
// Bounded reuse of redacted recipient transforms (server snapshot path).
//
// One inline protector guards one sensitive span. The project owner is
// allowed; everyone else is denied. A write grant adds capability hints.
// Authorization (protector access + write check) must be recomputed on EVERY
// call; only the frozen transform may be reused, and only when the complete
// protector outcomes AND the hints match exactly.
// ---------------------------------------------------------------------------

async function setupSnapshotReuse() {
  const access = { calls: 0 };
  const db = new DatabaseSync(':memory:');
  executeFrameworkDDL(db);
  db.exec("CREATE TABLE User (id TEXT PRIMARY KEY); INSERT INTO User VALUES ('owner'), ('stranger-1'), ('stranger-2'), ('editor')");
  const Project = entity('Project', { owner: ref('User') });
  const Doc = entity('SnapshotReuseDoc', {
    project: ref('Project'),
    owner: ref('User', { role: 'owner' }),
    reviewer: ref('User', { role: 'reviewer' }),
    body: annotatedText({
      project: 'project', owner: 'owner',
      annotations: [
        annotation('sensitive'),
        protectingAnnotation('confidential', {
          protects: 'sensitive', placeholder: '[Confidential]',
          access: async ({ is }) => { access.calls += 1; return (await is.owner()) ? grant(read) : grant(); },
        }),
      ],
      capabilities: { read: Object.freeze({}), edit: Object.freeze({}) },
    }),
    grant: [scope(() => everyone()).can(async ({ is }) => {
      if ((await is.owner()) || (await is.reviewer())) return grant(read, write);
      return grant(read);
    })],
  });
  executeDDL(Project, db); executeDDL(Doc, db);
  db.prepare("INSERT INTO Project (id, owner) VALUES ('p1', 'owner')").run();
  db.prepare("INSERT INTO SnapshotReuseDoc (id, project, owner, reviewer) VALUES ('d1', 'p1', 'owner', 'editor')").run();
  const family = importTextToFamily('d1', 'a'.repeat(32), 'open secret tail');
  db.prepare('INSERT INTO SnapshotReuseDoc_body_state (document_id, structure_version, family_checkpoint) VALUES (?, 1, ?)')
    .run('d1', JSON.stringify(textFamilyCheckpoint(family)));
  for (const item of [
    { id: 's1', family: 'sensitive', start: 5, end: 11 },
    { id: 'c1', family: 'confidential', start: 5, end: 11, protectedTargetIds: ['s1'] },
  ]) {
    db.prepare('INSERT INTO SnapshotReuseDoc_body_annotation (id, document_id, project_id, owner_id, family) VALUES (?, ?, ?, ?, ?)')
      .run(item.id, 'd1', 'p1', 'owner', item.family);
    const start = resolveOffsetToEndpoint(family, item.start, family.checkpoint.frontier, 'right');
    const end = resolveOffsetToEndpoint(family, item.end, family.checkpoint.frontier, 'right');
    attachAnnotationRange(db, 'SnapshotReuseDoc_body', 'd1', item.id, start, end, 0);
    for (const targetId of item.protectedTargetIds ?? []) {
      db.prepare('INSERT INTO SnapshotReuseDoc_body_annotation_protected_target (annotation_id, target_annotation_id) VALUES (?, ?)')
        .run(item.id, targetId);
    }
  }
  const app = workbench({ db, entities: [Project, Doc] });
  await app.start();
  const bound = app.entities.get('SnapshotReuseDoc');
  const row = db.prepare('SELECT * FROM SnapshotReuseDoc WHERE id = ?').get('d1');
  access.calls = 0;
  return { app, db, bound, row, access, close: async () => { await app.shutdown(); db.close(); } };
}

test('redacted recipient transforms reuse only for equivalent complete outcomes and hints, always re-authorizing', async (t) => {
  const c = await setupSnapshotReuse(); t.after(c.close);
  const principalFor = (id) => ({ type: 'user', id, attributes: {} });
  const snapshotFor = (id) => projectAnnotatedTextSnapshot({
    db: c.db, entity: c.bound, row: c.row, principal: principalFor(id),
    fieldName: 'body', descriptor: c.bound.fields.body, mintBasis: false,
  });

  // Owner first: allowed outcome is cached, and must never leak to denied readers.
  const ownerView = await snapshotFor('owner');
  assert.equal(ownerView.text, 'open secret tail');
  assert.equal(Object.hasOwn(ownerView, 'redactions'), false);
  assert.deepEqual(ownerView.capabilityHints, ['read', 'edit']);
  assert.equal(c.access.calls, 1);

  // Denied reader: inline redaction, no hint set, and no secret anywhere.
  const denied1 = await snapshotFor('stranger-1');
  assert.equal(denied1.text, 'open  tail');
  assert.deepEqual(denied1.redactions, [{ start: 5, end: 5, placeholder: '[Confidential]' }]);
  assert.deepEqual(denied1.capabilityHints, []);
  assert.equal(JSON.stringify(denied1).includes('secret'), false);
  assert.notEqual(denied1, ownerView);
  assert.equal(c.access.calls, 2);

  // The shared payload is immutable: neither the envelope nor nested parts
  // can be mutated into a poisoned cache entry for the next principal.
  assert.ok(Object.isFrozen(denied1));
  assert.ok(Object.isFrozen(denied1.ranges));
  assert.ok(Object.isFrozen(denied1.redactions));
  assert.ok(Object.isFrozen(denied1.redactions[0]));
  assert.throws(() => { denied1.text = 'open secret tail'; }, TypeError);
  assert.throws(() => { denied1.redactions.push({ start: 0, end: 0, placeholder: 'x' }); }, TypeError);

  // A DIFFERENT denied principal with the same (empty) hints reuses the exact
  // frozen payload object — but protector authorization still ran for them.
  const denied2 = await snapshotFor('stranger-2');
  assert.equal(denied2, denied1);
  assert.equal(c.access.calls, 3);

  // Same denied outcome but write hints present: a different complete
  // signature, so no reuse of the hint-less payload.
  const deniedWithHints = await snapshotFor('editor');
  assert.notEqual(deniedWithHints, denied1);
  assert.equal(deniedWithHints.text, 'open  tail');
  assert.deepEqual(deniedWithHints.capabilityHints, ['read', 'edit']);
  assert.equal(JSON.stringify(deniedWithHints).includes('secret'), false);
  assert.equal(c.access.calls, 4);

  // Repeating the hinted denied reader reuses THEIR payload, still re-authorizing.
  const deniedWithHintsAgain = await snapshotFor('editor');
  assert.equal(deniedWithHintsAgain, deniedWithHints);
  assert.equal(c.access.calls, 5);

  // The allowed payload is untouched by the denied entries in between.
  const ownerAgain = await snapshotFor('owner');
  assert.equal(ownerAgain, ownerView);
  assert.equal(ownerAgain.text, 'open secret tail');
  assert.equal(c.access.calls, 6);

  // Caret projections are per-request: never served from (or stored into)
  // the recipient transform cache, and authorization still runs each time.
  const caretFor = (id) => projectAnnotatedTextCaretSnapshot({
    db: c.db, entity: c.bound, row: c.row, principal: principalFor(id),
    fieldName: 'body', descriptor: c.bound.fields.body,
    caret: { offset: 8 }, presence: 'session-reuse', mintBasis: false,
  });
  const caret1 = await caretFor('stranger-1');
  const caret2 = await caretFor('stranger-1');
  assert.deepEqual(caret1, { kind: 'edge', presence: 'session-reuse', edge: 'start' });
  assert.deepEqual(caret2, caret1);
  assert.notEqual(caret1, caret2);
  assert.equal(JSON.stringify([caret1, caret2]).includes('secret'), false);
  assert.equal(c.access.calls, 8);
});
