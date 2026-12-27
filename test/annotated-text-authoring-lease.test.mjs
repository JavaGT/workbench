// Releasing an authoring binding (#7562). Each server-side edit issues one
// lease. Without a release, a document refuses new bindings once 16 leases
// are live (24h TTL). These tests drive real v9 edits through `app.dispatch`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import workbench, {
  annotatedText, entity, everyone, executeDDL, executeFrameworkDDL, grant, read, ref, scope, write,
} from '../build/internal.mjs';
import { defineSqliteSchema } from '../build/server.mjs';
import { AUTHORING_STREAM_LIMITS } from '../build/annotated-text-authoring-stream.mjs';
import { issueAuthoringBinding, releaseAuthoringBinding } from '../build/annotated-text-authoring-public.mjs';

const SCOPE = 'Project:p1';
const ALICE = { type: 'user', id: 'alice', attributes: {} };
const PREFIX = 'LeaseDoc_body';
const MAX_LEASES = AUTHORING_STREAM_LIMITS.maxLeasesPerStream;

const schema = defineSqliteSchema({
  name: 'annotated-text-authoring-lease',
  tables: [],
  externalTables: [{ name: 'Project', columns: ['id'] }],
});

async function setup(t) {
  const db = new DatabaseSync(':memory:');
  const Project = entity('Project', {
    owner: ref('User'),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  const Document = entity('LeaseDoc', {
    project: ref('Project'),
    owner: ref('User'),
    body: annotatedText({ project: 'project', owner: 'owner', annotations: [] }).can(() => grant(read, write)),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  executeFrameworkDDL(db);
  db.exec('CREATE TABLE User (id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO User (id) VALUES ('alice')");
  executeDDL(Project, db);
  db.exec("INSERT INTO Project (id, owner) VALUES ('p1', 'alice')");
  executeDDL(Document, db);
  const app = workbench({ db, schema, entities: [Document] });
  await app.start();
  t.after(async () => { await app.shutdown(); db.close(); });
  const created = await app.dispatch({
    actionId: 'create', type: 'LeaseDoc.create', principal: ALICE,
    payload: { id: 'd1', project: 'p1', owner: 'alice', body: { version: 1, blocks: [{ text: 'hello world' }] } },
  });
  assert.equal(created.ok, true, created.failure?.message);
  return { db, app, document: app.entities.get('LeaseDoc') };
}

function issue(ctx) {
  const row = ctx.db.prepare('SELECT * FROM LeaseDoc WHERE id = ?').get('d1');
  return issueAuthoringBinding({ db: ctx.db, entity: ctx.document, row, principal: ALICE, fieldName: 'body' });
}

function release(ctx, binding) {
  return releaseAuthoringBinding({ db: ctx.db, entity: ctx.document, fieldName: 'body', binding });
}

function liveLeaseCount(db) {
  return Number(db.prepare(`SELECT COUNT(*) AS cnt FROM ${PREFIX}_authoring_lease`).get().cnt);
}

let editCounter = 0;
// Inserts one character at the start of the document, using a binding for one v9 edit.
function insertAt0(ctx, binding) {
  editCounter += 1;
  const actionId = `edit-${editCounter}`;
  return ctx.app.dispatch({
    actionId, principal: ALICE, scope: SCOPE, type: 'LeaseDoc.body.operation',
    payload: {
      version: 9, id: 'd1',
      authoring: { version: 1, stream: binding.streamToken, lease: binding.leaseToken, mutationId: actionId },
      edit: { kind: 'text.insert', at: { positionToken: binding.documentPositionToken, offset: 0, affinity: 'right' }, text: 'a' },
    },
  });
}

test('releasing each binding after its edit lets 30 sequential edits pass the 16-lease cap', async (t) => {
  const ctx = await setup(t);
  for (let index = 0; index < 30; index += 1) {
    const binding = await issue(ctx);
    try {
      const applied = await insertAt0(ctx, binding);
      assert.equal(applied.ok, true, `edit ${index}: ${applied.failure?.message}`);
    } finally {
      assert.equal(release(ctx, binding), true, `edit ${index}: the lease should be released`);
    }
    assert.equal(liveLeaseCount(ctx.db), 0, `edit ${index}: no lease should stay live`);
  }
  assert.ok(MAX_LEASES < 30, 'the loop must go past the cap to prove anything');
});

test('without a release, the 17th binding on one document is refused', async (t) => {
  const ctx = await setup(t);
  for (let index = 0; index < MAX_LEASES; index += 1) {
    await issue(ctx);
  }
  assert.equal(liveLeaseCount(ctx.db), MAX_LEASES);
  await assert.rejects(() => issue(ctx), /could not allocate an authoring lease/);
});

test('release removes the lease and its retained position frames', async (t) => {
  const ctx = await setup(t);
  const binding = await issue(ctx);
  const frames = () => Number(ctx.db.prepare(`SELECT COUNT(*) AS cnt FROM ${PREFIX}_authoring_position WHERE lease_id = ?`).get(binding.leaseId).cnt);
  assert.ok(frames() > 0, 'fixture bug: a freshly issued binding should retain a position frame');
  assert.equal(release(ctx, binding), true);
  assert.equal(frames(), 0);
  assert.equal(liveLeaseCount(ctx.db), 0);
});

test('a released binding cannot admit a further edit', async (t) => {
  const ctx = await setup(t);
  const binding = await issue(ctx);
  assert.equal((await insertAt0(ctx, binding)).ok, true, 'fixture bug: the binding should work before release');
  assert.equal(release(ctx, binding), true);
  const refused = await insertAt0(ctx, binding);
  assert.equal(refused.ok, false);
  assert.equal(refused.failure?.details?.code, 'authoring-lease-unavailable');
});

test('releasing a binding twice is a safe no-op', async (t) => {
  const ctx = await setup(t);
  const binding = await issue(ctx);
  const other = await issue(ctx);
  assert.equal(release(ctx, binding), true);
  assert.equal(release(ctx, binding), false);
  assert.equal(liveLeaseCount(ctx.db), 1, 'the second release must not touch another lease');
  assert.equal(release(ctx, other), true);
  assert.equal(liveLeaseCount(ctx.db), 0);
});

test('releasing one binding leaves a concurrent editor on the same document working', async (t) => {
  const ctx = await setup(t);
  const released = await issue(ctx);
  const concurrent = await issue(ctx);
  assert.equal(release(ctx, released), true);

  const applied = await insertAt0(ctx, concurrent);
  assert.equal(applied.ok, true, applied.failure?.message);
  assert.equal(liveLeaseCount(ctx.db), 1);

  const refused = await insertAt0(ctx, released);
  assert.equal(refused.ok, false);
  assert.equal(refused.failure?.details?.code, 'authoring-lease-unavailable');
});

test('malformed release input fails closed before touching storage', async (t) => {
  const ctx = await setup(t);
  const binding = await issue(ctx);
  const options = { db: ctx.db, entity: ctx.document, fieldName: 'body', binding };
  assert.throws(() => releaseAuthoringBinding({ ...options, db: null }), /requires a database/);
  assert.throws(() => releaseAuthoringBinding({ ...options, entity: null }), /requires an entity with a name/);
  assert.throws(() => releaseAuthoringBinding({ ...options, fieldName: '' }), /requires a non-empty fieldName/);
  assert.throws(() => releaseAuthoringBinding({ ...options, binding: { streamToken: binding.streamToken } }), /streamToken and leaseId/);
  assert.throws(() => releaseAuthoringBinding({ ...options, binding: { leaseId: binding.leaseId } }), /streamToken and leaseId/);
  assert.equal(liveLeaseCount(ctx.db), 1, 'a refused release must leave the lease in place');
});
