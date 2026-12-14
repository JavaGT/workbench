import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import workbench, {
  admin, annotatedText, annotatedTextCreateAction, annotation,
  deny, entity, everyone, exportAnnotatedText, grant, map, measurement, read, readAnnotatedTextForRecipient, ref,
  registerAnnotatedTextContract, registerAnnotatedTextStructuralExtension, scope, write,
} from '../build/index.mjs';
import { executeDDL, executeFrameworkDDL } from '../build/internal.mjs';
import { projectAnnotatedTextSnapshot } from '../build/annotated-text-snapshot.mjs';

const principal = (id) => ({ type: 'user', id, attributes: {} });
registerAnnotatedTextContract('exportAuthorizationMeasurement', Object.freeze({ kind: 'measurement' }));
registerAnnotatedTextStructuralExtension('exportAuthorizationMeasurement', Object.freeze({
  version: 1,
  validate: function validate() {},
}));

test('canonical export is bound to the declared owning Project and its current admin capability', async (t) => {
  const db = new DatabaseSync(':memory:');
  executeFrameworkDDL(db);
  db.exec("CREATE TABLE User (id TEXT PRIMARY KEY); INSERT INTO User VALUES ('project-owner'), ('editor'), ('outsider'), ('successor')");

  const Project = entity('ExportProject', {
    owner: ref('User', { role: 'owner' }),
    editors: map(ref('User'), { role: ['editor'] }),
    grant: [scope(() => everyone()).can(async ({ is }) => {
      if (await is.owner()) return grant(read, write, admin);
      return (await is.editor()) ? grant(read, write) : deny('not a project member');
    })],
  });
  const Transcript = entity('ExportTranscript', {
    project: ref(Project),
    owner: ref('User', { role: 'owner' }),
    body: annotatedText({
      project: 'project', owner: 'owner', annotations: [annotation('note')],
      measurements: [measurement('words', { extension: 'exportAuthorizationMeasurement' })],
    }),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  executeDDL(Project, db);
  executeDDL(Transcript, db);
  db.exec("INSERT INTO ExportProject (id, owner) VALUES ('p1', 'project-owner'), ('p2', 'project-owner')");
  db.exec("INSERT INTO ExportProject_editors (ExportProject_id, member_id, role) VALUES ('p1', 'editor', 'editor')");

  const app = workbench({ db, entities: [Project, Transcript] });
  await app.start();
  t.after(async () => { await app.shutdown(); db.close(); });
  const created = await app.dispatch({
    actionId: 'create-editor-owned-transcript',
    principal: principal('project-owner'),
    scope: 'ExportProject:p1',
    ...annotatedTextCreateAction(Transcript, Transcript.body, {
      id: 'd1', projectId: 'p1', ownerId: 'editor',
      source: {
        text: 'canonical text',
        measurements: [{ family: 'words', payload: { provider: 'local', originalToken: 'canonical', start: 0, end: 9 } }],
      },
    }),
  });
  assert.equal(created.ok, true, created.failure?.message);

  const request = {
    app, entity: Transcript, field: Transcript.body, documentId: 'd1',
    expectedOwningScope: { entity: Project, id: 'p1' },
  };
  const exported = await exportAnnotatedText({ ...request, principal: principal('project-owner') });
  assert.equal(exported.kind, 'workbench.annotatedText.canonical');
  assert.equal(exported.version, 1);
  assert.equal(exported.text, 'canonical text');
  assert.equal(Object.hasOwn(exported, 'blocks'), false);
  assert.ok(Array.isArray(exported.ranges));
  assert.ok(Array.isArray(exported.annotations));
  assert.ok(Array.isArray(exported.orphans));
  assert.deepEqual(exported.measurements.map(({ family, payload }) => ({ family, payload })), [
    { family: 'words', payload: { provider: 'local', originalToken: 'canonical', start: 0, end: 9 } },
  ]);
  assert.equal(JSON.stringify(exported).includes('checkpoint'), false);
  assert.equal(JSON.stringify(exported).includes('operation'), false);

  const recipientRead = await readAnnotatedTextForRecipient({ ...request, principal: principal('editor') });
  assert.equal(recipientRead.kind, 'snapshot');
  assert.equal(typeof recipientRead.owningScopeCursor, 'number');
  assert.equal(Object.hasOwn(recipientRead, 'cursor'), false);
  assert.equal(recipientRead.document.kind, 'workbench.annotatedText.recipient');
  assert.equal(recipientRead.document.text, 'canonical text');
  assert.equal(Object.hasOwn(recipientRead.document, 'blocks'), false);
  assert.ok(Object.isFrozen(recipientRead));
  assert.ok(Object.isFrozen(recipientRead.document));
  await assert.rejects(exportAnnotatedText({ ...request, principal: principal('editor') }), /owning scope admin authorization failed/);
  assert.deepEqual(
    await readAnnotatedTextForRecipient({ ...request, expectedOwningScope: { entity: Project, id: 'p2' }, principal: principal('editor') }),
    await readAnnotatedTextForRecipient({ ...request, documentId: 'missing', principal: principal('editor') }),
  );

  const recipient = await projectAnnotatedTextSnapshot({
    db, entity: Transcript, row: db.prepare('SELECT * FROM ExportTranscript WHERE id = ?').get('d1'),
    principal: principal('editor'), fieldName: 'body', descriptor: Transcript.fields.body,
  });
  assert.equal(recipient.text, 'canonical text');
  assert.equal(recipient.measurements.length, 1);

  await assert.rejects(exportAnnotatedText({ ...request, principal: principal('editor') }), /owning scope admin authorization failed/);
  await assert.rejects(exportAnnotatedText({ ...request, principal: principal('outsider') }), /owning scope admin authorization failed/);
  await assert.rejects(exportAnnotatedText({
    ...request,
    expectedOwningScope: { entity: Project, id: 'p2' },
    principal: principal('project-owner'),
  }), /owning scope does not match document/);

  db.prepare('UPDATE ExportProject SET owner = ? WHERE id = ?').run('successor', 'p1');
  await assert.rejects(exportAnnotatedText({ ...request, principal: principal('project-owner') }), /owning scope admin authorization failed/);

  db.prepare('UPDATE ExportProject SET owner = ? WHERE id = ?').run('project-owner', 'p1');
  db.prepare('INSERT INTO ExportTranscript_body_retired (document_id, generation, retired_at) VALUES (?, ?, ?)')
    .run('d1', 'retired-generation', new Date().toISOString());
  await assert.rejects(exportAnnotatedText({ ...request, principal: principal('project-owner') }), /document is retired/);
  assert.deepEqual(await readAnnotatedTextForRecipient({ ...request, principal: principal('editor') }), { kind: 'unavailable' });
});
