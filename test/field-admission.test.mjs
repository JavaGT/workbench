// S5/A3 — Field and transition admission (issue #78).
//
// Field-level read admission is enforced uniformly in recipient projections:
// unreadable fields are omitted, unreadable annotated-text fields redact to the
// explicit restricted placeholder, denied writes fail 403 with a generic reason
// code (never a field name), interest/validation errors never reveal which
// field names exist, and update/delete admission evaluates the proposed
// after-row so a transition out of the principal's write scope is rejected even
// though the current row is in scope.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { annotatedText, createAuthorizationAdapter, durableHistory, entity, everyone, grant, inherit, read, ref, scope, subscribe, text, write } from '../build/index.mjs';
import workbench, { generateDDL } from '../build/internal.mjs';
import { projectRowForRecipient } from '../build/entity/projection.mjs';
import { admitInferenceFields, admitRowTransition, annotatedTextDeniedPlaceholder, mayReadField, readableFieldNames } from '../build/field-admission.mjs';
import { admitRow, mayFieldOp } from '../build/row-grant.mjs';
import { authorizeFieldOp } from '../build/strategy/shared.mjs';
import { authorizeSubscription } from '../build/live-admission.mjs';
import { textCheckpoint, createTextState } from '../build/annotated-text.mjs';

const alice = { type: 'user', id: 'alice' };
const bob = { type: 'user', id: 'bob' };

// A Doc whose row grant grants read/write to the owner and read-only to every
// scoped member, plus a `secret` field whose own `.can` is readable/writable by
// the owner only. `title`/`owner` have no `.can` and strong-inherit the row grant.
function declareDoc() {
  return entity('Doc', {
    title: text(),
    owner: text(),
    secret: text().can(async ({ is }) => (await is.owner() ? grant(read, write) : grant())),
    checks: {
      owner: ({ entity: row, principal }) => row.owner === principal.id,
    },
    grant: () => [scope(() => everyone()).can(async ({ is }) => (
      await is.owner() ? grant(read, write, subscribe) : grant(read, subscribe)
    ))],
  });
}

function bootDoc() {
  const declaration = declareDoc();
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE Doc (id TEXT, title TEXT, owner TEXT, secret TEXT)');
  db.prepare('INSERT INTO Doc VALUES (?, ?, ?, ?)').run('d1', 'Report', 'alice', 'top-secret-value');
  const app = workbench({ db, entities: [declaration] });
  return { db, app, Doc: app.entity(declaration) };
}

// ---- Read projection: omit unreadable fields, exactly the readable subset ----

test('projectRowForRecipient omits unreadable fields and keeps the readable subset', async () => {
  const { Doc } = bootDoc();
  const row = Doc.deserializeRow({ id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' });

  const forAlice = await projectRowForRecipient(Doc, row, alice);
  assert.deepEqual(Object.keys(forAlice).sort(), ['id', 'owner', 'secret', 'title']);
  assert.equal(forAlice.secret, 'top-secret-value');

  // Bob can read the row (member) but not the owner-only `secret` field.
  const forBob = await projectRowForRecipient(Doc, row, bob);
  assert.deepEqual(Object.keys(forBob).sort(), ['id', 'owner', 'title']);
  assert.equal('secret' in forBob, false, 'unreadable field is omitted');
  // No field content can leak through an excerpt/sort/filter/count surface over
  // the projected row.
  assert.equal(JSON.stringify(forBob).includes('top-secret-value'), false);
});

test('readableFieldNames returns exactly the readable field subset', async () => {
  const { Doc } = bootDoc();
  const row = Doc.deserializeRow({ id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' });

  const aliceReadable = await readableFieldNames(Doc, row, alice);
  assert.equal(aliceReadable.has('secret'), true);
  const bobReadable = await readableFieldNames(Doc, row, bob);
  assert.equal(bobReadable.has('secret'), false);
  assert.equal(bobReadable.has('title'), true);
  assert.equal(bobReadable.has('owner'), true);
});

test('readableFieldNames evaluates the row read grant once across fields without explicit .can', async () => {
  let grantCalls = 0;
  const Multi = entity('Multi', {
    a: text(),
    b: text(),
    c: text(),
    d: text(),
    grant: () => [scope(() => everyone()).can(() => {
      grantCalls += 1;
      return grant(read);
    })],
  });
  const db = new DatabaseSync(':memory:');
  const app = workbench({ db, entities: [Multi] });
  const compiled = app.entity(Multi);
  const row = compiled.deserializeRow({ id: 'm1', a: '1', b: '2', c: '3', d: '4' });

  const readable = await readableFieldNames(compiled, row, bob);
  assert.deepEqual([...readable].sort(), ['a', 'b', 'c', 'd']);
  assert.equal(grantCalls, 1, 'row read grant should be evaluated once per readableFieldNames call');
  db.close();
});

test('mayReadField denies the unreadable field without any field-name echo', async () => {
  const { Doc } = bootDoc();
  const row = Doc.deserializeRow({ id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' });

  assert.equal(await mayReadField(Doc, 'secret', row, bob), false);
  assert.equal(await mayReadField(Doc, 'title', row, bob), true);
  assert.equal(await mayReadField(Doc, 'secret', row, alice), true);
});

// ---- Read projection: annotated-text redaction to the explicit placeholder ----

function declareTranscript() {
  return entity('Transcript', {
    title: text(),
    owner: ref('User', { role: 'owner' }),
    project: ref('Project'),
    body: annotatedText({ project: 'project', owner: 'owner' }).can(async ({ is }) => (
      await is.owner() ? grant(read, write) : grant()
    )),
    grant: () => [scope(() => everyone()).can(() => grant(read, write))],
  });
}

test('projectRowForRecipient redacts an unreadable annotated-text field to the explicit placeholder', async () => {
  const declaration = declareTranscript();
  const db = new DatabaseSync(':memory:');
  const app = workbench({ db, entities: [declaration] });
  const Transcript = app.entity(declaration);
  const row = Transcript.deserializeRow({ id: 't1', title: 'T', owner: 'alice', project: 'p1' });

  // Owner reads the body field (not a stored column, so absent from the row).
  const forAlice = await projectRowForRecipient(Transcript, row, alice);
  assert.equal('body' in forAlice, false);

  // Bob cannot read the body field: it redacts to the explicit restricted
  // recipient placeholder — the same wire shape the existing recipient
  // projection emits for a fully-restricted document, with no canonical facts.
  const forBob = await projectRowForRecipient(Transcript, row, bob);
  assert.equal(forBob.body.kind, 'workbench.annotatedText.recipient');
  assert.equal(forBob.body.version, 1);
  assert.equal(forBob.body.restricted, true);
  assert.equal(forBob.body.text, '');
  assert.deepEqual(forBob.body.annotations, []);
  assert.deepEqual(forBob.body.measurements, []);
  db.close();
});

test('annotatedTextDeniedPlaceholder is a frozen explicit restricted recipient shape', () => {
  const placeholder = annotatedTextDeniedPlaceholder();
  assert.equal(placeholder.kind, 'workbench.annotatedText.recipient');
  assert.equal(placeholder.restricted, true);
  assert.equal(placeholder.text, '');
  assert.ok(Object.isFrozen(placeholder));
});

// ---- Write rejection: 403, generic reason code, no field-name echo ----

test('authorizeFieldOp rejects a write to a protected field with a generic 403 (no field name)', async () => {
  const { Doc } = bootDoc();
  const row = Doc.deserializeRow({ id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' });

  // Bob cannot write the owner-only `secret` field.
  let thrown = null;
  try {
    await authorizeFieldOp(Doc, 'secret', write, row, bob);
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown, 'protected field write must throw');
  assert.equal(thrown.status, 403);
  assert.equal(thrown.message, 'forbidden');
  assert.equal(thrown.reasonCode, 'no-field-access');
  // The failure never echoes the field name or its value.
  assert.equal(thrown.message.includes('secret'), false);
  assert.equal(JSON.stringify(thrown.failure).includes('secret'), false);

  // The owner is admitted — no throw.
  await authorizeFieldOp(Doc, 'secret', write, row, alice);
});

// ---- Inference prevention: errors never distinguish existing vs missing fields ----

test('live subscribe interest error never reveals the requested field name', async () => {
  const { db, app } = bootDoc();
  const conn = { id: 'c1', closed: false, principal: bob, send() {} };
  const fanout = { subscriptionCount: () => 0, collectionSubscriptionCount: () => 0, hasSubscription: () => false };
  const deps = {
    resolveEntity: (name) => app.entities.get(name),
    mayVerb: async () => true,
    db,
    fanout,
  };

  // An unknown field is rejected with a message that carries no field name.
  const unknown = await authorizeSubscription({ entity: 'Doc', id: 'd1', fields: { bogus: true } }, conn, deps);
  assert.equal(unknown.admitted, false);
  assert.equal(unknown.failure.category, 'invalid-input');
  assert.match(unknown.failure.message, /unknown field/i);
  assert.equal(unknown.failure.message.includes('bogus'), false);

  // An existing-but-unreadable field is indistinguishable from a readable one:
  // subscription succeeds (projection omits the field at delivery).
  const existing = await authorizeSubscription({ entity: 'Doc', id: 'd1', fields: { secret: true } }, conn, deps);
  assert.equal(existing.admitted, true);
});

// ---- Proposed-transition mutation admission ----

test('admitRowTransition rejects an update that moves the row out of the principal write scope', async () => {
  const { Doc } = bootDoc();
  const before = { id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' };
  const afterOutOfScope = { ...before, owner: 'bob' };
  const afterInScope = { ...before, title: 'Updated' };

  // Current row in scope, proposed after-row out of scope -> rejected.
  assert.equal(
    await admitRowTransition({ entity: Doc, verb: 'update', before, after: afterOutOfScope, principal: alice }),
    false,
    'transition out of the write scope must be rejected',
  );
  // Current row in scope and proposed after-row still in scope -> admitted.
  assert.equal(
    await admitRowTransition({ entity: Doc, verb: 'update', before, after: afterInScope, principal: alice }),
    true,
  );
  // A principal already out of scope on the current row stays denied.
  assert.equal(
    await admitRowTransition({ entity: Doc, verb: 'update', before, after: afterInScope, principal: bob }),
    false,
  );
});

test('admitRowTransition evaluates field access against both the current and proposed row', async () => {
  const { Doc } = bootDoc();
  const before = { id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' };
  const afterOutOfScope = { ...before, owner: 'bob' };

  // Alice writes `secret` on the current row, but the transition re-owns the
  // row so the after-row field access denies -> rejected.
  assert.equal(
    await admitRowTransition({
      entity: Doc, verb: 'update', fieldName: 'secret', capability: write,
      before, after: afterOutOfScope, principal: alice,
    }),
    false,
  );
  // Field access on an in-scope transition is admitted.
  assert.equal(
    await admitRowTransition({
      entity: Doc, verb: 'update', fieldName: 'secret', capability: write,
      before, after: { ...before, title: 'Updated' }, principal: alice,
    }),
    true,
  );
});

test('admitRowTransition delete/revoke evaluates the stable before anchor when no after-row exists', async () => {
  const { Doc } = bootDoc();
  const before = { id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' };

  // Owner remove: admitted against the current anchor.
  assert.equal(await admitRowTransition({ entity: Doc, verb: 'remove', before, principal: alice }), true);
  // Non-owner remove: denied (no write capability).
  assert.equal(await admitRowTransition({ entity: Doc, verb: 'remove', before, principal: bob }), false);
  // Absent current row fails closed.
  assert.equal(await admitRowTransition({ entity: Doc, verb: 'remove', before: null, principal: alice }), false);
});

// ---- Proposed-transition admission WIRED into the update mutation (end-to-end) ----

function bootStartedDoc(t) {
  const declaration = declareDoc();
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  db.prepare("INSERT INTO Doc (id, title, owner, secret) VALUES (?, ?, ?, ?)").run('d1', 'Report', 'alice', 'top-secret-value');
  const app = workbench({ db, entities: [declaration] });
  app.listen(0);
  t.after(() => {
    app.httpServer.close();
    db.close();
  });
  return { app, db };
}

test('end-to-end: an update that moves the row out of the write scope is denied through the mutation pipeline; an in-scope update admits', async (t) => {
  const { app, db } = bootStartedDoc(t);
  await app.ready;

  // Alice owns d1. Re-assigning ownership to bob transitions the row out of her
  // write scope: the update must be rejected even though the CURRENT row is in
  // scope (the acceptance criterion for proposed-transition admission).
  const outOfScope = await app.dispatch({
    actionId: 'reassign-owner', type: 'Doc.update',
    payload: { id: 'd1', owner: 'bob' }, principal: alice,
  });
  assert.equal(outOfScope.ok, false, 'out-of-scope transition is denied');
  assert.equal(outOfScope.failure.category, 'denied');
  assert.equal(outOfScope.failure.message, 'forbidden');
  const stored = db.prepare('SELECT owner FROM Doc WHERE id = ?').get('d1');
  assert.equal(stored.owner, 'alice', 'the denied update leaves the row unchanged');

  // An in-scope transition (title change, ownership unchanged) admits.
  const inScope = await app.dispatch({
    actionId: 'rename', type: 'Doc.update',
    payload: { id: 'd1', title: 'Updated' }, principal: alice,
  });
  assert.equal(inScope.ok, true, 'in-scope transition admits');
  assert.equal(inScope.events[0].data.title, 'Updated');
});

test('end-to-end: an update by a principal out of scope on the current row stays denied', async (t) => {
  const { app } = bootStartedDoc(t);
  await app.ready;

  // Bob has no write capability on d1 even before any transition — the row
  // admission denies at the current row.
  const denied = await app.dispatch({
    actionId: 'bob-edit', type: 'Doc.update',
    payload: { id: 'd1', title: 'Hijacked' }, principal: bob,
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.failure.category, 'denied');
});

test('end-to-end: update of a field whose .can denies write is forbidden even when the row grant allows write (#192)', async (t) => {
  // Row grant: everyone may read/write. `secret` field .can: owner only.
  // Row admission passes for bob; the field write floor must still deny.
  const declaration = entity('Doc', {
    title: text(),
    owner: text(),
    secret: text().can(async ({ is }) => (await is.owner() ? grant(read, write) : grant())),
    checks: {
      owner: ({ entity: row, principal }) => row.owner === principal.id,
    },
    grant: () => [scope(() => everyone()).can(async () => grant(read, write, subscribe))],
  });
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  db.prepare('INSERT INTO Doc (id, title, owner, secret) VALUES (?, ?, ?, ?)').run('d1', 'Report', 'alice', 'top-secret-value');
  const app = workbench({ db, entities: [declaration] });
  app.listen(0);
  t.after(() => { app.httpServer.close(); db.close(); });
  await app.ready;

  const denied = await app.dispatch({
    actionId: 'bob-secret-edit', type: 'Doc.update',
    payload: { id: 'd1', secret: 'pwned' }, principal: bob,
  });
  assert.equal(denied.ok, false, 'bob is denied by the secret field .can write floor');
  assert.equal(denied.failure.category, 'denied');
  assert.equal(denied.failure.message, 'forbidden');
  assert.equal(db.prepare('SELECT secret FROM Doc WHERE id = ?').get('d1').secret, 'top-secret-value', 'the denied field edit leaves the row unchanged');

  // Bob may still edit inherit fields the row grant covers.
  const rename = await app.dispatch({
    actionId: 'bob-rename', type: 'Doc.update',
    payload: { id: 'd1', title: 'BobTitle' }, principal: bob,
  });
  assert.equal(rename.ok, true, 'bob may update fields without their own .can');

  // The field owner passes her own .can floor.
  const allowed = await app.dispatch({
    actionId: 'alice-secret-edit', type: 'Doc.update',
    payload: { id: 'd1', secret: 'alice-new-value' }, principal: alice,
  });
  assert.equal(allowed.ok, true, 'alice may update her owner-only field');
  assert.equal(db.prepare('SELECT secret FROM Doc WHERE id = ?').get('d1').secret, 'alice-new-value');
});

test('end-to-end: create that plants a field whose .can denies write is forbidden even when the row grant allows write (#192 create path)', async (t) => {
  // Same shape as the update floor above: row grant allows everyone write,
  // `secret` field .can is owner only. On create there is no current row, so
  // the floor evaluates against the proposed row being created.
  const declaration = entity('Doc', {
    title: text(),
    owner: text(),
    secret: text().can(async ({ is }) => (await is.owner() ? grant(read, write) : grant())),
    checks: {
      owner: ({ entity: row, principal }) => row.owner === principal.id,
    },
    grant: () => [scope(() => everyone()).can(async () => grant(read, write, subscribe))],
  });
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  const app = workbench({ db, entities: [declaration] });
  app.listen(0);
  t.after(() => { app.httpServer.close(); db.close(); });
  await app.ready;

  // Bob plants a secret on a row owned by alice: the proposed row is not his,
  // so the secret field .can denies write. No row is created.
  const denied = await app.dispatch({
    actionId: 'bob-plant-secret', type: 'Doc.create',
    payload: { id: 'd2', title: 'Planted', owner: 'alice', secret: 'planted-by-bob' }, principal: bob,
  });
  assert.equal(denied.ok, false, 'bob is denied by the secret field .can write floor on create');
  assert.equal(denied.failure.category, 'denied');
  assert.equal(denied.failure.message, 'forbidden');
  assert.equal(db.prepare('SELECT id FROM Doc WHERE id = ?').get('d2'), undefined, 'the denied create leaves no row');

  // Bob may still create a row without touching the protected field...
  const plain = await app.dispatch({
    actionId: 'bob-create-plain', type: 'Doc.create',
    payload: { id: 'd3', title: 'BobDoc', owner: 'alice' }, principal: bob,
  });
  assert.equal(plain.ok, true, 'bob may create a row that does not set his denied field');

  // ...and may set the protected field on a row he himself owns.
  const own = await app.dispatch({
    actionId: 'bob-create-own', type: 'Doc.create',
    payload: { id: 'd4', title: 'BobOwn', owner: 'bob', secret: 'bob-own-secret' }, principal: bob,
  });
  assert.equal(own.ok, true, 'bob may create his own row with his owner-only field');
  assert.equal(db.prepare('SELECT secret FROM Doc WHERE id = ?').get('d4').secret, 'bob-own-secret');

  // The field owner passes her own .can floor on create too.
  const allowed = await app.dispatch({
    actionId: 'alice-create-secret', type: 'Doc.create',
    payload: { id: 'd5', title: 'AliceDoc', owner: 'alice', secret: 'alice-secret' }, principal: alice,
  });
  assert.equal(allowed.ok, true, 'alice may create a row with her owner-only field');
  assert.equal(db.prepare('SELECT secret FROM Doc WHERE id = ?').get('d5').secret, 'alice-secret');
});

test('end-to-end: a framework default for a .can field is not the caller\'s write on create (#192 create path)', async (t) => {
  const declaration = entity('Doc', {
    title: text(),
    owner: text(),
    secret: text({ default: 'framework-default' }).can(async ({ is }) => (await is.owner() ? grant(read, write) : grant())),
    checks: {
      owner: ({ entity: row, principal }) => row.owner === principal.id,
    },
    grant: () => [scope(() => everyone()).can(async () => grant(read, write, subscribe))],
  });
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  const app = workbench({ db, entities: [declaration] });
  app.listen(0);
  t.after(() => { app.httpServer.close(); db.close(); });
  await app.ready;

  // Bob omits `secret`; the declaration default fills it. That is the
  // framework's write, not bob's, so the floor does not deny the create.
  const created = await app.dispatch({
    actionId: 'bob-create-defaulted', type: 'Doc.create',
    payload: { id: 'd6', title: 'Defaulted', owner: 'alice' }, principal: bob,
  });
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(db.prepare('SELECT secret FROM Doc WHERE id = ?').get('d6').secret, 'framework-default');
});

test('end-to-end: an injected adapter\'s field veto governs create and update floors even without a field .can (#192)', async (t) => {
  const declaration = declareDoc();
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  db.prepare("INSERT INTO Doc (id, title, owner, secret) VALUES (?, ?, ?, ?)").run('d1', 'Report', 'alice', 'top-secret-value');
  const defaultAdapter = createAuthorizationAdapter();
  let denyTitleField = true;
  const fieldCalls = [];
  const adapter = {
    admit: async (input) => {
      if (input.category === 'entity' && input.fieldName) {
        fieldCalls.push({ verb: input.verb, fieldName: input.fieldName });
        if (denyTitleField && input.fieldName === 'title') {
          return { admitted: false, reasonCode: 'no-field-access' };
        }
      }
      return defaultAdapter.admit(input);
    },
    registerResource: (input) => defaultAdapter.registerResource(input),
  };
  const app = workbench({ db, entities: [declaration] });
  app._authorization = adapter; // what serve.ts listen() stashes from { authorization }
  t.after(async () => { await app.shutdown(); db.close(); });
  await app.start();

  // `title` declares no `.can`; with an adapter wired, its field seam decides
  // on write too — a veto denies the create before any row exists.
  const deniedCreate = await app.dispatch({
    actionId: 'adapter-deny-title-create', type: 'Doc.create',
    payload: { id: 'd2', title: 'Nope', owner: 'bob' }, principal: bob,
  });
  assert.equal(deniedCreate.ok, false, JSON.stringify(deniedCreate));
  assert.equal(deniedCreate.failure.category, 'denied');
  assert.equal(db.prepare('SELECT id FROM Doc WHERE id = ?').get('d2'), undefined, 'the adapter-denied create leaves no row');
  assert.ok(fieldCalls.some((c) => c.fieldName === 'title' && c.verb === 'create'), 'the create floor consulted the adapter for title with the create verb');

  // Same veto on the update floor: the row transition passes, the field veto denies.
  const deniedUpdate = await app.dispatch({
    actionId: 'adapter-deny-title-update', type: 'Doc.update',
    payload: { id: 'd1', title: 'Renamed' }, principal: alice,
  });
  assert.equal(deniedUpdate.ok, false, JSON.stringify(deniedUpdate));
  assert.equal(db.prepare('SELECT title FROM Doc WHERE id = ?').get('d1').title, 'Report', 'the adapter-denied update leaves the row unchanged');

  // With the veto lifted the same writes pass through the default adapter.
  denyTitleField = false;
  const allowedCreate = await app.dispatch({
    actionId: 'adapter-allow-title-create', type: 'Doc.create',
    payload: { id: 'd2', title: 'Nope', owner: 'bob' }, principal: bob,
  });
  assert.equal(allowedCreate.ok, true, JSON.stringify(allowedCreate));
});

test('no-db app: plain generated create/update work in-memory; a .can create is refused by name, never internal (#192)', async (t) => {
  // The in-memory kernel dispatches synchronously. Generated handlers stay
  // synchronous when no admission decision needs awaiting (plain create and
  // update with no current row to admit against), so history-tier entities
  // remain usable without a database — as they were before the floors. A
  // create that needs the async field floor cannot be honored synchronously:
  // the kernel refuses it by name instead of returning an internal error and
  // orphaning the handler promise.
  const app = workbench({ entities: [declareDoc()] });
  t.after(async () => { await app.shutdown(); });
  await app.start();

  const created = await app.dispatch({
    actionId: 'nodb-create', type: 'Doc.create',
    payload: { id: 'n1', title: 'Plain', owner: 'bob' }, principal: bob,
  });
  assert.equal(created.ok, true, JSON.stringify(created));

  const updated = await app.dispatch({
    actionId: 'nodb-update', type: 'Doc.update',
    payload: { id: 'n1', title: 'Renamed' }, principal: bob,
  });
  assert.equal(updated.ok, true, JSON.stringify(updated));

  const refused = await app.dispatch({
    actionId: 'nodb-create-secret', type: 'Doc.create',
    payload: { id: 'n2', title: 'Planted', owner: 'alice', secret: 'planted' }, principal: bob,
  });
  assert.equal(refused.ok, false, JSON.stringify(refused));
  assert.equal(refused.failure.category, 'invalid-input', 'the refusal is a named invalid-input, not internal');
  assert.match(refused.failure.message, /async handler.*durable dispatch path/);
});

test('end-to-end: create floor on an inherit-child field whose .can uses a child-only check (#192)', async (t) => {
  // The child's grant inherits the parent's; the field `.can` names a check
  // declared only on the child. Evaluating it must resolve the child's
  // check against the child row — not throw (500) on the parent's checks.
  const Parent = entity('Parent', {
    title: text(),
    owner: text(),
    grant: () => [scope(() => everyone()).can(async () => grant(read, write, subscribe))],
  });
  const Child = entity('Child', {
    parent: ref('Parent', { required: true }),
    author: text(),
    body: text().can(async ({ is }) => (await is.mine() ? grant(read, write) : grant())),
    checks: {
      mine: ({ entity: row, principal }) => row.author === principal.id,
    },
    grant: () => inherit(Parent, { via: 'parent' }),
  });
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(Parent)) db.exec(sql);
  for (const sql of generateDDL(Child)) db.exec(sql);
  db.prepare("INSERT INTO Parent (id, title, owner) VALUES ('p1', 'P', 'alice')").run();
  const app = workbench({ db, entities: [Parent, Child] });
  app.listen(0);
  t.after(() => { app.httpServer.close(); db.close(); });
  await app.ready;

  const denied = await app.dispatch({
    actionId: 'bob-child-plant', type: 'Child.create',
    payload: { id: 'c1', parent: 'p1', author: 'alice', body: 'planted' }, principal: bob,
  });
  assert.equal(denied.ok, false, JSON.stringify(denied));
  assert.equal(denied.failure.category, 'denied', 'the child authorship check denies bob by name, not a 500');
  assert.equal(db.prepare('SELECT id FROM Child WHERE id = ?').get('c1'), undefined, 'the denied child create leaves no row');

  const allowed = await app.dispatch({
    actionId: 'alice-child-create', type: 'Child.create',
    payload: { id: 'c1', parent: 'p1', author: 'alice', body: 'mine' }, principal: alice,
  });
  assert.equal(allowed.ok, true, JSON.stringify(allowed));
  assert.equal(db.prepare('SELECT body FROM Child WHERE id = ?').get('c1').body, 'mine');
});

test('a throwing field .can on the before-only admission path fails closed as denied, never a throw (#192)', async (t) => {
  // The create floor and the update field floor call admitRowTransition
  // before-only (no after-row). A `.can` body that throws there must deny
  // (generic 403), not escape as an internal error.
  const declaration = entity('Doc', {
    title: text(),
    owner: text(),
    secret: text().can(() => { throw new Error('boom-secret'); }),
    checks: {
      owner: ({ entity: row, principal }) => row.owner === principal.id,
    },
    grant: () => [scope(() => everyone()).can(async () => grant(read, write, subscribe))],
  });
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  const app = workbench({ db, entities: [declaration] });
  app.listen(0);
  t.after(() => { app.httpServer.close(); db.close(); });
  await app.ready;
  const Doc = app.entity(declaration);

  const row = Doc.deserializeRow({ id: 'd1', title: 'T', owner: 'alice', secret: 'x' });
  assert.equal(
    await admitRowTransition({ entity: Doc, verb: 'create', fieldName: 'secret', capability: write, before: row, principal: bob }),
    false,
    'before-only admission resolves false on a throwing field body',
  );

  const denied = await app.dispatch({
    actionId: 'bob-create-throwing-secret', type: 'Doc.create',
    payload: { id: 'd1', title: 'T', owner: 'alice', secret: 'planted' }, principal: bob,
  });
  assert.equal(denied.ok, false, JSON.stringify(denied));
  assert.equal(denied.failure.category, 'denied', 'the create floor denies generically instead of surfacing the throw');
  assert.equal(denied.failure.message, 'forbidden');
  assert.equal(db.prepare('SELECT id FROM Doc WHERE id = ?').get('d1'), undefined, 'no row is created');
});

// ---- HTTP: CRDT checkpoints and catch-up lifecycle data respect field-read admission ----

// A Doc whose `body` (CRDT text) and `secret` (plain text) fields are readable/
// writable by the owner only; non-owners see the row (everyone scope) with read
// capability but not the protected fields.
function declareProtectedDoc() {
  return entity('Doc', {
    title: text(),
    owner: text(),
    body: text.crdt().can(async ({ is }) => (await is.owner() ? grant(read, write) : grant())),
    secret: text().can(async ({ is }) => (await is.owner() ? grant(read, write) : grant())),
    checks: { owner: ({ entity: row, principal }) => row.owner === principal.id },
    grant: () => [scope(() => everyone()).can(async ({ is }) => (
      await is.owner() ? grant(read, write, subscribe) : grant(read, subscribe)
    ))],
  });
}

function bootProtectedHttpApp(t, principalOf, { seed = true } = {}) {
  const declaration = declareProtectedDoc();
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  const checkpoint = JSON.stringify(textCheckpoint(createTextState()));
  if (seed) {
    db.prepare("INSERT INTO Doc (id, title, owner, body, secret) VALUES (?, ?, ?, ?, ?)").run('d1', 'Report', 'alice', checkpoint, 'top-secret-value');
  }
  const app = workbench({ db }).mount('/docs', declaration);
  app.listen(0, { principalOf });
  t.after(() => {
    app.httpServer.close();
    db.close();
  });
  return { app, db, checkpoint };
}

test('HTTP snapshot carries no CRDT reducer checkpoint for an unreadable text field (and none leaks to the recipient)', async (t) => {
  const { app } = bootProtectedHttpApp(t, () => bob);
  await app.ready;
  const origin = `http://127.0.0.1:${app.httpServer.address().port}`;

  const res = await fetch(`${origin}/snapshot/Doc/d1`);
  assert.equal(res.status, 200);
  const body = await res.json();
  // The snapshot omits the unreadable CRDT field entirely…
  assert.equal('body' in body.snapshot, false, 'unreadable CRDT field is omitted from the snapshot');
  assert.equal('secret' in body.snapshot, false, 'unreadable plain field is omitted from the snapshot');
  // …and the canonical CRDT checkpoint never rides the snapshot's reducers.
  const reducerFields = (body.reducers ?? []).map((seed) => seed.field);
  assert.equal(reducerFields.includes('body'), false, 'unreadable CRDT field carries no checkpoint');
  assert.equal(JSON.stringify(body).includes('elements'), false, 'no canonical document facts leak');
});

test('HTTP snapshot keeps the CRDT reducer checkpoint for a readable field (owner control)', async (t) => {
  const { app } = bootProtectedHttpApp(t, () => alice);
  await app.ready;
  const origin = `http://127.0.0.1:${app.httpServer.address().port}`;

  const res = await fetch(`${origin}/snapshot/Doc/d1`);
  assert.equal(res.status, 200);
  const body = await res.json();
  const reducerFields = (body.reducers ?? []).map((seed) => seed.field);
  assert.equal(reducerFields.includes('body'), true, 'the owner receives the readable CRDT checkpoint');
  const bodyReducer = (body.reducers ?? []).find((seed) => seed.field === 'body');
  assert.equal(typeof bodyReducer.checkpoint, 'object');
  assert.equal(bodyReducer.checkpoint.version, 1);
  assert.equal('frontier' in bodyReducer.checkpoint, true, 'the checkpoint is the canonical document');
});

test('HTTP events-since catch-up lifecycle data omits an unreadable field', async (t) => {
  const { app } = bootProtectedHttpApp(t, () => bob, { seed: false });
  await app.ready;
  const origin = `http://127.0.0.1:${app.httpServer.address().port}`;

  // The owner creates the row (server-side); the reader then catches up.
  await app.dispatch({
    actionId: 'create-d1', type: 'Doc.create',
    payload: { id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' },
    principal: alice,
  });

  const res = await fetch(`${origin}/events-since?scope=Doc:d1&cursor=0`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.events.length >= 1, 'catch-up events present');
  const lifecycle = body.events.find((event) => event.data?.id === 'd1');
  assert.ok(lifecycle, 'created lifecycle event present');
  assert.equal('secret' in lifecycle.data, false, 'unreadable field absent from catch-up lifecycle data');
  assert.equal('body' in lifecycle.data, false, 'unreadable CRDT field absent from catch-up lifecycle data');
  assert.equal(JSON.stringify(body).includes('top-secret-value'), false, 'no unreadable field content in the catch-up payload');
});

// ---- Inference prevention: the sort/filter/count gate (spec 3a) ----

test('admitInferenceFields rejects a sort/filter/count on an unreadable field without revealing the field name', async () => {
  const { Doc } = bootDoc();
  const row = Doc.deserializeRow({ id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' });

  assert.deepEqual(await admitInferenceFields(Doc, row, bob, { sort: ['title'] }), { admitted: true });
  assert.deepEqual(await admitInferenceFields(Doc, row, bob, { sort: ['secret'] }), { admitted: false }, 'sort on an unreadable field is rejected');
  assert.deepEqual(await admitInferenceFields(Doc, row, bob, { filter: ['secret'] }), { admitted: false }, 'filter on an unreadable field is rejected');
  assert.deepEqual(await admitInferenceFields(Doc, row, bob, { count: ['secret'] }), { admitted: false }, 'count on an unreadable field is rejected');
  // An unreadable field is indistinguishable from a nonexistent one (no probe surface).
  assert.deepEqual(await admitInferenceFields(Doc, row, bob, { sort: ['bogus'] }), { admitted: false });
  // A principal that can read the field admits.
  assert.deepEqual(await admitInferenceFields(Doc, row, alice, { sort: ['secret'] }), { admitted: true });
  // The two-valued decision never echoes a field name.
  assert.equal(JSON.stringify(await admitInferenceFields(Doc, row, bob, { sort: ['secret'] })).includes('secret'), false);
});

// ---- History moves (undo/redo) run the proposed-transition update admission ----

// A Doc with conditional update history and an owner-scoped write grant, so a
// history move can be driven end-to-end through the durable undo/redo path.
function declareScopedHistoryDoc() {
  return entity('ScopedDoc', {
    title: text(),
    owner: text(),
    checks: { owner: ({ entity: row, principal }) => row.owner === principal.id },
    grant: () => [scope(() => everyone()).can(async ({ is }) => (
      await is.owner() ? grant(read, write, subscribe) : grant(read, subscribe)
    ))],
    history: { update: 'conditional' },
  });
}

test('end-to-end: an undo that would move the row out of the write scope is denied through the history update path', async (t) => {
  const declaration = declareScopedHistoryDoc();
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  const app = workbench({ db, entities: [declaration], history: durableHistory({ authorize: () => true }) });
  t.after(async () => { await app.shutdown(); db.close(); });
  await app.start();
  const session = 'history-tab';
  const rowScope = 'ScopedDoc:d1';

  const created = await app.dispatch({
    actionId: 'history-create', type: 'ScopedDoc.create',
    payload: { id: 'd1', title: 'first', owner: 'alice' }, principal: alice,
  });
  assert.equal(created.ok, true, JSON.stringify(created));
  const updated = await app.dispatch({
    actionId: 'history-edit', type: 'ScopedDoc.update',
    payload: { id: 'd1', title: 'second' }, principal: alice,
    scope: rowScope, history: { session },
  });
  assert.equal(updated.ok, true, JSON.stringify(updated));

  // The server narrows the write scope between the commit and the undo: a row
  // titled 'first' is no longer writable even by its owner. The CURRENT row
  // (title 'second') stays in scope — ordinary row admission still admits — but
  // the undo's target after-row (title 'first') lands out of scope.
  const ScopedDoc = app.entities.get('ScopedDoc');
  ScopedDoc.grant = () => [scope(() => everyone()).can(async ({ is, entity }) => {
    if (!(await is.owner())) return grant(read, subscribe);
    return entity?.title === 'first' ? grant(read, subscribe) : grant(read, write, subscribe);
  })];
  const cursor = await app.history.cursor({ scope: rowScope, principal: alice, session });
  const denied = await app.history.undo({ scope: rowScope, principal: alice, session, actionId: 'undo-out', revision: cursor.revision });
  assert.equal(denied.ok, false, JSON.stringify(denied));
  assert.equal(denied.failure.category, 'denied');
  assert.equal(denied.failure.message, 'forbidden');
  assert.deepEqual({ ...db.prepare('SELECT title, owner FROM ScopedDoc WHERE id = ?').get('d1') }, { title: 'second', owner: 'alice' });
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM _Log WHERE actionId = 'undo-out'").get().count, 0);
  assert.deepEqual(await app.history.cursor({ scope: rowScope, principal: alice, session }), cursor, 'a denied undo moves no history cursor');

  // Restore the original write scope: the same undo is now admitted.
  ScopedDoc.grant = () => [scope(() => everyone()).can(async ({ is }) => (
    await is.owner() ? grant(read, write, subscribe) : grant(read, subscribe)
  ))];
  const admitted = await app.history.undo({ scope: rowScope, principal: alice, session, actionId: 'undo-in', revision: cursor.revision });
  assert.equal(admitted.ok, true, JSON.stringify(admitted));
  assert.deepEqual({ ...db.prepare('SELECT title, owner FROM ScopedDoc WHERE id = ?').get('d1') }, { title: 'first', owner: 'alice' });
});

// ---- The injected authorization adapter governs the update transition admission ----

test('an injected authorization adapter governs update transition admission (deny and admit cases)', async (t) => {
  const declaration = declareDoc();
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  db.prepare("INSERT INTO Doc (id, title, owner, secret) VALUES (?, ?, ?, ?)").run('d1', 'Report', 'alice', 'top-secret-value');
  const defaultAdapter = createAuthorizationAdapter();
  const transitionCalls = [];
  let adapterDecision = null;
  const adapter = {
    admit: async (input) => {
      // The adapter decision governs every update call (row transition and
      // per-field floor); only row-transition calls are counted here.
      if (input.category === 'entity' && input.verb === 'update') {
        if (!input.fieldName) transitionCalls.push({ row: input.row, principal: input.principal?.id });
        return adapterDecision
          ? { admitted: true, reasonCode: null }
          : { admitted: false, reasonCode: 'no-capability' };
      }
      return defaultAdapter.admit(input);
    },
    registerResource: (input) => defaultAdapter.registerResource(input),
  };
  const app = workbench({ db, entities: [declaration] });
  app._authorization = adapter; // what serve.ts listen() stashes from { authorization }
  t.after(async () => { await app.shutdown(); db.close(); });
  await app.start();

  // Deny case: the injected adapter denies a transition the framework grant
  // would admit (Alice renames her own row). The update is denied 403, the row
  // is unchanged, and the transition admission consulted the adapter.
  adapterDecision = false;
  const denied = await app.dispatch({
    actionId: 'adapter-deny', type: 'Doc.update',
    payload: { id: 'd1', title: 'Renamed' }, principal: alice,
  });
  assert.equal(denied.ok, false, JSON.stringify(denied));
  assert.equal(denied.failure.category, 'denied');
  assert.equal(denied.failure.message, 'forbidden');
  assert.ok(transitionCalls.some((c) => c.row?.id === 'd1'), 'the transition admission consulted the injected adapter');
  assert.equal(db.prepare('SELECT title FROM Doc WHERE id = ?').get('d1').title, 'Report', 'the denied update leaves the row unchanged');

  // Admit case: the injected adapter admits a transition the framework grant
  // would deny (Alice re-assigns ownership away — the framework row grant denies
  // write on the after-row). The adapter's decision governs: the update commits.
  transitionCalls.length = 0;
  adapterDecision = true;
  const admitted = await app.dispatch({
    actionId: 'adapter-admit', type: 'Doc.update',
    payload: { id: 'd1', owner: 'bob' }, principal: alice,
  });
  assert.equal(admitted.ok, true, JSON.stringify(admitted));
  assert.equal(db.prepare('SELECT owner FROM Doc WHERE id = ?').get('d1').owner, 'bob');
  // Exactly-once per transition row (row-level calls only; the per-field
  // floor consultation is pinned in the adapter-veto test above): the handler
  // consults the adapter for the current row AND the proposed after-row —
  // exactly two calls — and the durable pipeline gate must not re-admit the
  // current row through the adapter on top of that.
  assert.equal(transitionCalls.length, 2, 'the adapter is consulted exactly once per transition row, with no durable-gate duplicate');
  assert.ok(transitionCalls.every((c) => c.row?.id === 'd1'));
});

// A conditional-history entity runs the generated-history pre-gate (kernel.ts)
// on EVERY update of that type. That gate must not impose a framework-default
// current-row admission on top of the handler's adapter-governed transition
// admission: the injected adapter is THE gate, so an update the adapter admits
// on a row the framework grant would deny commits, and an adapter denial
// rejects — exactly like the non-conditional path above.
test('an injected adapter governs conditional-history update admission (admit and deny on an out-of-framework row)', async (t) => {
  const declaration = declareScopedHistoryDoc();
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  // d1 is owned by bob: the framework row grant denies alice write on the
  // CURRENT row, so the generated-history pre-gate's default admitRow would
  // reject the whole update before the handler ever ran.
  db.prepare("INSERT INTO ScopedDoc (id, title, owner) VALUES (?, ?, ?)").run('d1', 'Report', 'bob');
  const defaultAdapter = createAuthorizationAdapter();
  const transitionCalls = [];
  let adapterDecision = null;
  const adapter = {
    admit: async (input) => {
      if (input.category === 'entity' && input.verb === 'update') {
        if (!input.fieldName) transitionCalls.push({ row: input.row, principal: input.principal?.id });
        return adapterDecision
          ? { admitted: true, reasonCode: null }
          : { admitted: false, reasonCode: 'no-capability' };
      }
      return defaultAdapter.admit(input);
    },
    registerResource: (input) => defaultAdapter.registerResource(input),
  };
  const app = workbench({ db, entities: [declaration] });
  app._authorization = adapter; // what serve.ts listen() stashes from { authorization }
  t.after(async () => { await app.shutdown(); db.close(); });
  await app.start();

  // Admit case: the current row is out of the framework write scope, but the
  // adapter admits the transition. The update commits — no framework-default
  // rejection from the pre-gate or the durable gate.
  adapterDecision = true;
  const admitted = await app.dispatch({
    actionId: 'adapter-admit-scoped', type: 'ScopedDoc.update',
    payload: { id: 'd1', title: 'Renamed' }, principal: alice,
  });
  assert.equal(admitted.ok, true, JSON.stringify(admitted));
  assert.equal(db.prepare('SELECT title FROM ScopedDoc WHERE id = ?').get('d1').title, 'Renamed');
  assert.ok(transitionCalls.some((c) => c.row?.id === 'd1' && c.principal === 'alice'), 'the transition admission consulted the injected adapter');
  assert.equal(transitionCalls.length, 2, 'the durable gate adds no duplicate adapter consultation on a conditional-history update');

  // Deny case: the injected adapter denies — 403 and the row is unchanged.
  transitionCalls.length = 0;
  adapterDecision = false;
  const denied = await app.dispatch({
    actionId: 'adapter-deny-scoped', type: 'ScopedDoc.update',
    payload: { id: 'd1', title: 'Renamed-again' }, principal: alice,
  });
  assert.equal(denied.ok, false, JSON.stringify(denied));
  assert.equal(denied.failure.category, 'denied');
  assert.equal(denied.failure.message, 'forbidden');
  assert.equal(db.prepare('SELECT title FROM ScopedDoc WHERE id = ?').get('d1').title, 'Renamed', 'the denied update leaves the row unchanged');
});

// The same adapter-governing rule holds on a history move: an undo that would
// land the row in a state the adapter admits commits even when the CURRENT row
// is out of the framework write scope (the generated-history pre-gate used to
// reject it with the framework default before the history handler ran).
test('an injected adapter governs a history undo whose current row is out of the framework write scope', async (t) => {
  const declaration = declareScopedHistoryDoc();
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  const defaultAdapter = createAuthorizationAdapter();
  const transitionCalls = [];
  const adapter = {
    admit: async (input) => {
      if (input.category === 'entity' && input.verb === 'update') {
        transitionCalls.push({ row: input.row, principal: input.principal?.id });
        return { admitted: true, reasonCode: null };
      }
      return defaultAdapter.admit(input);
    },
    registerResource: (input) => defaultAdapter.registerResource(input),
  };
  const app = workbench({ db, entities: [declaration], history: durableHistory({ authorize: () => true }) });
  app._authorization = adapter;
  t.after(async () => { await app.shutdown(); db.close(); });
  await app.start();
  const session = 'history-tab';
  const rowScope = 'ScopedDoc:d1';

  const created = await app.dispatch({
    actionId: 'history-create', type: 'ScopedDoc.create',
    payload: { id: 'd1', title: 'first', owner: 'alice' }, principal: alice,
  });
  assert.equal(created.ok, true, JSON.stringify(created));
  const updated = await app.dispatch({
    actionId: 'history-edit', type: 'ScopedDoc.update',
    payload: { id: 'd1', title: 'second' }, principal: alice,
    scope: rowScope, history: { session },
  });
  assert.equal(updated.ok, true, JSON.stringify(updated));

  // Narrow the framework write scope so the CURRENT row (title 'second') is no
  // longer writable even by its owner. The adapter still admits the undo.
  const ScopedDoc = app.entities.get('ScopedDoc');
  ScopedDoc.grant = () => [scope(() => everyone()).can(async ({ is, entity }) => {
    if (!(await is.owner())) return grant(read, subscribe);
    return entity?.title === 'first' ? grant(read, subscribe) : grant(read, subscribe);
  })];
  const cursor = await app.history.cursor({ scope: rowScope, principal: alice, session });
  const undone = await app.history.undo({ scope: rowScope, principal: alice, session, actionId: 'undo-adapter', revision: cursor.revision });
  assert.equal(undone.ok, true, JSON.stringify(undone));
  assert.deepEqual({ ...db.prepare('SELECT title, owner FROM ScopedDoc WHERE id = ?').get('d1') }, { title: 'first', owner: 'alice' });
  assert.ok(transitionCalls.some((c) => c.row?.id === 'd1' && c.principal === 'alice'), 'the history move consulted the injected adapter');
});

// ---- #427 authz semantics: throwing read checks fail closed at the boundary ----

test('a throwing field read check denies the field everywhere, never leaking the thrown text', async () => {
  const declaration = entity('ThrowReadDoc', {
    title: text(),
    owner: text(),
    secret: text().can(() => { throw new Error('boom-secret-text'); }),
    checks: { owner: ({ entity: row, principal }) => row.owner === principal.id },
    grant: () => [scope(() => everyone()).can(async () => grant(read, write, subscribe))],
  });
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE ThrowReadDoc (id TEXT, title TEXT, owner TEXT, secret TEXT)');
  const app = workbench({ db, entities: [declaration] });
  const Doc = app.entity(declaration);
  const row = Doc.deserializeRow({ id: 'd1', title: 'Report', owner: 'alice', secret: 'top-secret-value' });

  // Direct read path: resolves false instead of throwing.
  assert.equal(await mayReadField(Doc, 'secret', row, alice), false);
  assert.equal(await mayReadField(Doc, 'title', row, alice), true, 'other fields are unaffected');
  // Direct projection: the field is omitted in its normal denied shape.
  const projected = await projectRowForRecipient(Doc, row, alice);
  assert.equal('secret' in projected, false);
  assert.equal(projected.title, 'Report');
  // Adapter projection: the adapter policy-error path also denies cleanly.
  const viaAdapter = await projectRowForRecipient(Doc, row, alice, { authorization: createAuthorizationAdapter() });
  assert.equal('secret' in viaAdapter, false);
  assert.equal(await mayReadField(Doc, 'secret', row, alice, createAuthorizationAdapter()), false);
  // Inference surfaces deny generically (unreadable == nonexistent).
  assert.deepEqual(await admitInferenceFields(Doc, row, alice, { sort: ['secret'] }), { admitted: false });
  assert.equal((await readableFieldNames(Doc, row, alice)).has('secret'), false);
  // Neither the value nor the thrown text reaches any caller surface.
  for (const surface of [projected, viaAdapter]) {
    assert.equal(JSON.stringify(surface).includes('top-secret-value'), false);
    assert.equal(JSON.stringify(surface).includes('boom-secret-text'), false);
  }
  db.close();
});

// ---- #427 authz semantics: factory mayRow governs the built-in write floors ----

test('end-to-end: a factory mayRow denial blocks create/update field floors through the adapter', async (t) => {
  const declaration = declareDoc();
  const db = new DatabaseSync(':memory:');
  for (const sql of generateDDL(declaration)) db.exec(sql);
  db.prepare('INSERT INTO Doc (id, title, owner, secret) VALUES (?, ?, ?, ?)').run('d1', 'Report', 'alice', 'top-secret-value');
  let rowAllowed = false;
  const app = workbench({ db, entities: [declaration] });
  app._authorization = createAuthorizationAdapter({ mayRow: async () => rowAllowed });
  t.after(async () => { await app.shutdown(); db.close(); });
  await app.start();

  // Factory mayRow denies: even a plain-field create is floored by the row decision.
  const deniedCreate = await app.dispatch({
    actionId: 'factory-deny-create', type: 'Doc.create',
    payload: { id: 'd2', title: 'Nope', owner: 'bob' }, principal: bob,
  });
  assert.equal(deniedCreate.ok, false, JSON.stringify(deniedCreate));
  assert.equal(db.prepare('SELECT id FROM Doc WHERE id = ?').get('d2'), undefined, 'no row is created');

  const deniedUpdate = await app.dispatch({
    actionId: 'factory-deny-update', type: 'Doc.update',
    payload: { id: 'd1', title: 'Renamed' }, principal: alice,
  });
  assert.equal(deniedUpdate.ok, false, JSON.stringify(deniedUpdate));
  assert.equal(db.prepare('SELECT title FROM Doc WHERE id = ?').get('d1').title, 'Report');

  // Factory mayRow allows: the field .can still floors bob's planted secret.
  rowAllowed = true;
  const deniedSecret = await app.dispatch({
    actionId: 'factory-allow-plant', type: 'Doc.create',
    payload: { id: 'd3', title: 'Planted', owner: 'alice', secret: 'planted-by-bob' }, principal: bob,
  });
  assert.equal(deniedSecret.ok, false, JSON.stringify(deniedSecret));
  assert.equal(db.prepare('SELECT id FROM Doc WHERE id = ?').get('d3'), undefined);

  const allowed = await app.dispatch({
    actionId: 'factory-allow-plain', type: 'Doc.create',
    payload: { id: 'd4', title: 'Fine', owner: 'bob' }, principal: bob,
  });
  assert.equal(allowed.ok, true, JSON.stringify(allowed));
});

// ---- #427 authz semantics: no-db update cannot silently skip admission ----

test('no-db update of a floored field is refused by name (no authoritative current row), plain update still works', async (t) => {
  const app = workbench({ entities: [declareDoc()] });
  t.after(async () => { await app.shutdown(); });
  await app.start();

  const created = await app.dispatch({
    actionId: 'nodb427-create', type: 'Doc.create',
    payload: { id: 'n1', title: 'Plain', owner: 'alice' }, principal: bob,
  });
  assert.equal(created.ok, true, JSON.stringify(created));

  // Bob editing the owner-only secret would silently skip the field floor on
  // the in-memory kernel (no current row to admit against): refused by name,
  // exactly like a protected create, with no mutation emitted.
  const refused = await app.dispatch({
    actionId: 'nodb427-update-secret', type: 'Doc.update',
    payload: { id: 'n1', secret: 'pwned' }, principal: bob,
  });
  assert.equal(refused.ok, false, JSON.stringify(refused));
  assert.equal(refused.failure.category, 'invalid-input', 'named refusal, never internal');
  assert.match(refused.failure.message, /async handler.*durable dispatch path/);

  // Even the owner is refused: without a current row the floor cannot run at
  // all, so admission is never half-applied against a guessed row.
  const ownerRefused = await app.dispatch({
    actionId: 'nodb427-update-secret-owner', type: 'Doc.update',
    payload: { id: 'n1', secret: 'alice-value' }, principal: alice,
  });
  assert.equal(ownerRefused.ok, false, JSON.stringify(ownerRefused));
  assert.equal(ownerRefused.failure.category, 'invalid-input');

  // Plain updates need no field admission and keep working in-memory.
  const plain = await app.dispatch({
    actionId: 'nodb427-update-title', type: 'Doc.update',
    payload: { id: 'n1', title: 'Renamed' }, principal: bob,
  });
  assert.equal(plain.ok, true, JSON.stringify(plain));
});

// ---- #427 review P2-1: raw admitRow boundary + undefined-returning bodies ----

test('admitRow fieldOp denies (never throws) on a throwing body; undefined-returning body denies cleanly', async () => {
  const Throwing = entity('ThrowAdmitDoc', {
    title: text(),
    owner: text(),
    secret: text().can(() => { throw new Error('body-boom-secret'); }),
    blank: text().can(async () => undefined),
    checks: { owner: ({ entity: row, principal }) => row.owner === principal.id },
    grant: () => [scope(() => everyone()).can(async () => grant(read, write, subscribe))],
  });
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE ThrowAdmitDoc (id TEXT, title TEXT, owner TEXT, secret TEXT, blank TEXT)');
  const app = workbench({ db, entities: [Throwing] });
  const Doc = app.entity(Throwing);
  const row = Doc.deserializeRow({ id: 'd1', title: 'T', owner: 'alice', secret: 'x', blank: 'y' });

  // The annotated kernel authorizes through admitRow: a throwing field body
  // must resolve false (generic denial), never reject with the thrown text.
  assert.equal(await admitRow({ kind: 'fieldOp', entity: Doc, row, principal: alice, fieldName: 'secret', capability: write }), false);
  // An undefined-returning .can is a malformed decision: deny, do not throw.
  assert.equal(await mayFieldOp(Doc, 'blank', read, row, alice), false);
  assert.equal(await admitRow({ kind: 'fieldOp', entity: Doc, row, principal: alice, fieldName: 'blank', capability: read }), false);
  db.close();
});
