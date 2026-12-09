import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import workbench, { deny, entity, everyone, grant, principal, read, ref, scope, text, write } from '../build/index.mjs';

const user = principal({ type: 'user', id: 'cascade-user' });
const grants = () => grant(read, write);

function fixture({ denyChildRemoval = false } = {}) {
  const Parent = entity('CascadeParent', { name: text(), grant: grants });
  const Child = entity('CascadeChild', {
    parentId: ref(Parent, { onRemove: 'cascade' }),
    name: text(),
    grant: denyChildRemoval
      ? () => [scope(({ fields }) => fields.name.is('A')).can(() => deny('child removal denied'))]
      : grants,
  });
  const Join = entity('CascadeJoin', {
    childId: ref(Child, { onRemove: 'cascade' }),
    name: text(),
    grant: grants,
  });
  const db = new DatabaseSync(':memory:');
  const app = workbench({ db, entities: [Parent, Child, Join] });
  return { Parent, Child, Join, db, app };
}

async function start(f) {
  await f.app.start();
  f.db.prepare('INSERT INTO CascadeParent (id, name) VALUES (?, ?)').run('parent', 'Parent');
  f.db.prepare('INSERT INTO CascadeChild (id, parentId, name) VALUES (?, ?, ?)').run('child-b', 'parent', 'B');
  f.db.prepare('INSERT INTO CascadeChild (id, parentId, name) VALUES (?, ?, ?)').run('child-a', 'parent', 'A');
  f.db.prepare('INSERT INTO CascadeJoin (id, childId, name) VALUES (?, ?, ?)').run('join-b', 'child-b', 'B');
  f.db.prepare('INSERT INTO CascadeJoin (id, childId, name) VALUES (?, ?, ?)').run('join-a', 'child-a', 'A');
}

test('opted-in removal emits descendant lifecycle events child-first and removes every row atomically', async (t) => {
  const f = fixture();
  t.after(async () => { await f.app.shutdown(); f.db.close(); });
  await start(f);

  const result = await f.app.dispatch({ actionId: 'cascade-remove', type: 'CascadeParent.remove', payload: { id: 'parent' }, principal: user });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.events.map((event) => event.type), [
    'CascadeJoin.removed', 'CascadeChild.removed', 'CascadeJoin.removed', 'CascadeChild.removed', 'CascadeParent.removed',
  ]);
  for (const table of ['CascadeParent', 'CascadeChild', 'CascadeJoin']) {
    assert.equal(f.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count, 0);
  }
  assert.equal(f.db.prepare("SELECT COUNT(*) AS count FROM _DeletedRowAnchor WHERE entity IN ('CascadeParent', 'CascadeChild', 'CascadeJoin')").get().count, 5);
  assert.equal(f.db.prepare("SELECT COUNT(*) AS count FROM _ActionReceipt WHERE actionId = 'cascade-remove'").get().count, 1);
});

test('cascade admission failure rolls back rows, log, deleted anchors, and receipt', async (t) => {
  const f = fixture({ denyChildRemoval: true });
  t.after(async () => { await f.app.shutdown(); f.db.close(); });
  await start(f);
  const result = await f.app.dispatch({ actionId: 'cascade-denied', type: 'CascadeParent.remove', payload: { id: 'parent' }, principal: user });
  assert.equal(result.ok, false);
  for (const table of ['CascadeParent', 'CascadeChild', 'CascadeJoin']) {
    assert.ok(f.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count > 0);
  }
  for (const table of ['_Log', '_DeletedRowAnchor', '_ActionReceipt']) {
    assert.equal(f.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count, 0);
  }
});

test('cascade declarations reject invalid targets, multiple owning refs, and cycles', async () => {
  const Lone = entity('CascadeLone', { name: text(), grant: grants });
  const Missing = entity('CascadeMissing', { parentId: ref('NoCascadeTarget', { onRemove: 'cascade' }), grant: grants });
  await assert.rejects(workbench({ db: new DatabaseSync(':memory:'), entities: [Lone, Missing] }).start(), /unknown cascade target/);

  const Parent = entity('CascadeMultiParent', { grant: grants });
  const Child = entity('CascadeMultiChild', { one: ref(Parent, { onRemove: 'cascade' }), two: ref(Parent, { onRemove: 'cascade' }), grant: grants });
  await assert.rejects(workbench({ db: new DatabaseSync(':memory:'), entities: [Parent, Child] }).start(), /only one onRemove ref/);

  const Left = entity('CascadeLeft', { rightId: ref('CascadeRight', { onRemove: 'cascade' }), grant: grants });
  const Right = entity('CascadeRight', { leftId: ref(Left, { onRemove: 'cascade' }), grant: grants });
  await assert.rejects(workbench({ db: new DatabaseSync(':memory:'), entities: [Left, Right] }).start(), /cascade cycle/);

  const Invalid = entity('CascadeInvalid', { name: text({ onRemove: 'cascade' }), grant: grants });
  await assert.rejects(workbench({ db: new DatabaseSync(':memory:'), entities: [Invalid] }).start(), /onRemove requires ref/);
});

test('cascade dispatch reads the root by id once and anchors carry the full preimage rows', async (t) => {
  const f = fixture();
  t.after(async () => { await f.app.shutdown(); f.db.close(); });

  // Count executions (not prepares: rawRow caches its statement) of by-id
  // full-row reads — the shape the pre-fix cascade issued 3N+2 times.
  let byIdReads = 0;
  const originalPrepare = f.db.prepare.bind(f.db);
  const byIdPattern = /^SELECT \* FROM \w+ WHERE id = \?$/;
  f.db.prepare = (sql) => {
    const statement = originalPrepare(sql);
    if (typeof sql === 'string' && byIdPattern.test(sql.trim())) {
      const originalGet = statement.get.bind(statement);
      statement.get = (...args) => { byIdReads++; return originalGet(...args); };
      const originalAll = statement.all.bind(statement);
      statement.all = (...args) => { byIdReads++; return originalAll(...args); };
    }
    return statement;
  };

  await start(f);
  byIdReads = 0;
  const result = await f.app.dispatch({ actionId: 'cascade-counted-remove', type: 'CascadeParent.remove', payload: { id: 'parent' }, principal: user });
  assert.equal(result.ok, true, JSON.stringify(result));
  // Exactly one by-id read survives: the root row the remove handler already
  // read for admission, now carried through enumeration, removedEvent, and
  // the deleted-row anchors instead of being re-read per row.
  assert.equal(byIdReads, 1);
  assert.deepEqual(result.events.map((event) => event.type), [
    'CascadeJoin.removed', 'CascadeChild.removed', 'CascadeJoin.removed', 'CascadeChild.removed', 'CascadeParent.removed',
  ]);

  const expectedAnchors = new Map([
    ['CascadeParent:parent', { id: 'parent', name: 'Parent' }],
    ['CascadeChild:child-a', { id: 'child-a', parentId: 'parent', name: 'A' }],
    ['CascadeChild:child-b', { id: 'child-b', parentId: 'parent', name: 'B' }],
    ['CascadeJoin:join-a', { id: 'join-a', childId: 'child-a', name: 'A' }],
    ['CascadeJoin:join-b', { id: 'join-b', childId: 'child-b', name: 'B' }],
  ]);
  const anchors = f.db.prepare('SELECT entity, id, row FROM _DeletedRowAnchor').all();
  assert.equal(anchors.length, expectedAnchors.size);
  for (const anchor of anchors) {
    const parsed = JSON.parse(anchor.row);
    const expected = expectedAnchors.get(`${anchor.entity}:${anchor.id}`);
    assert.ok(expected, `unexpected anchor ${anchor.entity}:${anchor.id}`);
    for (const [field, value] of Object.entries(expected)) assert.equal(parsed[field], value, `${anchor.entity}:${anchor.id} anchor ${field}`);
  }

  // The preimage rides a symbol key, never event data: nothing full-row may
  // reach the committed log.
  const logRows = f.db.prepare("SELECT eventData FROM _Log WHERE actionId = 'cascade-counted-remove'").all();
  assert.equal(logRows.length, 5);
  for (const { eventData } of logRows) {
    assert.equal(eventData.includes('parentId'), false);
    assert.equal(eventData.includes('childId'), false);
  }
});

test('mutating grant code cannot rewrite cascade identity, anchors, or survivors', async (t) => {
  // Regression (#335 follow-up): the traversal carried full row objects that
  // were then exposed to user `.can` code. A root grant mutating `id` during
  // admission silently removed nothing; a child grant mutating fields leaked
  // into the deleted-row anchors. Decisions must still see the values the
  // grant saw; only its write-back into the carried row is discarded.
  const Parent = entity('MutatingCascadeParent', {
    name: text(),
    grant: () => [scope(() => everyone()).can(({ entity: row }) => {
      row.id = 'mutated-parent';
      return grant(read, write);
    })],
  });
  const Child = entity('MutatingCascadeChild', {
    parentId: ref(Parent, { onRemove: 'cascade' }),
    name: text(),
    grant: () => [scope(() => everyone()).can(({ entity: row }) => {
      row.name = 'mutated-child';
      row.id = 'mutated-child';
      return grant(read, write);
    })],
  });
  const db = new DatabaseSync(':memory:');
  const app = workbench({ db, entities: [Parent, Child] });
  t.after(async () => { await app.shutdown(); db.close(); });
  await app.start();
  db.prepare('INSERT INTO MutatingCascadeParent (id, name) VALUES (?, ?)').run('parent', 'Parent');
  db.prepare('INSERT INTO MutatingCascadeChild (id, parentId, name) VALUES (?, ?, ?)').run('child-a', 'parent', 'A');
  db.prepare('INSERT INTO MutatingCascadeChild (id, parentId, name) VALUES (?, ?, ?)').run('child-b', 'parent', 'B');
  const storedParent = { ...db.prepare('SELECT * FROM MutatingCascadeParent WHERE id = ?').get('parent') };
  const storedChildren = db.prepare('SELECT * FROM MutatingCascadeChild ORDER BY id ASC').all().map((row) => ({ ...row }));

  const result = await app.dispatch({ actionId: 'mutating-cascade-remove', type: 'MutatingCascadeParent.remove', payload: { id: 'parent' }, principal: user });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.events.map((event) => event.type), [
    'MutatingCascadeChild.removed', 'MutatingCascadeChild.removed', 'MutatingCascadeParent.removed',
  ]);
  assert.equal(result.events.at(-1).data.id, 'parent');

  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM MutatingCascadeParent').get().count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM MutatingCascadeChild').get().count, 0);

  const expectedAnchors = new Map([
    [`MutatingCascadeParent:${storedParent.id}`, storedParent],
    ...storedChildren.map((row) => [`MutatingCascadeChild:${row.id}`, row]),
  ]);
  const anchors = db.prepare('SELECT entity, id, row FROM _DeletedRowAnchor').all();
  assert.equal(anchors.length, expectedAnchors.size);
  for (const anchor of anchors) {
    assert.deepEqual(JSON.parse(anchor.row), expectedAnchors.get(`${anchor.entity}:${anchor.id}`), `${anchor.entity}:${anchor.id} anchor`);
  }
});
