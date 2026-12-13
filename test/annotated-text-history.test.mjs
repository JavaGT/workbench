import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import workbench, { annotatedText, annotation, protectingAnnotation, durableHistory, entity, executeDDL, executeFrameworkDDL, grant, ref, read, scope, write, everyone } from '../build/internal.mjs';
import { materializeText, restoreTextFamily } from '../build/annotated-text-continuous.mjs';
import { withAuthoringBinding } from './annotated-text-authoring-fixture.mjs';

function declaration(fieldAccess = () => grant(read, write), annotations) {
  const Project = entity('Project', { owner: ref('User'), grant: [scope(() => everyone()).can(() => grant(read, write))] });
  const families = annotations ?? [annotation('comment', { empty: 'delete' }), annotation('memo', { empty: 'orphan' })];
  const Document = entity('HistoryDocument', { project: ref('Project'), owner: ref('User'), body: annotatedText({ project: 'project', owner: 'owner', annotations: families }).can(fieldAccess), grant: [scope(() => everyone()).can(() => grant(read, write))] });
  return { Project, Document };
}

async function setup(fieldAccess, source = { text: 'hello' }, annotations) {
  const db = new DatabaseSync(':memory:'); const { Project, Document } = declaration(fieldAccess, annotations);
  executeFrameworkDDL(db); db.exec("CREATE TABLE User (id TEXT PRIMARY KEY); INSERT INTO User VALUES ('alice'), ('bob')"); executeDDL(Project, db); db.exec("INSERT INTO Project VALUES ('p1', 'alice')"); executeDDL(Document, db);
  const app = workbench({ db, entities: [Project, Document], history: durableHistory({ authorize: () => true, actions: {} }) }); await app.start();
  const created = await app.dispatch({ actionId: 'create', type: 'HistoryDocument.create', principal: { type: 'user', id: 'alice' }, payload: { id: 'd1', project: 'p1', owner: 'alice', body: { version: 1, blocks: [{ text: source.text }], ...(source.ranges ? { ranges: source.ranges } : {}) } } });
  assert.equal(created.ok, true, created.failure?.message);
  return { app, db, Document: app.entities.get('HistoryDocument') };
}

async function insert(ctx, actionId, principal, session, offset, text) {
  const row = ctx.db.prepare('SELECT * FROM HistoryDocument WHERE id = ?').get('d1');
  const binding = await withAuthoringBinding({ db: ctx.db, entity: ctx.Document, Document: ctx.Document, row, principal, fieldName: 'body', descriptor: ctx.Document.fields.body });
  return ctx.app.dispatch({ actionId, principal, scope: 'Project:p1', history: { session }, type: 'HistoryDocument.body.operation', payload: { version: 9, id: 'd1', authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: actionId }, edit: { kind: 'text.insert', at: { positionToken: binding.documentPositionToken, offset, affinity: 'right' }, text } } });
}

async function replace(ctx, actionId, principal, session, from, to, text) {
  const row = ctx.db.prepare('SELECT * FROM HistoryDocument WHERE id = ?').get('d1');
  const binding = await withAuthoringBinding({ db: ctx.db, entity: ctx.Document, Document: ctx.Document, row, principal, fieldName: 'body', descriptor: ctx.Document.fields.body });
  return ctx.app.dispatch({ actionId, principal, scope: 'Project:p1', history: { session }, type: 'HistoryDocument.body.operation', payload: { version: 9, id: 'd1', authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: actionId }, edit: { kind: 'text.replace', from: { positionToken: binding.documentPositionToken, offset: from, affinity: 'right' }, to: { positionToken: binding.documentPositionToken, offset: to, affinity: 'right' }, text } } });
}

async function deleteRange(ctx, actionId, principal, session, from, to) {
  const row = ctx.db.prepare('SELECT * FROM HistoryDocument WHERE id = ?').get('d1');
  const binding = await withAuthoringBinding({ db: ctx.db, entity: ctx.Document, Document: ctx.Document, row, principal, fieldName: 'body', descriptor: ctx.Document.fields.body });
  return ctx.app.dispatch({ actionId, principal, scope: 'Project:p1', history: { session }, type: 'HistoryDocument.body.operation', payload: { version: 9, id: 'd1', authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: actionId }, edit: { kind: 'text.delete', from: { positionToken: binding.documentPositionToken, offset: from, affinity: 'right' }, to: { positionToken: binding.documentPositionToken, offset: to, affinity: 'right' } } } });
}

async function applyAnnotation(ctx, actionId, principal, session, annotation, from, to) {
  const row = ctx.db.prepare('SELECT * FROM HistoryDocument WHERE id = ?').get('d1');
  const binding = await withAuthoringBinding({ db: ctx.db, entity: ctx.Document, Document: ctx.Document, row, principal, fieldName: 'body', descriptor: ctx.Document.fields.body });
  return ctx.app.dispatch({ actionId, principal, scope: 'Project:p1', history: { session }, type: 'HistoryDocument.body.operation', payload: { version: 9, id: 'd1', authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: actionId }, edit: { kind: 'annotation.apply', annotation, from: { positionToken: binding.documentPositionToken, offset: from, affinity: 'left' }, to: { positionToken: binding.documentPositionToken, offset: to, affinity: 'right' } } } });
}

async function move(ctx, operation, actionId, principal = { type: 'user', id: 'alice' }, session = 'tab-a') {
  const cursor = await ctx.app.history.cursor({ scope: 'Project:p1', principal, session });
  return ctx.app.history[operation]({ scope: 'Project:p1', principal, session, actionId, revision: cursor.revision });
}

function text(ctx) {
  const state = ctx.db.prepare('SELECT family_checkpoint FROM HistoryDocument_body_state WHERE document_id = ?').get('d1');
  return materializeText(restoreTextFamily(JSON.parse(state.family_checkpoint)));
}

test('undo and redo compensate only Alice insertion after Bob edits', async (t) => {
  const c = await setup(); t.after(() => { c.app.shutdown(); c.db.close(); });
  assert.equal((await insert(c, 'alice-insert', { type: 'user', id: 'alice' }, 'tab-a', 5, ' A')).ok, true);
  assert.equal((await insert(c, 'bob-insert', { type: 'user', id: 'bob' }, 'tab-b', 0, 'B ')).ok, true);
  assert.equal(text(c), 'B hello A');
  const original = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-insert'").get().fact);
  assert.equal(original.kind, 'annotated-text.contribution'); assert.equal(JSON.stringify(original).includes('tables'), false);
  const undone = await move(c, 'undo', 'alice-undo'); assert.equal(undone.ok, true, JSON.stringify(undone)); assert.equal(text(c), 'B hello');
  const undoFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'alice-undo'").get().fact);
  assert.equal(undoFact.linkage.outcome, 'applied'); assert.equal(undone.events[0].data.operation.operation[5][0], 'delete');
  assert.equal((await move(c, 'undo', 'alice-undo')).deduped, true);
  const redone = await move(c, 'redo', 'alice-redo'); assert.equal(redone.ok, true); assert.equal(text(c), 'B hello A');
  assert.notDeepEqual(redone.events[0].data.operation.operation[2], original.contribution.opId);
  assert.equal((await move(c, 'undo', 'alice-undo-again')).ok, true); assert.equal(text(c), 'B hello');
  assert.deepEqual((await c.app.history.cursor({ scope: 'Project:p1', principal: { type: 'user', id: 'alice' }, session: 'tab-a' })).undo, 0);
});

test('native delete is eligible and undo/redo restores only its contribution', async (t) => {
  const c = await setup(); t.after(() => { c.app.shutdown(); c.db.close(); });
  await insert(c, 'alice-insert', { type: 'user', id: 'alice' }, 'tab-a', 5, '!');
  assert.equal((await c.app.history.cursor({ scope: 'Project:p1', principal: { type: 'user', id: 'bob' }, session: 'tab-a' })).undo, 0);
  assert.equal((await c.app.history.cursor({ scope: 'Project:p1', principal: { type: 'user', id: 'alice' }, session: 'other' })).undo, 0);
  const row = c.db.prepare('SELECT * FROM HistoryDocument WHERE id = ?').get('d1'); const principal = { type: 'user', id: 'alice' };
  const binding = await withAuthoringBinding({ db: c.db, entity: c.Document, Document: c.Document, row, principal, fieldName: 'body', descriptor: c.Document.fields.body });
  const token = binding.documentPositionToken;
  const deleted = await c.app.dispatch({ actionId: 'delete', principal, scope: 'Project:p1', history: { session: 'tab-a' }, type: 'HistoryDocument.body.operation', payload: { version: 9, id: 'd1', authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: 'delete' }, edit: { kind: 'text.delete', from: { positionToken: token, offset: 0, affinity: 'right' }, to: { positionToken: token, offset: 1, affinity: 'right' } } } });
  assert.equal(deleted.ok, true, deleted.failure?.message);
  assert.equal(text(c), 'ello!');
  assert.equal((await c.app.history.cursor({ scope: 'Project:p1', principal, session: 'tab-a' })).undo, 2);
  const undone = await move(c, 'undo', 'delete-undo');
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.equal(text(c), 'hello!');
  const redone = await move(c, 'redo', 'delete-redo');
  assert.equal(redone.ok, true, JSON.stringify(redone));
  assert.equal(text(c), 'ello!');
});

test('native replace undo/redo preserves collaborator edits across a fresh-identity chain', async (t) => {
  const c = await setup(); t.after(() => { c.app.shutdown(); c.db.close(); });
  const alice = { type: 'user', id: 'alice' };
  const bob = { type: 'user', id: 'bob' };
  assert.equal((await replace(c, 'alice-replace', alice, 'tab-a', 0, 5, 'hallo')).ok, true);
  assert.equal(text(c), 'hallo');
  assert.equal((await insert(c, 'bob-insert', bob, 'tab-b', 5, '!')).ok, true);
  assert.equal(text(c), 'hallo!');

  const undone = await move(c, 'undo', 'replace-undo');
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.equal(text(c), 'hello!');
  const redone = await move(c, 'redo', 'replace-redo');
  assert.equal(redone.ok, true, JSON.stringify(redone));
  assert.equal(text(c), 'hallo!');
  const undoneAgain = await move(c, 'undo', 'replace-undo-again');
  assert.equal(undoneAgain.ok, true, JSON.stringify(undoneAgain));
  assert.equal(text(c), 'hello!');
});

test('native delete/replace restores deleted and orphaned annotation identities atomically', async (t) => {
  const c = await setup(undefined, {
    text: 'hello world',
    ranges: [
      { annotationId: 'comment-1', family: 'comment', start: 6, end: 11, fields: {} },
      { annotationId: 'memo-1', family: 'memo', start: 0, end: 5, fields: {} },
    ],
  });
  t.after(() => { c.app.shutdown(); c.db.close(); });
  const alice = { type: 'user', id: 'alice' };
  const annotationState = (id) => ({
    row: c.db.prepare('SELECT COUNT(*) AS n FROM HistoryDocument_body_annotation WHERE id = ?').get(id).n,
    memberships: c.db.prepare('SELECT COUNT(*) AS n FROM HistoryDocument_body_membership WHERE annotation_id = ?').get(id).n,
    orphans: c.db.prepare('SELECT COUNT(*) AS n FROM HistoryDocument_body_annotation_orphan_state WHERE annotation_id = ?').get(id).n,
  });

  assert.equal((await deleteRange(c, 'delete-world', alice, 'tab-a', 6, 11)).ok, true);
  assert.deepEqual(annotationState('comment-1'), { row: 0, memberships: 0, orphans: 0 });
  assert.equal((await move(c, 'undo', 'delete-world-undo')).ok, true);
  assert.equal(text(c), 'hello world');
  assert.deepEqual(annotationState('comment-1'), { row: 1, memberships: 1, orphans: 0 });
  assert.equal((await move(c, 'redo', 'delete-world-redo')).ok, true);
  assert.deepEqual(annotationState('comment-1'), { row: 0, memberships: 0, orphans: 0 });

  assert.equal((await deleteRange(c, 'delete-hello', alice, 'tab-a', 0, 5)).ok, true);
  assert.deepEqual(annotationState('memo-1'), { row: 1, memberships: 0, orphans: 1 });
  assert.equal((await move(c, 'undo', 'delete-hello-undo')).ok, true);
  assert.equal(text(c), 'hello ');
  assert.deepEqual(annotationState('memo-1'), { row: 1, memberships: 1, orphans: 0 });
  assert.equal((await move(c, 'redo', 'delete-hello-redo')).ok, true);
  assert.deepEqual(annotationState('memo-1'), { row: 1, memberships: 0, orphans: 1 });
});

test('native delete/replace undo restores a protecting family and its protected edge', async (t) => {
  const annotations = [
    annotation('coding'),
    protectingAnnotation('confidential', { protects: 'coding', placeholder: '[REDACTED]', access: () => grant(read) }),
  ];
  const c = await setup(undefined, {
    text: 'hello world',
    ranges: [{ annotationId: 'coding-1', family: 'coding', start: 0, end: 11, fields: {} }],
  }, annotations);
  t.after(() => { c.app.shutdown(); c.db.close(); });
  const alice = { type: 'user', id: 'alice' };
  const edges = () => c.db.prepare('SELECT annotation_id, target_annotation_id FROM HistoryDocument_body_annotation_protected_target ORDER BY annotation_id').all()
    .map((row) => ({ annotation_id: row.annotation_id, target_annotation_id: row.target_annotation_id }));
  const rowCount = (id) => c.db.prepare('SELECT COUNT(*) AS n FROM HistoryDocument_body_annotation WHERE id = ?').get(id).n;
  const protectedEdge = [{ annotation_id: 'secret-1', target_annotation_id: 'coding-1' }];

  const protectedAction = await applyAnnotation(c, 'apply-protection', alice, 'tab-a', { id: 'secret-1', family: 'confidential', fields: {}, protectedTargetIds: ['coding-1'] }, 0, 11);
  assert.equal(protectedAction.ok, true, protectedAction.failure?.message);
  assert.deepEqual(edges(), protectedEdge);

  assert.equal((await deleteRange(c, 'delete-protected', alice, 'tab-a', 0, 11)).ok, true);
  assert.equal(text(c), '');
  assert.deepEqual(edges(), []);

  const undone = await move(c, 'undo', 'delete-protected-undo');
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.equal(text(c), 'hello world');
  assert.equal(rowCount('coding-1'), 1);
  assert.equal(rowCount('secret-1'), 1);
  assert.deepEqual(edges(), protectedEdge);
  const fact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'delete-protected-undo'").get().fact);
  assert.equal(fact.linkage.outcome, 'applied');
  assert.equal(fact.noop, null, JSON.stringify(fact));

  const redone = await move(c, 'redo', 'delete-protected-redo');
  assert.equal(redone.ok, true, JSON.stringify(redone));
  assert.equal(text(c), '');
  assert.deepEqual(edges(), []);

  const undoneAgain = await move(c, 'undo', 'delete-protected-undo-again');
  assert.equal(undoneAgain.ok, true, JSON.stringify(undoneAgain));
  assert.equal(text(c), 'hello world');
  assert.deepEqual(edges(), protectedEdge);
});

test('native undo restores protected edges when the protector id sorts before its target', async (t) => {
  const annotations = [
    annotation('coding'),
    protectingAnnotation('confidential', { protects: 'coding', placeholder: '[REDACTED]', access: () => grant(read) }),
  ];
  const c = await setup(undefined, {
    text: 'hello world',
    ranges: [{ annotationId: 'zzz-target', family: 'coding', start: 0, end: 5, fields: {} }],
  }, annotations);
  t.after(() => { c.app.shutdown(); c.db.close(); });
  const alice = { type: 'user', id: 'alice' };
  const protection = await applyAnnotation(c, 'apply-protection', alice, 'tab-a', { id: 'aaa-protector', family: 'confidential', fields: {}, protectedTargetIds: ['zzz-target'] }, 0, 5);
  assert.equal(protection.ok, true, protection.failure?.message);
  assert.equal((await deleteRange(c, 'delete-reversed-ids', alice, 'tab-a', 0, 5)).ok, true);

  const undone = await move(c, 'undo', 'delete-reversed-ids-undo');
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.equal(text(c), 'hello world');
  assert.deepEqual(
    c.db.prepare('SELECT annotation_id, target_annotation_id FROM HistoryDocument_body_annotation_protected_target ORDER BY annotation_id').all()
      .map((row) => ({ annotation_id: row.annotation_id, target_annotation_id: row.target_annotation_id })),
    [{ annotation_id: 'aaa-protector', target_annotation_id: 'zzz-target' }],
  );
});

test('native replace undo is a durable no-op when a collaborator deletes its replacement', async (t) => {
  const c = await setup(); t.after(() => { c.app.shutdown(); c.db.close(); });
  const alice = { type: 'user', id: 'alice' };
  const bob = { type: 'user', id: 'bob' };
  assert.equal((await replace(c, 'alice-replace', alice, 'tab-a', 0, 5, 'hallo')).ok, true);
  assert.equal((await deleteRange(c, 'bob-delete', bob, 'tab-b', 1, 2)).ok, true);
  assert.equal(text(c), 'hllo');
  const undone = await move(c, 'undo', 'replace-noop-undo');
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.deepEqual(undone.events, []);
  assert.equal(text(c), 'hllo');
  const noopFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'replace-noop-undo'").get().fact);
  assert.equal(noopFact.linkage.outcome, 'noop');
  assert.equal(typeof noopFact.noop.code, 'string');
  assert.match(noopFact.noop.reason, /.+/);
  const redone = await move(c, 'redo', 'replace-noop-redo');
  assert.equal(redone.ok, true, JSON.stringify(redone));
  assert.deepEqual(redone.events, []);
  assert.equal(text(c), 'hllo');
});

test('compensation is not a public action', async (t) => {
  const c = await setup(); t.after(() => { c.app.shutdown(); c.db.close(); });
  const result = await c.app.dispatch({
    actionId: 'forged-compensation', principal: { type: 'user', id: 'alice' }, scope: 'Project:p1',
    type: 'HistoryDocument.body.compensate',
    payload: { version: 1, id: 'd1', history: { version: 1, rootActionId: 'x', targetActionId: 'x', direction: 'undo' } },
  });
  assert.equal(result.ok, false);
  assert.equal(text(c), 'hello');
  assert.equal(c.db.prepare("SELECT COUNT(*) AS count FROM _ActionReceipt WHERE actionId = 'forged-compensation'").get().count, 0);
});

test('undo and redo retain a durable no-op when another action deleted the contribution', async (t) => {
  const c = await setup(); t.after(() => { c.app.shutdown(); c.db.close(); });
  const alice = { type: 'user', id: 'alice' };
  assert.equal((await insert(c, 'alice-insert', alice, 'tab-a', 5, '!')).ok, true);
  const row = c.db.prepare('SELECT * FROM HistoryDocument WHERE id = ?').get('d1');
  const binding = await withAuthoringBinding({ db: c.db, entity: c.Document, Document: c.Document, row, principal: { type: 'user', id: 'bob' }, fieldName: 'body', descriptor: c.Document.fields.body });
  const token = binding.documentPositionToken;
  const deleted = await c.app.dispatch({ actionId: 'bob-delete', principal: { type: 'user', id: 'bob' }, scope: 'Project:p1', type: 'HistoryDocument.body.operation', payload: { version: 9, id: 'd1', authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: 'bob-delete' }, edit: { kind: 'text.delete', from: { positionToken: token, offset: 5, affinity: 'right' }, to: { positionToken: token, offset: 6, affinity: 'right' } } } });
  assert.equal(deleted.ok, true, deleted.failure?.message);
  const undone = await move(c, 'undo', 'alice-noop-undo');
  assert.equal(undone.ok, true); assert.deepEqual(undone.events, []);
  assert.equal(c.db.prepare("SELECT historyOutcome FROM _ActionReceipt WHERE actionId = 'alice-noop-undo'").get().historyOutcome, 'noop');
  const redone = await move(c, 'redo', 'alice-noop-redo');
  assert.equal(redone.ok, true); assert.deepEqual(redone.events, []);
  assert.equal(c.db.prepare("SELECT historyOutcome FROM _ActionReceipt WHERE actionId = 'alice-noop-redo'").get().historyOutcome, 'noop');
  assert.equal(text(c), 'hello');
});

test('history reconstructs a compensation chain from durable receipts', async (t) => {
  const c = await setup(); t.after(() => { c.app.shutdown(); c.db.close(); });
  assert.equal((await insert(c, 'alice-insert', { type: 'user', id: 'alice' }, 'tab-a', 5, '!')).ok, true);
  assert.equal((await move(c, 'undo', 'alice-undo')).ok, true);
  c.db.exec('DELETE FROM _HistoryCursor');
  const cursor = await c.app.history.cursor({ scope: 'Project:p1', principal: { type: 'user', id: 'alice' }, session: 'tab-a' });
  assert.deepEqual({ undo: cursor.undo, redo: cursor.redo }, { undo: 0, redo: 1 });
  assert.equal((await c.app.history.redo({ scope: 'Project:p1', principal: { type: 'user', id: 'alice' }, session: 'tab-a', actionId: 'alice-redo', revision: cursor.revision })).ok, true);
  assert.equal(text(c), 'hello!');
});

test('identity replace undo/redo stays a text no-op across repeated cycles', async (t) => {
  const c = await setup(); t.after(() => { c.app.shutdown(); c.db.close(); });
  const alice = { type: 'user', id: 'alice' };
  const replaced = await replace(c, 'identity-replace', alice, 'tab-a', 0, 5, 'hello');
  assert.equal(replaced.ok, true, JSON.stringify(replaced));

  const undone = await move(c, 'undo', 'identity-undo');
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.equal(text(c), 'hello');
  assert.equal(undone.events[0].data.operation.text.kind, 'none');
  const undoFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'identity-undo'").get().fact);
  assert.equal(undoFact.linkage.outcome, 'applied');

  // The undo's v16 event has text.kind 'none' (no insert scalars). Redo must
  // reverse it as another no-op, not mistake it for a delete-only gap and
  // re-insert the covered text.
  const redone = await move(c, 'redo', 'identity-redo');
  assert.equal(redone.ok, true, JSON.stringify(redone));
  assert.equal(text(c), 'hello');
  assert.equal(redone.events[0].data.operation.text.kind, 'none');

  const undoneAgain = await move(c, 'undo', 'identity-undo-again');
  assert.equal(undoneAgain.ok, true, JSON.stringify(undoneAgain));
  assert.equal(text(c), 'hello');
  assert.equal(undoneAgain.events[0].data.operation.text.kind, 'none');
});

test('native undo verifies declared ref prerequisites and rejects a forged table probe', async (t) => {
  const annotations = [annotation('link', { fields: { target: ref('Project') } })];
  const c = await setup(undefined, {
    text: 'hello world',
    ranges: [{ annotationId: 'link-1', family: 'link', start: 0, end: 5, fields: { target: 'p1' } }],
  }, annotations);
  t.after(() => { c.app.shutdown(); c.db.close(); });
  const alice = { type: 'user', id: 'alice' };
  const linkRows = () => c.db.prepare('SELECT annotation_id, target FROM HistoryDocument_body_annotation_link').all()
    .map((row) => ({ annotation_id: row.annotation_id, target: row.target }));

  assert.deepEqual(linkRows(), [{ annotation_id: 'link-1', target: 'p1' }]);
  assert.equal((await deleteRange(c, 'delete-link', alice, 'tab-a', 0, 5)).ok, true);
  assert.deepEqual(linkRows(), []);
  const origin = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'delete-link'").get().fact);
  assert.deepEqual(origin.deleteFact.contribution.annotations[0].prerequisites, [{ entity: 'Project', id: 'p1' }]);

  const undone = await move(c, 'undo', 'delete-link-undo');
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.equal(text(c), 'hello world');
  assert.deepEqual(linkRows(), [{ annotation_id: 'link-1', target: 'p1' }]);

  // A durable fact may not turn the prerequisite check into a probe of an
  // arbitrary (framework) table.
  assert.equal((await deleteRange(c, 'delete-link-forged', alice, 'tab-a', 0, 5)).ok, true);
  const forged = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'delete-link-forged'").get().fact);
  forged.deleteFact.contribution.annotations[0].prerequisites = [{ entity: '_ActionReceipt', id: 'p1' }];
  c.db.prepare('UPDATE _PrivateActionFact SET fact = ? WHERE actionId = ?').run(JSON.stringify(forged), 'delete-link-forged');
  const noopUndo = await move(c, 'undo', 'delete-link-forged-undo');
  assert.equal(noopUndo.ok, true, JSON.stringify(noopUndo));
  assert.deepEqual(noopUndo.events, []);
  assert.equal(text(c), ' world');
  const noopFact = JSON.parse(c.db.prepare("SELECT fact FROM _PrivateActionFact WHERE actionId = 'delete-link-forged-undo'").get().fact);
  assert.equal(noopFact.linkage.outcome, 'noop');
  assert.match(noopFact.noop.reason, /not a declared annotation ref target/);
});
