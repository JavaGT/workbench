// Edited-word overlap undo/redo — dispatch-level test (Decision 0025 policy 4).
//
// Tests the post-commit-effects gate and the undo/redo compensation path for
// overlap side effects. Uses the real dispatch pipeline including the
// post-commit-effects private-fact gate.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import workbench, {
  annotatedText, annotation, boolean, durableHistory, entity, everyone, executeDDL, executeFrameworkDDL,
  grant, number, protectingAnnotation, read, ref, scope, write,
} from '../build/internal.mjs';
import { withAuthoringBinding } from './annotated-text-authoring-fixture.mjs';

const SCOPE = 'Project:p1';
const ALICE = { type: 'user', id: 'alice' };
const PREFIX = 'OverlapDoc_body';

function declaration() {
  const Project = entity('Project', {
    owner: ref('User'),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  const Document = entity('OverlapDoc', {
    project: ref('Project'),
    owner: ref('User'),
    body: annotatedText({
      project: 'project', owner: 'owner',
      annotations: [
        // Timing-like family: editing over a word sets approximate=true
        annotation('timing', {
          appliesTo: 'text-range', cardinality: 'many',
          fields: { mediaStartMs: number(), mediaEndMs: number(), approximate: boolean() },
          empty: 'delete',
          editOverlap: { fields: { approximate: true } },
        }),
        // Uncertainty-like family: editing over a word removes the evidence
        annotation('uncertainty', {
          appliesTo: 'text-range', cardinality: 'many',
          fields: { confidence: number() },
          empty: 'delete',
          editOverlap: 'remove',
        }),
        // Protector over uncertainty annotations (test 3, #179): applied by
        // dispatch with protectedTargetIds naming the protected uncertainty.
        protectingAnnotation('confidential', {
          protects: 'uncertainty',
          access: async () => grant(read),
        }),
      ],
    }).can(() => grant(read, write)),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  return { Project, Document };
}

async function setup() {
  const db = new DatabaseSync(':memory:');
  const { Project, Document } = declaration();
  executeFrameworkDDL(db);
  db.exec("CREATE TABLE User (id TEXT PRIMARY KEY); INSERT INTO User VALUES ('alice')");
  executeDDL(Project, db);
  db.exec("INSERT INTO Project VALUES ('p1', 'alice')");
  executeDDL(Document, db);
  const app = workbench({ db, entities: [Project, Document], history: durableHistory({ authorize: () => true, actions: {} }) });
  await app.start();
  await app.dispatch({
    actionId: 'create', type: 'OverlapDoc.create', principal: ALICE,
    payload: { id: 'd1', project: 'p1', owner: 'alice', body: { version: 1, blocks: [{ text: 'hello world' }] } },
  });
  return { app, db, Document: app.entities.get('OverlapDoc') };
}

async function bindingFor(ctx) {
  const row = ctx.db.prepare('SELECT * FROM OverlapDoc WHERE id = ?').get('d1');
  return withAuthoringBinding({
    db: ctx.db, entity: ctx.Document, Document: ctx.Document, row,
    principal: ALICE, fieldName: 'body', descriptor: ctx.Document.fields.body,
  });
}

async function insert(ctx, actionId, offset, text, session = 'tab-a') {
  const binding = await bindingFor(ctx);
  return ctx.app.dispatch({
    actionId, principal: ALICE, scope: SCOPE, history: { session },
    type: 'OverlapDoc.body.operation',
    payload: {
      version: 9, id: 'd1',
      authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: actionId },
      edit: { kind: 'text.insert', at: { positionToken: binding.documentPositionToken, offset, affinity: 'right' }, text },
    },
  });
}

async function applyAnnotation(ctx, actionId, annotationId, family, fields, fromOffset, toOffset, protectedTargetIds) {
  const binding = await bindingFor(ctx);
  return ctx.app.dispatch({
    actionId, principal: ALICE, scope: SCOPE, history: { session: 'tab-a' },
    type: 'OverlapDoc.body.operation',
    payload: {
      version: 9, id: 'd1',
      authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: actionId },
      edit: {
        kind: 'annotation.apply',
        annotation: { id: annotationId, family, fields, ...(protectedTargetIds ? { protectedTargetIds } : {}) },
        from: { positionToken: binding.documentPositionToken, offset: fromOffset, affinity: 'left' },
        to: { positionToken: binding.documentPositionToken, offset: toOffset, affinity: 'right' },
      },
    },
  });
}

async function removeAnnotation(ctx, actionId, annotationId, session = 'tab-a') {
  const binding = await bindingFor(ctx);
  return ctx.app.dispatch({
    actionId, principal: ALICE, scope: SCOPE, history: { session },
    type: 'OverlapDoc.body.operation',
    payload: {
      version: 9, id: 'd1',
      authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: actionId },
      edit: { kind: 'annotation.remove', annotationId },
    },
  });
}

async function move(ctx, operation, actionId, session = 'tab-a') {
  const cursor = await ctx.app.history.cursor({ scope: SCOPE, principal: ALICE, session });
  return ctx.app.history[operation]({ scope: SCOPE, principal: ALICE, session, actionId, revision: cursor.revision });
}

function annotationIds(ctx) {
  const rows = ctx.db.prepare(`SELECT id, family FROM ${PREFIX}_annotation WHERE document_id = ?`).all('d1');
  return rows;
}

function _annotationField(ctx, annotationId, fieldName) {
  const row = ctx.db.prepare(`SELECT * FROM ${PREFIX}_annotation_timing WHERE annotation_id = ?`).get(annotationId);
  if (!row) return undefined;
  return row[fieldName];
}

test('overlap origin fact passes post-commit-effects gate', async (t) => {
  const c = await setup();
  t.after(() => { c.app.shutdown(); c.db.close(); });

  // Apply timing annotation over 'world' (offsets 6-11)
  const timing = await applyAnnotation(c, 'apply-timing', 't1', 'timing', { mediaStartMs: 1000, mediaEndMs: 2000, approximate: false }, 6, 11);
  assert.equal(timing.ok, true, timing.failure?.message);

  // Apply uncertainty annotation over 'hello' (offsets 0-5)
  const uncert = await applyAnnotation(c, 'apply-uncert', 'u1', 'uncertainty', { confidence: 0.5 }, 0, 5);
  assert.equal(uncert.ok, true, uncert.failure?.message);

  assert.equal(annotationIds(c).length, 2, 'both annotations exist');

  // Check total annotation count (should be 2)
  assert.equal(c.db.prepare(`SELECT COUNT(*) as count FROM ${PREFIX}_annotation WHERE document_id = ?`).get('d1').count, 2);

  // Insert strictly inside the uncertainty word ('hello', offsets 0-5) and
  // outside the timing range: a boundary insert at offset 0 produces no
  // overlap side effects at all, which is exactly the silent case #178 closes.
  const ins = await insert(c, 'inner-insert', 2, 'X');
  assert.equal(ins.ok, true, ins.failure?.message);

  // Check the origin fact
  const originFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'inner-insert'").get().fact);
  assert.equal(originFact.kind, 'annotated-text.contribution');

  // The insert lands inside the uncertainty range, so the origin fact MUST
  // carry overlap side-effect data (#178): fail loudly if overlap production
  // regresses instead of passing on an overlap-free fact. The gate check
  // itself is the dispatch ok:true above — a fact with any other shape is
  // rejected before it is stored, so reaching here with removals present
  // proves both production and admission.
  assert.ok(Array.isArray(originFact.overlapRemovals), `origin fact must carry overlapRemovals: ${JSON.stringify(Object.keys(originFact))}`);
  assert.ok(originFact.overlapRemovals.some((entry) => entry.annotationId === 'u1'), `overlapRemovals must remove u1: ${JSON.stringify(originFact.overlapRemovals)}`);
  assert.ok(Array.isArray(originFact.overlapPatches), 'origin fact must carry overlapPatches');
});

test('undo/redo of overlap edit preserves annotation evidence', async (t) => {
  const c = await setup();
  t.after(() => { c.app.shutdown(); c.db.close(); });

  // Apply uncertainty annotation over 'hello' (offsets 0-5)
  const uncert = await applyAnnotation(c, 'apply-uncert', 'u1', 'uncertainty', { confidence: 0.5 }, 0, 5);
  assert.equal(uncert.ok, true, uncert.failure?.message);

  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), true, 'uncertainty annotation exists');

  // Insert inside 'uncertainty' range (0-5) at offset 2 — triggers editOverlap removal
  const ins = await insert(c, 'inner-insert', 2, 'X');
  assert.equal(ins.ok, true, ins.failure?.message);

  // The insert lands strictly inside the uncertainty word, so overlap data
  // MUST have been produced (#178): fail loudly if it was not, instead of
  // early-returning past the undo/redo assertions below.
  const originFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'inner-insert'").get().fact);
  assert.ok(Array.isArray(originFact.overlapRemovals) && originFact.overlapRemovals.length > 0, `origin fact must carry non-empty overlapRemovals: ${JSON.stringify(Object.keys(originFact))}`);
  assert.ok(originFact.overlapRemovals.some((entry) => entry.annotationId === 'u1'), `overlapRemovals must remove u1: ${JSON.stringify(originFact.overlapRemovals)}`);

  // After insert: uncertainty gone
  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), false, 'uncertainty gone after edit');

  // UNDO — should restore evidence
  const undone = await move(c, 'undo', 'undo-insert');
  assert.equal(undone.ok, true, undone.failure?.message);

  const undoFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'undo-insert'").get().fact);
  assert.equal(undoFact.kind, 'annotated-text.compensation');
  assert.equal(undoFact.linkage.outcome, 'applied');
  assert.ok(Array.isArray(undoFact.overlapRemovals), 'undo fact carries overlapRemovals');

  // After undo: uncertainty restored
  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), true, 'uncertainty restored after undo');

  // REDO — should re-apply side effects
  const redone = await move(c, 'redo', 'redo-insert');
  assert.equal(redone.ok, true, redone.failure?.message);

  // After redo: uncertainty gone again
  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), false, 'uncertainty re-deleted after redo');
});

function protectedEdges(ctx) {
  return ctx.db.prepare(`SELECT annotation_id, target_annotation_id FROM ${PREFIX}_annotation_protected_target ORDER BY annotation_id, target_annotation_id`).all()
    .map((edge) => `${edge.annotation_id}->${edge.target_annotation_id}`);
}

test('undo of a remove-kind overlap edit restores protected-target edges (#179)', async (t) => {
  const c = await setup();
  t.after(() => { c.app.shutdown(); c.db.close(); });

  const timing = await applyAnnotation(c, 'apply-timing', 't1', 'timing', { mediaStartMs: 1000, mediaEndMs: 2000, approximate: false }, 6, 11);
  assert.equal(timing.ok, true, timing.failure?.message);
  const uncert = await applyAnnotation(c, 'apply-uncert', 'u1', 'uncertainty', { confidence: 0.5 }, 0, 5);
  assert.equal(uncert.ok, true, uncert.failure?.message);
  // c1 is a surviving protector holding a protected-target edge into u1,
  // created through the same dispatch annotation.apply path as u1 itself.
  const guard = await applyAnnotation(c, 'apply-guard', 'c1', 'confidential', {}, 0, 5, ['u1']);
  assert.equal(guard.ok, true, guard.failure?.message);

  assert.deepEqual(protectedEdges(c), ['c1->u1'], 'protector edge into u1 exists before the edit');

  // Insert strictly inside the uncertainty word: remove-kind overlap deletes u1.
  const ins = await insert(c, 'inner-insert', 2, 'X');
  assert.equal(ins.ok, true, ins.failure?.message);
  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), false, 'u1 gone after overlap edit');
  assert.deepEqual(protectedEdges(c), [], 'overlap deletion removes both incident edges');

  // The origin fact must capture the edges it is about to destroy.
  const originFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'inner-insert'").get().fact);
  const removal = originFact.overlapRemovals?.find((entry) => entry.annotationId === 'u1');
  assert.ok(removal, `origin fact must remove u1: ${JSON.stringify(originFact.overlapRemovals)}`);
  assert.deepEqual(removal.protectedTargetIds, [], 'capture records outgoing protected targets (uncertainty protects nothing)');
  assert.deepEqual(removal.protectorIds, ['c1'], 'capture records incoming protectors');

  // UNDO at dispatch level: annotation AND its incident edges come back.
  const undone = await move(c, 'undo', 'undo-insert');
  assert.equal(undone.ok, true, undone.failure?.message);
  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), true, 'u1 restored after undo');
  assert.equal(annotationIds(c).some((a) => a.id === 'c1'), true, 'protector survives undo');
  assert.deepEqual(protectedEdges(c), ['c1->u1'], 'protected-target edge intact after undo');

  // REDO: annotation and incident edges are removed again.
  const redone = await move(c, 'redo', 'redo-insert');
  assert.equal(redone.ok, true, redone.failure?.message);
  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), false, 'u1 re-deleted after redo');
  assert.deepEqual(protectedEdges(c), [], 'protected-target edges removed again after redo');
});

test('out-of-order targeted undo past a deleted protector fails closed atomically (#368)', async (t) => {
  const c = await setup();
  t.after(() => { c.app.shutdown(); c.db.close(); });

  const uncert = await applyAnnotation(c, 'apply-uncert', 'u1', 'uncertainty', { confidence: 0.5 }, 0, 5);
  assert.equal(uncert.ok, true, uncert.failure?.message);
  const guard = await applyAnnotation(c, 'apply-guard', 'c1', 'confidential', {}, 0, 5, ['u1']);
  assert.equal(guard.ok, true, guard.failure?.message);
  assert.deepEqual(protectedEdges(c), ['c1->u1'], 'protector edge into u1 exists before the edits');

  // Earlier edit (tab-a): insert inside u1 deletes u1 and captures protector c1.
  const ins = await insert(c, 'inner-insert', 2, 'X');
  assert.equal(ins.ok, true, ins.failure?.message);
  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), false, 'u1 gone after overlap edit');
  assert.equal(annotationIds(c).some((a) => a.id === 'c1'), true, 'protector survives the overlap edit');
  assert.deepEqual(protectedEdges(c), [], 'overlap deletion removes the incident edge');
  const originFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'inner-insert'").get().fact);
  const removal = originFact.overlapRemovals?.find((entry) => entry.annotationId === 'u1');
  assert.deepEqual(removal?.protectorIds, ['c1'], 'earlier edit captures protector c1 for undo');

  // Later edit (tab-b): delete the protector the captured edge points from.
  const deleted = await removeAnnotation(c, 'delete-protector', 'c1', 'tab-b');
  assert.equal(deleted.ok, true, deleted.failure?.message);
  assert.equal(annotationIds(c).some((a) => a.id === 'c1'), false, 'protector deleted by the later edit');

  const beforeUndoAnnotations = annotationIds(c);
  const beforeUndoEdges = protectedEdges(c);

  // Targeted undo of the earlier edit: tab-a undo still targets inner-insert
  // even though the tab-b deletion intervened. Re-inserting the captured
  // c1->u1 edge must fail closed (FK) instead of silently dropping the edge,
  // and the whole undo must roll back atomically.
  let undone;
  let undoError;
  try {
    undone = await move(c, 'undo', 'undo-out-of-order', 'tab-a');
  } catch (error) {
    undoError = error;
  }
  assert.ok(undoError || undone?.ok === false,
    `out-of-order undo past a deleted protector must fail closed, got ok=${undone?.ok} failure=${undone?.failure?.message ?? undoError}`);
  assert.deepEqual(annotationIds(c), beforeUndoAnnotations, 'failed undo is atomic: no annotation restored');
  assert.equal(annotationIds(c).some((a) => a.id === 'u1'), false, 'u1 not restored by the failed undo');
  assert.deepEqual(protectedEdges(c), beforeUndoEdges, 'failed undo leaves no partial edge rows');
});
