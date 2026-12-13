// W3 (#145) slice 2 — APPLIED compound document compensation through the
// contribution-policy planner (scope#992 rev 2 Finding 3 applied branch).
//
// The W2 adapter always stored a whole-compound noop; W3 replaces it with the
// real applied path: the policy plans the inverse of the TARGET receipt's
// region against CURRENT state (locating the target's inserted scalars by
// opId), emits a fresh v16 operated compensation event through W1's reducer
// machinery, and stores an `applied` compensation envelope with linkage.
//
// Acceptance here:
//   - edit → later collaborator insertion → undo → redo keeps the collaborator
//     content and restores same-ID annotation memberships;
//   - created annotations are removed by undo and recreated by redo;
//   - removed annotations are recreated by undo and removed by redo.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import workbench, {
  annotatedText, annotation, protectingAnnotation, durableHistory, entity, everyone, executeDDL, executeFrameworkDDL,
  getAnnotatedTextCompiledMetadata, grant, parseEventType, read, ref, scope, write,
} from '../build/internal.mjs';
import { defineSqliteSchema } from '../build/server.mjs';
import {
  importTextToFamily,
  materializeText,
  projectEndpointToOffset,
  resolveOffsetToEndpoint,
  restoreTextFamilySerialized,
  serializeCompactTextFamilyCheckpoint,
  textFamilyBasis,
} from '../build/annotated-text-continuous.mjs';
import { readAnnotatedTextFamilyCheckpoint } from '../build/annotated-text-authoring-stream.mjs';
import { attachAnnotationRange, loadAnnotationImages } from '../build/annotated-text-storage.mjs';
import {
  computeAffectedClosure,
  digestAffectedClosure,
  legacyRegionDeclarationFingerprint as reducerLegacyRegionDeclarationFingerprint,
  regionDeclarationFingerprint,
} from '../build/annotated-text-region-reducer.mjs';
import { declarationFingerprintMatches, legacyRegionDeclarationFingerprint, regionDeclarationsFor } from '../build/entity/annotated-text-region-declarations.mjs';
import { annotatedTextOperation } from '../build/annotated-text-region-operation.mjs';
import { sha256Utf8 } from '../build/annotated-text-region-limits.mjs';

const ACTOR = 'a'.repeat(32);
const ALICE = { type: 'user', id: 'u1', attributes: {} };
const BOB = { type: 'user', id: 'u2', attributes: {} };

const compSchema = defineSqliteSchema({
  name: 'annotated-text-compound-compensation',
  tables: [],
  externalTables: [
    { name: 'Project', columns: ['id'] },
  ],
});

function declaredEntity({ protecting = false, placeholder } = {}) {
  const annotations = [annotation('note', { fields: {} })];
  if (protecting) annotations.push(protectingAnnotation('secret', {
    access: () => grant(read),
    ...(placeholder === undefined ? {} : { placeholder }),
  }));
  return entity('CompDoc', {
    project: ref('Project'),
    owner: ref('User', { role: 'owner' }),
    body: annotatedText({
      project: 'project',
      owner: 'owner',
      annotations,
    }).can(() => grant(read, write)),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
}

function installSchema(db, entityOptions) {
  const Project = entity('Project', {
    owner: ref('User', { role: 'owner' }),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  executeFrameworkDDL(db);
  db.exec('CREATE TABLE User (id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO User (id) VALUES ('u1'), ('u2')");
  executeDDL(Project, db);
  db.exec("INSERT INTO Project (id, owner) VALUES ('p1', 'u1')");
  executeDDL(declaredEntity(entityOptions), db);
}

function membershipOf(family, start, end) {
  return {
    ordinal: 0,
    start: resolveOffsetToEndpoint(family, start, family.checkpoint.frontier, 'left'),
    end: resolveOffsetToEndpoint(family, end, family.checkpoint.frontier, 'right'),
  };
}

function seedDocument(db, { text, annotations = [] }) {
  const family = importTextToFamily('doc-1', ACTOR, text);
  db.exec("INSERT INTO CompDoc (id, project, owner) VALUES ('doc-1', 'p1', 'u1')");
  db.prepare('INSERT INTO CompDoc_body_state (document_id, structure_version, family_checkpoint) VALUES (?, ?, ?)')
    .run('doc-1', 1, serializeCompactTextFamilyCheckpoint(family));
  for (const image of annotations) {
    db.prepare('INSERT INTO CompDoc_body_annotation (id, document_id, project_id, owner_id, family) VALUES (?, ?, ?, ?, ?)')
      .run(image.id, 'doc-1', 'p1', 'u1', image.family);
    for (const entry of image.memberships) {
      attachAnnotationRange(db, 'CompDoc_body', 'doc-1', image.id, entry.start, entry.end, entry.ordinal);
    }
  }
  return family;
}

function liveFamily(db) {
  return restoreTextFamilySerialized(readAnnotatedTextFamilyCheckpoint(db, 'CompDoc_body', 'doc-1'));
}

function liveText(db) {
  return materializeText(liveFamily(db));
}

function liveMemberships(db, id) {
  const images = loadAnnotationImages(db, {
    prefix: 'CompDoc_body',
    documentId: 'doc-1',
    declarations: [{ annotationName: 'note', fields: {} }],
  });
  const image = images.find((candidate) => candidate.id === id);
  if (!image) return null;
  const family = liveFamily(db);
  return image.memberships.map((entry) => [
    projectEndpointToOffset(family, entry.start),
    projectEndpointToOffset(family, entry.end),
  ]);
}

function currentDescriptor(db, { from, to, replacement, transitions = [] }) {
  const family = liveFamily(db);
  const baseImages = loadAnnotationImages(db, {
    prefix: 'CompDoc_body',
    documentId: 'doc-1',
    declarations: [{ annotationName: 'note', fields: {} }],
  });
  const regionImages = baseImages.map((image) => ({
    id: image.id,
    family: image.family,
    fields: image.fields,
    protectedTargetIds: image.protectedTargetIds,
    memberships: image.memberships,
    prerequisites: image.prerequisites,
    empty: 'delete',
    cardinality: 'many',
  }));
  const namedIds = transitions.map((transition) => (
    transition.kind === 'create' ? transition.annotation.id : transition.annotationId
  ));
  const closure = computeAffectedClosure({ annotations: regionImages, family, from, to, namedIds });
  const coveredIds = [];
  for (const image of closure) {
    for (const entry of image.memberships) {
      const start = projectEndpointToOffset(family, entry.start);
      const end = projectEndpointToOffset(family, entry.end);
      if (Math.min(end, to) - Math.max(start, from) > 0) { coveredIds.push(image.id); break; }
    }
  }
  return {
    version: 10,
    kind: 'region.edit',
    id: 'doc-1',
    basis: textFamilyBasis(family),
    from,
    to,
    coveredTextDigest: sha256Utf8(materializeText(family).slice(from, to)),
    affectedClosureDigest: digestAffectedClosure(closure),
    expectedCoveredAnnotationIds: coveredIds.sort(),
    replacement,
    transitions,
  };
}

function buildApp(db, options) {
  const Document = declaredEntity(options);
  const region = annotatedTextOperation(Document, { fieldName: 'body' });
  return workbench({
    db,
    schema: compSchema,
    entities: [Document],
    history: durableHistory({ authorize: () => true, actions: {} }),
    actions: [{
      type: 'correction.apply',
      authorize: () => true,
      history: { cursor: 'eligible' },
      operations: [region],
      handler: ({ payload, history }) => {
        if (history?.input && history.input.version === 1) {
          return {
            events: [],
            applicationTransition: { before: history.input.expected, after: history.input.replacement },
          };
        }
        if (payload.variant === 'origin-replace') {
          const descriptor = currentDescriptor(db, {
            from: 0, to: 5, replacement: 'hallo',
            transitions: [{ kind: 'range.set', annotationId: 'note-1', ranges: [{ start: 0, end: 5 }] }],
          });
          return {
            events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
            annotatedText: [region.region(descriptor)],
            applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
          };
        }
        if (payload.variant === 'origin-identity') {
          // A legal region edit whose replacement equals its covered text: the
          // planner emits text.kind 'none' (no insert scalars to locate).
          const descriptor = currentDescriptor(db, { from: 0, to: 5, replacement: 'hello', transitions: [] });
          return {
            events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
            annotatedText: [region.region(descriptor)],
            applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
          };
        }
        if (payload.variant === 'origin-identity-create') {
          // Identity text with a create-only transition: the inverse is a
          // remove and needs no captured delete contribution.
          const descriptor = currentDescriptor(db, {
            from: 0, to: 5, replacement: 'hello',
            transitions: [{ kind: 'create', annotation: { id: 'note-2', family: 'note', fields: {}, protectedTargetIds: [] }, ranges: [{ start: 0, end: 5 }] }],
          });
          return {
            events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
            annotatedText: [region.region(descriptor)],
            applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
          };
        }
        if (payload.variant === 'origin-identity-create-wide') {
          // The before-closure also contains a wide pre-existing annotation;
          // only the created id is reversed, so its range must not gate the move.
          const descriptor = currentDescriptor(db, {
            from: 0, to: 5, replacement: 'hello',
            transitions: [{ kind: 'create', annotation: { id: 'note-2', family: 'note', fields: {}, protectedTargetIds: [] }, ranges: [{ start: 0, end: 5 }] }],
          });
          return {
            events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
            annotatedText: [region.region(descriptor)],
            applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
          };
        }
        if (payload.variant === 'collab-remove-note2') {
          const descriptor = currentDescriptor(db, {
            from: 0, to: 5, replacement: 'hello',
            transitions: [{ kind: 'remove', annotationId: 'note-2' }],
          });
          return {
            events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
            annotatedText: [region.region(descriptor)],
            applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
          };
        }
        if (payload.variant === 'origin-swap') {
          const descriptor = currentDescriptor(db, {
            from: 0, to: 5, replacement: 'hallo',
            transitions: [
              { kind: 'remove', annotationId: 'note-1' },
              { kind: 'create', annotation: { id: 'note-2', family: 'note', fields: {}, protectedTargetIds: [] }, ranges: [{ start: 0, end: 5 }] },
            ],
          });
          return {
            events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
            annotatedText: [region.region(descriptor)],
            applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
          };
        }
        // Collaborator insert before the origin region (tombstone regression).
        if (payload.variant === 'collab-insert-before') {
          const descriptor = currentDescriptor(db, { from: 0, to: 0, replacement: 'X', transitions: [] });
          return {
            events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
            annotatedText: [region.region(descriptor)],
            applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
          };
        }
        // Collaborator delete of their own prior insert (creates a tombstone).
        if (payload.variant === 'collab-delete-x') {
          const descriptor = currentDescriptor(db, { from: 0, to: 1, replacement: '', transitions: [] });
          return {
            events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
            annotatedText: [region.region(descriptor)],
            applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
          };
        }
        // Collaborator insert after the origin region.
        const descriptor = currentDescriptor(db, { from: 10, to: 10, replacement: 'X' });
        return {
          events: [{ type: 'correction.recorded', scope: 'Project:p1', data: { id: payload.actionRef } }],
          annotatedText: [region.region(descriptor)],
          applicationTransition: { before: null, after: { correctionId: payload.actionRef } },
        };
      },
    }],
  });
}

function setupDoc({ withNote, withNote2, wideNote, protecting = false } = { withNote: true, withNote2: false, wideNote: false }) {
  const db = new DatabaseSync(':memory:');
  installSchema(db, { protecting });
  const family = importTextToFamily('doc-1', ACTOR, 'hello world');
  const annotations = [];
  if (withNote) annotations.push({ id: 'note-1', family: 'note', fields: {}, memberships: [membershipOf(family, 0, wideNote ? 11 : 5)] });
  if (withNote2) annotations.push({ id: 'note-2', family: 'note', fields: {}, memberships: [membershipOf(family, 0, 5)] });
  seedDocument(db, { text: 'hello world', annotations });
  return db;
}

async function dispatch(app, principal, session, actionId, variant) {
  const result = await app.dispatch({
    actionId, type: 'correction.apply', scope: 'Project:p1',
    payload: { id: 'doc-1', variant, actionRef: actionId }, principal, clientId: session, history: { session },
  });
  assert.equal(result.ok, true, `${actionId} failed: ${result.failure?.message}`);
  return result;
}

async function move(app, operation, principal, session, actionId) {
  const cursor = await app.history.cursor({ scope: 'Project:p1', principal, session });
  const result = await app.history[operation]({
    scope: 'Project:p1', principal, session, actionId, revision: cursor.revision,
  });
  assert.equal(result.ok, true, `${operation} failed: ${result.failure?.message}`);
  return result;
}

// Replay a stored v16 event through this harness's own CompDoc projector,
// the same projection seam dispatch writes through (mirrors the B-form
// apply helper in annotated-text-operated-v16.test.mjs).
function applyOperatedEvent(db, event, entityOptions = {}) {
  const projection = workbench({ db, entities: [declaredEntity({ protecting: true, ...entityOptions })] })
    .entities.get('CompDoc').projection;
  projection.apply({
    handle: parseEventType('CompDoc.body.operated'),
    type: 'CompDoc.body.operated',
    data: event,
  }, db);
}

// Re-issue a current event exactly as a pre-unification (Form C) writer
// stored it: entity-legacy fingerprint (policy nullified on every
// non-protects-string declaration), locale-ordered prerequisites, and
// digests over that order.
function asLegacyFormCEvent(event, declarations) {
  const old = structuredClone(event);
  old.operation.declarationFingerprint = legacyRegionDeclarationFingerprint(declarations);
  const byLegacyPrerequisite = (left, right) => (
    left.entity === right.entity ? left.id.localeCompare(right.id) : left.entity.localeCompare(right.entity)
  );
  for (const side of ['witnessBefore', 'witnessAfter']) {
    for (const image of old.operation[side]) {
      if (Array.isArray(image.prerequisites)) {
        image.prerequisites = [...image.prerequisites].sort(byLegacyPrerequisite);
      }
    }
  }
  old.operation.beforeDigest = digestAffectedClosure(old.operation.witnessBefore, undefined, 'legacy-locale');
  old.operation.afterDigest = digestAffectedClosure(old.operation.witnessAfter, undefined, 'legacy-locale');
  return old;
}

test('undo keeps a later collaborator insertion and restores same-ID memberships; redo reapplies', async () => {
  const db = setupDoc({ withNote: true });
  const app = buildApp(db);
  await app.start();

  await dispatch(app, ALICE, 'tab-a', 'origin', 'origin-replace');
  assert.equal(liveText(db), 'hallo world');
  assert.deepEqual(liveMemberships(db, 'note-1'), [[0, 5]], 'origin re-ranges note-1 over the replacement');

  // Unrelated later collaborator insertion through the same compound action.
  await dispatch(app, BOB, 'tab-b', 'bob-insert', 'collab-insert');
  assert.equal(liveText(db), 'hallo worlXd', 'bob inserts X at offset 10');

  // Undo alice's origin: only her contribution moves; bob's X survives.
  await move(app, 'undo', ALICE, 'tab-a', 'alice-undo');
  assert.equal(liveText(db), 'hello worlXd', 'undo restores the original text and keeps the collaborator insert');
  assert.deepEqual(liveMemberships(db, 'note-1'), [[0, 5]], 'same-ID note-1 memberships restored over the original text');

  const undoReceipt = db.prepare("SELECT fact, historyOutcome FROM _ActionReceipt r JOIN _PrivateActionFact p ON p.actionId = r.actionId WHERE r.actionId = 'alice-undo'").get();
  const undoFact = JSON.parse(undoReceipt.fact);
  assert.equal(undoFact.kind, 'workbench.compound-compensation');
  assert.equal(undoFact.linkage.outcome, 'applied');
  assert.equal(undoFact.linkage.direction, 'undo');
  assert.equal(undoFact.linkage.rootActionId, 'origin');
  assert.equal(undoFact.linkage.targetActionId, 'origin');
  assert.equal(undoFact.contributions.length, 1, 'the undo stored its own fresh compensation contribution');

  // Redo compensates the completed undo receipt (fresh contribution + linkage).
  const redone = await move(app, 'redo', ALICE, 'tab-a', 'alice-redo');
  assert.equal(liveText(db), 'hallo worlXd', 'redo reapplies the replacement and keeps the collaborator insert');
  assert.deepEqual(liveMemberships(db, 'note-1'), [[0, 5]], 'note-1 stays same-ID over the reapplied replacement');

  const redoFact = JSON.parse(db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-redo'").get().fact);
  assert.equal(redone.ok, true);
  assert.equal(redoFact.kind, 'workbench.compound-compensation');
  assert.equal(redoFact.linkage.outcome, 'applied');
  assert.equal(redoFact.linkage.direction, 'redo');
  assert.equal(redoFact.linkage.rootActionId, 'origin');
  assert.equal(redoFact.linkage.targetActionId, 'alice-undo', 'redo targets the completed undo receipt');
  db.close();
});

test('undo removes created annotations and recreates removed ones; redo reverses', async () => {
  const db = setupDoc({ withNote: true });
  const app = buildApp(db);
  await app.start();

  await dispatch(app, ALICE, 'tab-a', 'origin', 'origin-swap');
  assert.equal(liveText(db), 'hallo world');
  assert.equal(liveMemberships(db, 'note-1'), null, 'origin removed note-1');
  assert.deepEqual(liveMemberships(db, 'note-2'), [[0, 5]], 'origin created note-2');

  await move(app, 'undo', ALICE, 'tab-a', 'alice-undo');
  assert.equal(liveText(db), 'hello world');
  assert.deepEqual(liveMemberships(db, 'note-1'), [[0, 5]], 'undo recreates the removed annotation with same memberships');
  assert.equal(liveMemberships(db, 'note-2'), null, 'undo removes the origin-created annotation');

  await move(app, 'redo', ALICE, 'tab-a', 'alice-redo');
  assert.equal(liveText(db), 'hallo world');
  assert.equal(liveMemberships(db, 'note-1'), null, 'redo removes note-1 again');
  assert.deepEqual(liveMemberships(db, 'note-2'), [[0, 5]], 'redo recreates note-2 again');
  db.close();
});

test('a compound text no-op undo/redo stays a no-op instead of throwing or duplicating text', async () => {
  const db = setupDoc({ withNote: true });
  const app = buildApp(db);
  await app.start();

  await dispatch(app, ALICE, 'tab-a', 'origin', 'origin-identity');
  assert.equal(liveText(db), 'hello world');

  await move(app, 'undo', ALICE, 'tab-a', 'alice-undo');
  assert.equal(liveText(db), 'hello world', 'undo of an identity region edit keeps the text');
  const undoFact = JSON.parse(db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-undo'").get().fact);
  assert.equal(undoFact.linkage.outcome, 'applied');

  await move(app, 'redo', ALICE, 'tab-a', 'alice-redo');
  assert.equal(liveText(db), 'hello world', 'redo of the recorded text no-op does not duplicate text');
  assert.deepEqual(liveMemberships(db, 'note-1'), [[0, 5]]);
  db.close();
});

test('a compound text no-op that only creates an annotation is reversible', async () => {
  const db = setupDoc({ withNote: false });
  const app = buildApp(db);
  await app.start();

  await dispatch(app, ALICE, 'tab-a', 'origin', 'origin-identity-create');
  assert.equal(liveText(db), 'hello world');
  assert.deepEqual(liveMemberships(db, 'note-2'), [[0, 5]]);

  await move(app, 'undo', ALICE, 'tab-a', 'alice-undo');
  assert.equal(liveText(db), 'hello world', 'the identity text stays unchanged');
  assert.equal(liveMemberships(db, 'note-2'), null, 'undo removes the created annotation');
  const undoFact = JSON.parse(db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-undo'").get().fact);
  assert.equal(undoFact.linkage.outcome, 'applied', 'undo is not a whole-compound noop');

  await move(app, 'redo', ALICE, 'tab-a', 'alice-redo');
  assert.equal(liveText(db), 'hello world');
  assert.deepEqual(liveMemberships(db, 'note-2'), [[0, 5]]);
  db.close();
});

test('a wide unrelated witness does not noop a create-only identity undo', async () => {
  const db = setupDoc({ withNote: true, wideNote: true });
  const app = buildApp(db);
  await app.start();

  await dispatch(app, ALICE, 'tab-a', 'origin', 'origin-identity-create-wide');
  assert.ok(liveMemberships(db, 'note-1'), 'the wide pre-existing annotation survives the identity edit');
  assert.deepEqual(liveMemberships(db, 'note-2'), [[0, 5]]);

  await move(app, 'undo', ALICE, 'tab-a', 'alice-undo');
  const undoFact = JSON.parse(db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-undo'").get().fact);
  assert.equal(undoFact.linkage.outcome, 'applied', 'a wide preimage must not turn the move into a noop');
  assert.equal(liveMemberships(db, 'note-2'), null);
  assert.ok(liveMemberships(db, 'note-1'), 'the unrelated witness is untouched');

  await move(app, 'redo', ALICE, 'tab-a', 'alice-redo');
  assert.deepEqual(liveMemberships(db, 'note-2'), [[0, 5]]);
  assert.ok(liveMemberships(db, 'note-1'));
  db.close();
});

test('MAJOR 3: an undo stays APPLIED (not noop) when a deleted collaborator scalar precedes the target region', async () => {
  // Regression for the tombstone-offset bug: liveInsertWindow now walks the same
  // scalar sequence the text materialization uses, so a LIVE target preceded by
  // a DELETED collaborator scalar resolves to the correct window instead of
  // degrading to a whole-compound noop.
  const db = setupDoc({ withNote: true });
  const app = buildApp(db);
  await app.start();

  await dispatch(app, ALICE, 'tab-a', 'origin', 'origin-replace');
  assert.equal(liveText(db), 'hallo world');
  // Bob inserts X BEFORE alice's region, then deletes his own X — a tombstone
  // that precedes alice's `hallo` run in RGA order.
  await dispatch(app, BOB, 'tab-b', 'bob-insert-before', 'collab-insert-before');
  assert.equal(liveText(db), 'Xhallo world');
  await dispatch(app, BOB, 'tab-b', 'bob-delete-x', 'collab-delete-x');
  assert.equal(liveText(db), 'hallo world', 'bob removed his own X (tombstone remains)');

  // Alice's undo must APPLY (restore 'hello'), never degrade to a noop.
  await move(app, 'undo', ALICE, 'tab-a', 'alice-undo');
  assert.equal(liveText(db), 'hello world', 'the undo applied despite the tombstone before the target region');
  const undoFact = JSON.parse(db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-undo'").get().fact);
  assert.equal(undoFact.linkage.outcome, 'applied', 'the move was APPLIED, not a whole-compound noop');
  assert.deepEqual(liveMemberships(db, 'note-1'), [[0, 5]], 'same-ID memberships restored');
  db.close();
});
test('durable declaration fingerprint matches replay identity for an access-only protecting family', async () => {
  const db = setupDoc({ withNote: false });
  const app = buildApp(db, { protecting: true });
  await app.start();
  await dispatch(app, ALICE, 'tab-a', 'guard-edit', 'collab-insert');

  const durable = JSON.parse(db.prepare("SELECT eventData FROM _Log WHERE actionId = 'guard-edit' AND eventType = 'CompDoc.body.operated'").get().eventData);
  const descriptor = app.entities.get('CompDoc').fields.body;
  const replayed = regionDeclarationFingerprint(regionDeclarationsFor(getAnnotatedTextCompiledMetadata(descriptor), descriptor));
  assert.equal(durable.operation.declarationFingerprint, replayed, 'the emitted event and replay resolve one declaration identity');
  assert.match(regionDeclarationsFor(getAnnotatedTextCompiledMetadata(descriptor), descriptor)
    .find((entry) => entry.annotationName === 'secret').accessPolicySource, /grant\(read\)/);
  db.close();
});

test('legacy pre-unification fingerprint is accepted for access-only protecting families', async () => {
  const db = setupDoc({ withNote: false });
  const app = buildApp(db, { protecting: true });
  await app.start();
  const descriptor = app.entities.get('CompDoc').fields.body;
  const declarations = regionDeclarationsFor(getAnnotatedTextCompiledMetadata(descriptor), descriptor);
  const current = regionDeclarationFingerprint(declarations);
  const legacy = legacyRegionDeclarationFingerprint(declarations);
  assert.notEqual(legacy, current, 'access-only secret family: legacy (no policy source) differs from current');
  assert.equal(declarationFingerprintMatches(current, declarations), true);
  assert.equal(declarationFingerprintMatches(legacy, declarations), true, 'stored pre-upgrade events must remain projectable');
  assert.equal(declarationFingerprintMatches('0'.repeat(64), declarations), false);
  db.close();
});

test('stored Form C (entity legacy) v16 event replays end-to-end through the projector', async () => {
  const db = setupDoc({ withNote: false });
  const app = buildApp(db, { protecting: true });
  await app.start();
  await dispatch(app, ALICE, 'tab-a', 'guard-edit', 'collab-insert');

  const emitted = JSON.parse(db.prepare("SELECT eventData FROM _Log WHERE actionId = 'guard-edit' AND eventType = 'CompDoc.body.operated'").get().eventData);
  const descriptor = app.entities.get('CompDoc').fields.body;
  const declarations = regionDeclarationsFor(getAnnotatedTextCompiledMetadata(descriptor), descriptor);
  const formCEvent = asLegacyFormCEvent(emitted, declarations);
  // The Form C fixture diverges from a current writer on its fingerprint;
  // a current-only replay would reject it (cf. the B-form replay test in
  // annotated-text-operated-v16.test.mjs).
  assert.notEqual(formCEvent.operation.declarationFingerprint, emitted.operation.declarationFingerprint);
  assert.equal(formCEvent.operation.declarationFingerprint, legacyRegionDeclarationFingerprint(declarations));
  db.close();

  const replayDb = setupDoc({ withNote: false, protecting: true });
  applyOperatedEvent(replayDb, formCEvent);
  assert.equal(
    replayDb.prepare('SELECT structure_version FROM CompDoc_body_state WHERE document_id = ?').get('doc-1').structure_version,
    2, 'the Form C event landed its write on replay',
  );
  assert.equal(liveText(replayDb), 'hello worlXd', 'the replayed insert applied to the seeded preimage');
  replayDb.close();
});

test('legacy fingerprint boundary: semantic changes reject B and C; Form C policy tradeoff is pinned', async () => {
  const db = setupDoc({ withNote: false });
  const app = buildApp(db, { protecting: true });
  await app.start();
  const descriptor = app.entities.get('CompDoc').fields.body;
  const declarations = regionDeclarationsFor(getAnnotatedTextCompiledMetadata(descriptor), descriptor);
  db.close();

  const storedB = reducerLegacyRegionDeclarationFingerprint(declarations);
  const storedC = legacyRegionDeclarationFingerprint(declarations);
  assert.notEqual(storedB, storedC, 'access-only secret policy separates Form B from Form C');
  assert.equal(declarationFingerprintMatches(storedB, structuredClone(declarations)), true);
  assert.equal(declarationFingerprintMatches(storedC, structuredClone(declarations)), true);

  const byName = (set, name) => set.find((entry) => entry.annotationName === name);
  const mutations = [
    ['placeholder', (set) => { byName(set, 'secret').placeholder = '[Other]'; }],
    ['field shape', (set) => { byName(set, 'note').fields = { title: { kind: 'text' } }; }],
    ['empty', (set) => { byName(set, 'note').empty = 'orphan'; }],
    ['cardinality', (set) => { byName(set, 'note').cardinality = 'one'; }],
    ['protects target', (set) => { byName(set, 'secret').protects = 'note'; }],
    ['annotationName', (set) => { byName(set, 'note').annotationName = 'memo'; }],
  ];
  for (const [name, mutate] of mutations) {
    const mutated = structuredClone(declarations);
    mutate(mutated);
    assert.equal(declarationFingerprintMatches(storedB, mutated), false, `${name} change must reject Form B`);
    assert.equal(declarationFingerprintMatches(storedC, mutated), false, `${name} change must reject Form C`);
  }

  // Deliberate Form C tradeoff: policy not bound for old events. Changing
  // accessPolicySource on the access-only (non-protects-string) secret
  // family still matches Form C, while Forms A and B keep the source and
  // therefore reject.
  const policyChanged = structuredClone(declarations);
  byName(policyChanged, 'secret').accessPolicySource = '() => grant(write)';
  assert.equal(
    declarationFingerprintMatches(storedC, policyChanged), true,
    'deliberate Form C tradeoff: policy not bound for old events',
  );
  assert.equal(declarationFingerprintMatches(storedB, policyChanged), false, 'Form B keeps policy sources');
  assert.equal(
    declarationFingerprintMatches(regionDeclarationFingerprint(declarations), policyChanged), false,
    'Form A keeps policy sources',
  );

  // On a protects-string family every form binds the policy source: Form C
  // only nullifies declarations whose protects is not a string.
  const protectsDeclarations = [{
    annotationName: 'vault', fields: {}, empty: 'delete', cardinality: 'many',
    protects: 'note', placeholder: '[Restricted]', accessPolicySource: '() => grant(read)',
  }];
  const protectsPolicyChanged = structuredClone(protectsDeclarations);
  protectsPolicyChanged[0].accessPolicySource = '() => grant(write)';
  const protectsForms = [
    ['A', regionDeclarationFingerprint(protectsDeclarations)],
    ['B', reducerLegacyRegionDeclarationFingerprint(protectsDeclarations)],
    ['C', legacyRegionDeclarationFingerprint(protectsDeclarations)],
  ];
  for (const [form, stored] of protectsForms) {
    assert.equal(declarationFingerprintMatches(stored, protectsDeclarations), true, `form ${form} accepts its own declaration set`);
    assert.equal(declarationFingerprintMatches(stored, protectsPolicyChanged), false, `protects-string policy change must reject form ${form}`);
  }
});

test('legacy fingerprint replay rejects a semantically changed declaration with zero writes', async () => {
  const db = setupDoc({ withNote: false });
  const app = buildApp(db, { protecting: true });
  await app.start();
  await dispatch(app, ALICE, 'tab-a', 'guard-edit', 'collab-insert');
  const emitted = JSON.parse(db.prepare("SELECT eventData FROM _Log WHERE actionId = 'guard-edit' AND eventType = 'CompDoc.body.operated'").get().eventData);
  const descriptor = app.entities.get('CompDoc').fields.body;
  const declarations = regionDeclarationsFor(getAnnotatedTextCompiledMetadata(descriptor), descriptor);
  const formCEvent = asLegacyFormCEvent(emitted, declarations);
  db.close();

  // Replay the Form C event against an entity whose only semantic change
  // is the secret placeholder: the stored legacy fingerprint no longer
  // matches any form, so projection must fail closed before any write.
  const replayDb = setupDoc({ withNote: false, protecting: true });
  assert.equal(replayDb.prepare('SELECT structure_version FROM CompDoc_body_state WHERE document_id = ?').get('doc-1').structure_version, 1);
  assert.throws(
    () => applyOperatedEvent(replayDb, formCEvent, { placeholder: '[Other]' }),
    /disagrees with operated event/,
  );
  assert.equal(
    replayDb.prepare('SELECT structure_version FROM CompDoc_body_state WHERE document_id = ?').get('doc-1').structure_version,
    1, 'the rejected replay performed no write',
  );
  assert.equal(liveText(replayDb), 'hello world', 'the rejected replay left the preimage untouched');
  replayDb.close();
});

test('Form C legacy fingerprint hex pin for an access-only declaration set', () => {
  // Hex pinned from the entity Form C legacy algorithm on origin/main
  // 6ea9d09a9894a59d23aae57eda6022e863d4ec91 (2026-12-13). The access-only
  // 'alpha' family carries a policy source that Form C nullifies; the
  // reducer's Form B helper keeps it, so the two digests must differ.
  const declarations = [
    { annotationName: 'Zulu', fields: {}, empty: 'delete', cardinality: 'many' },
    { annotationName: 'alpha', fields: { firstRef: { kind: 'ref' }, secondRef: { kind: 'ref' } }, empty: 'delete', cardinality: 'many', placeholder: '[Restricted]', accessPolicySource: '() => grant(read)' },
  ];
  const pinned = '8a24e9eb90762d7128b7924dfa380b9cb00a7f94896381f4c538f0e819251830';
  assert.equal(legacyRegionDeclarationFingerprint(declarations), pinned, 'entity Form C pin');
  assert.notEqual(reducerLegacyRegionDeclarationFingerprint(declarations), pinned, 'Form B keeps the access-only policy source');
  assert.equal(declarationFingerprintMatches(pinned, declarations), true);
});

test('a lost witness anchor becomes a durable noop instead of an internal throw', async () => {
  const db = setupDoc({ withNote: false });
  const app = buildApp(db);
  await app.start();

  await dispatch(app, ALICE, 'tab-a', 'origin', 'origin-identity-create');
  await move(app, 'undo', ALICE, 'tab-a', 'alice-undo');
  const row = db.prepare("SELECT eventData FROM _Log WHERE actionId = 'alice-undo' AND eventType = 'CompDoc.body.operated'").get();
  // Patch the canonical JSON text in place: a parse/stringify round trip does
  // not preserve the strict v16 canonical key order.
  const marker = row.eventData.indexOf('"witnessBefore":[');
  const fragment = '"basisFrontier":[["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",1]]';
  const within = row.eventData.slice(marker);
  const at = within.indexOf(fragment);
  const tampered = row.eventData.slice(0, marker)
    + within.slice(0, at)
    + '"basisFrontier":[["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",99]]'
    + within.slice(at + fragment.length);
  db.prepare("UPDATE _Log SET eventData = :eventData WHERE actionId = :actionId AND eventType = 'CompDoc.body.operated'")
    .run({ eventData: tampered, actionId: 'alice-undo' });

  const redone = await move(app, 'redo', ALICE, 'tab-a', 'alice-redo');
  assert.equal(redone.ok, true, JSON.stringify(redone));
  assert.deepEqual(redone.events, []);
  const fact = JSON.parse(db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-redo'").get().fact);
  assert.equal(fact.linkage.outcome, 'noop', 'a lost anchor is a whole-move noop, not an internal throw');
  db.close();
});

test('undo of a removed annotation is a durable noop, not an invalid-input throw', async () => {
  const db = setupDoc({ withNote: false });
  const app = buildApp(db);
  await app.start();

  await dispatch(app, ALICE, 'tab-a', 'origin', 'origin-identity-create');
  await dispatch(app, BOB, 'tab-b', 'bob-remove', 'collab-remove-note2');
  assert.equal(liveMemberships(db, 'note-2'), null);

  const undone = await move(app, 'undo', ALICE, 'tab-a', 'alice-undo');
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.deepEqual(undone.events, []);
  const fact = JSON.parse(db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-undo'").get().fact);
  assert.equal(fact.linkage.outcome, 'noop');
  db.close();
});
