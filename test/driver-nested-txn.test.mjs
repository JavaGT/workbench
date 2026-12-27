// Nested transactions. txn, exclusiveTxn and readSnapshotTxn run when the
// handle already has an open transaction: a write unit uses a SAVEPOINT and the
// caller's BEGIN ... COMMIT / ROLLBACK owns the result. Covers the driver
// dispatchers on three handle kinds, and app.dispatch / app.batch run inside a
// caller's BEGIN IMMEDIATE.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Database } from 'bun:sqlite';

import { begin, exclusiveTxn, readSnapshotTxn, txn } from '../build/driver.mjs';
import { openSqliteDatabase } from '../build/sqlite-driver.mjs';
import { ref, scope, grant, read, write, subscribe, everyone, text } from '../build/index.mjs';
import workbench, { entity } from '../build/internal.mjs';
import { principal } from '../build/principal.mjs';

const HANDLE_KINDS = [
  ['raw node:sqlite DatabaseSync', () => new DatabaseSync(':memory:')],
  ['raw bun:sqlite Database', () => new Database(':memory:')],
  ['Workbench SQLite driver', () => openSqliteDatabase(':memory:')],
];

// The same check the driver uses to see whether a transaction is open.
const inTransaction = (db) => Boolean(db.isTransaction || db.inTransaction);

// Records every exec() call so a test can assert the exact transaction SQL.
function recordExec(db) {
  const statements = [];
  const exec = db.exec.bind(db);
  db.exec = (sql, ...rest) => {
    statements.push(sql);
    return exec(sql, ...rest);
  };
  return statements;
}

const TRANSACTION_SQL = /^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/;
const transactionOnly = (statements) => statements.filter((sql) => TRANSACTION_SQL.test(sql));

function createT(db) {
  db.exec('CREATE TABLE T (v TEXT NOT NULL)');
}
function insert(db, v) {
  db.prepare('INSERT INTO T (v) VALUES (?)').run(v);
}
function values(db) {
  return db.prepare('SELECT v FROM T ORDER BY rowid').all().map((row) => row.v);
}

for (const [kind, open] of HANDLE_KINDS) {
  test(`${kind}: txn nests in an open transaction and commits with it`, async (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    db.exec('BEGIN IMMEDIATE');
    const result = await txn(db, () => {
      insert(db, 'inner');
      return 'done';
    });
    assert.equal(result, 'done');
    assert.ok(inTransaction(db), 'outer transaction is still open');
    db.exec('COMMIT');
    assert.deepEqual(values(db), ['inner']);
  });

  test(`${kind}: a nested txn disappears when the outer transaction rolls back`, async (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    db.exec('BEGIN IMMEDIATE');
    await txn(db, () => insert(db, 'inner'));
    db.exec('ROLLBACK');
    assert.deepEqual(values(db), []);
  });

  test(`${kind}: a failing nested txn undoes only its own writes`, async (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    db.exec('BEGIN IMMEDIATE');
    insert(db, 'outer-before');
    await assert.rejects(
      txn(db, () => {
        insert(db, 'inner');
        throw new Error('inner failed');
      }),
      /inner failed/,
    );
    assert.ok(inTransaction(db), 'outer transaction survives the inner failure');
    insert(db, 'outer-after');
    db.exec('COMMIT');
    assert.deepEqual(values(db), ['outer-before', 'outer-after']);
  });

  test(`${kind}: multi-level nesting gives each level its own savepoint`, async (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    const statements = recordExec(db);
    db.exec('BEGIN IMMEDIATE');
    await txn(db, async () => {
      insert(db, 'a');
      await txn(db, async () => {
        insert(db, 'b');
        await assert.rejects(
          txn(db, () => {
            insert(db, 'c');
            throw new Error('level c failed');
          }),
          /level c failed/,
        );
        insert(db, 'b2');
      });
      insert(db, 'a2');
    });
    db.exec('COMMIT');
    assert.deepEqual(values(db), ['a', 'b', 'b2', 'a2']);

    const savepoints = transactionOnly(statements)
      .filter((sql) => sql.startsWith('SAVEPOINT '))
      .map((sql) => sql.split(' ')[1]);
    assert.equal(new Set(savepoints).size, 3, 'three distinct savepoint names');
    const [outer, middle, inner] = savepoints;
    assert.deepEqual(transactionOnly(statements), [
      'BEGIN IMMEDIATE',
      `SAVEPOINT ${outer}`,
      `SAVEPOINT ${middle}`,
      `SAVEPOINT ${inner}`,
      `ROLLBACK TO SAVEPOINT ${inner}`,
      `RELEASE SAVEPOINT ${inner}`,
      `RELEASE SAVEPOINT ${middle}`,
      `RELEASE SAVEPOINT ${outer}`,
      'COMMIT',
    ]);
  });

  test(`${kind}: exclusiveTxn nests in an open transaction and undoes only its own failure`, (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    db.exec('BEGIN IMMEDIATE');
    exclusiveTxn(db, () => insert(db, 'kept'));
    assert.throws(
      () => exclusiveTxn(db, () => {
        insert(db, 'lost');
        throw new Error('exclusive failed');
      }),
      /exclusive failed/,
    );
    assert.ok(inTransaction(db), 'outer transaction survives the inner failure');
    db.exec('COMMIT');
    assert.deepEqual(values(db), ['kept']);
  });

  test(`${kind}: readSnapshotTxn inside an open transaction runs in place and leaves it open`, async (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    const statements = recordExec(db);
    db.exec('BEGIN IMMEDIATE');
    insert(db, 'pending');
    const issuedBefore = statements.length;
    const seen = await readSnapshotTxn(db, () => values(db));
    assert.deepEqual(seen, ['pending'], 'the read sees the open transaction\'s own write');
    assert.deepEqual(transactionOnly(statements.slice(issuedBefore)), [], 'no transaction SQL is issued');
    await assert.rejects(readSnapshotTxn(db, () => { throw new Error('read failed'); }), /read failed/);
    assert.ok(inTransaction(db), 'outer transaction is still open after the read');
    db.exec('COMMIT');
    assert.deepEqual(values(db), ['pending']);
  });

  test(`${kind}: top-level txn keeps BEGIN IMMEDIATE / COMMIT, and ROLLBACK on throw`, async (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    const statements = recordExec(db);
    await txn(db, () => insert(db, 'ok'));
    assert.deepEqual(transactionOnly(statements), ['BEGIN IMMEDIATE', 'COMMIT']);
    statements.length = 0;
    await assert.rejects(txn(db, () => { throw new Error('top-level failed'); }), /top-level failed/);
    assert.deepEqual(transactionOnly(statements), ['BEGIN IMMEDIATE', 'ROLLBACK']);
    assert.equal(inTransaction(db), false);
    assert.deepEqual(values(db), ['ok']);
  });

  test(`${kind}: top-level exclusiveTxn keeps BEGIN EXCLUSIVE / COMMIT, and ROLLBACK on throw`, (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    const statements = recordExec(db);
    exclusiveTxn(db, () => insert(db, 'ok'));
    assert.deepEqual(transactionOnly(statements), ['BEGIN EXCLUSIVE', 'COMMIT']);
    statements.length = 0;
    assert.throws(() => exclusiveTxn(db, () => { throw new Error('exclusive top-level failed'); }), /exclusive top-level failed/);
    assert.deepEqual(transactionOnly(statements), ['BEGIN EXCLUSIVE', 'ROLLBACK']);
    assert.equal(inTransaction(db), false);
  });

  test(`${kind}: top-level readSnapshotTxn keeps BEGIN / COMMIT and never rolls back`, async (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    const statements = recordExec(db);
    assert.deepEqual(await readSnapshotTxn(db, () => values(db)), []);
    assert.deepEqual(transactionOnly(statements), ['BEGIN', 'COMMIT']);
    statements.length = 0;
    await assert.rejects(readSnapshotTxn(db, () => { throw new Error('snapshot failed'); }), /snapshot failed/);
    assert.deepEqual(transactionOnly(statements), ['BEGIN', 'COMMIT']);
    assert.equal(inTransaction(db), false);
  });

  test(`${kind}: begin() stays top-level only and still fails inside an open transaction`, (t) => {
    const db = open();
    t.after(() => db.close());
    createT(db);
    db.exec('BEGIN IMMEDIATE');
    assert.throws(() => begin(db), /transaction/);
    assert.ok(inTransaction(db), 'the failed begin leaves the outer transaction open');
    db.exec('ROLLBACK');
  });
}

// ---- app.dispatch / app.batch inside a caller's transaction ----

const alice = principal({ type: 'user', id: 'alice' });

function ownedNote() {
  return entity('NestedNote', {
    body: text(),
    owner: ref('User', { role: 'owner', readonly: true }),

    grant: () => [
      scope(() => everyone()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write, subscribe) : grant(read),
      ),
    ],
  });
}

// Read-only: every create is denied after the savepoint is open.
function readOnlyNote() {
  return entity('NestedDenied', {
    body: text(),

    grant: () => [scope(() => everyone()).can(() => grant(read))],
  });
}

async function appFor(t, db) {
  const app = workbench({ db });
  app.mount('/notes', ownedNote());
  app.mount('/denied', readOnlyNote());
  await app.ddl();
  app.listen(0, { principalOf: () => alice });
  await app.ready;
  t.after(() => { app.httpServer.close(); db.close(); });
  return app;
}

const bodies = (db) => db.prepare('SELECT body FROM NestedNote ORDER BY body').all().map((row) => row.body);
const receiptCount = (db, actionId) =>
  db.prepare('SELECT COUNT(*) AS c FROM _ActionReceipt WHERE actionId = ?').get(actionId).c;
const logCount = (db, actionId) =>
  db.prepare('SELECT COUNT(*) AS c FROM _Log WHERE actionId = ?').get(actionId).c;

test('app.dispatch inside an outer BEGIN IMMEDIATE commits its log, row and receipt with it', async (t) => {
  const db = new DatabaseSync(':memory:');
  const app = await appFor(t, db);
  db.exec('BEGIN IMMEDIATE');
  const result = await app.dispatch({ type: 'NestedNote.create', payload: { body: 'kept' }, actionId: 'nested-create', principal: alice });
  assert.equal(result.ok, true);
  assert.equal(receiptCount(db, 'nested-create'), 1, 'receipt visible inside the outer transaction');
  db.exec('COMMIT');
  assert.deepEqual(bodies(db), ['kept']);
  assert.equal(receiptCount(db, 'nested-create'), 1);
  assert.ok(logCount(db, 'nested-create') >= 1, 'log events committed');
});

test('app.dispatch inside an outer transaction that rolls back leaves no log, row or receipt', async (t) => {
  const db = new DatabaseSync(':memory:');
  const app = await appFor(t, db);
  db.exec('BEGIN IMMEDIATE');
  const result = await app.dispatch({ type: 'NestedNote.create', payload: { body: 'gone' }, actionId: 'nested-gone', principal: alice });
  assert.equal(result.ok, true);
  db.exec('ROLLBACK');
  assert.deepEqual(bodies(db), []);
  assert.equal(receiptCount(db, 'nested-gone'), 0);
  assert.equal(logCount(db, 'nested-gone'), 0);
});

test('app.batch inside an outer BEGIN IMMEDIATE commits as one unit with the outer transaction', async (t) => {
  const db = new DatabaseSync(':memory:');
  const app = await appFor(t, db);
  db.exec('BEGIN IMMEDIATE');
  const result = await app.batch([
    { type: 'NestedNote.create', payload: { body: 'first' } },
    { type: 'NestedNote.create', payload: { body: 'second' } },
  ], { principal: alice });
  assert.equal(result.ok, true);
  db.exec('COMMIT');
  assert.deepEqual(bodies(db), ['first', 'second']);
  assert.equal(new Set(result.events.map((event) => event.actionId)).size, 1, 'one composed commit');
  assert.equal(receiptCount(db, result.events[0].actionId), 1);
});

test('app.batch inside an outer transaction that rolls back leaves nothing behind', async (t) => {
  const db = new DatabaseSync(':memory:');
  const app = await appFor(t, db);
  db.exec('BEGIN IMMEDIATE');
  const result = await app.batch([
    { type: 'NestedNote.create', payload: { body: 'first' } },
    { type: 'NestedNote.create', payload: { body: 'second' } },
  ], { principal: alice });
  assert.equal(result.ok, true);
  const actionId = result.events[0].actionId;
  db.exec('ROLLBACK');
  assert.deepEqual(bodies(db), []);
  assert.equal(receiptCount(db, actionId), 0);
  assert.equal(logCount(db, actionId), 0);
});

test('a denied dispatch inside an outer transaction rolls back only itself', async (t) => {
  const db = new DatabaseSync(':memory:');
  const app = await appFor(t, db);
  db.exec('BEGIN IMMEDIATE');
  const before = await app.dispatch({ type: 'NestedNote.create', payload: { body: 'before' }, actionId: 'before', principal: alice });
  const denied = await app.dispatch({ type: 'NestedDenied.create', payload: { body: 'nope' }, actionId: 'denied', principal: alice });
  assert.equal(denied.ok, false);
  assert.equal(denied.failure.category, 'denied');
  const after = await app.dispatch({ type: 'NestedNote.create', payload: { body: 'after' }, actionId: 'after', principal: alice });
  assert.equal(after.ok, true);
  assert.equal(before.ok, true);
  assert.equal(receiptCount(db, 'denied'), 0, 'denied action left no receipt');
  db.exec('COMMIT');
  assert.deepEqual(bodies(db), ['after', 'before']);
});

test('a conflicting reused actionId inside an outer transaction fails cleanly and keeps the outer writes', async (t) => {
  const db = new DatabaseSync(':memory:');
  const app = await appFor(t, db);
  db.exec('BEGIN IMMEDIATE');
  // A single dispatch that reuses an actionId is a dedupe, not a conflict; the
  // conflict check compares batches, so the reuse goes through dispatchBatch.
  const first = await app.kernel.dispatchBatch({ actionId: 'dup', actions: [{ type: 'NestedNote.create', payload: { body: 'first' } }], principal: alice });
  assert.equal(first.ok, true);
  const conflict = await app.kernel.dispatchBatch({ actionId: 'dup', actions: [{ type: 'NestedNote.create', payload: { body: 'second' } }], principal: alice });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.failure.category, 'conflict');
  assert.ok(inTransaction(db), 'outer transaction still open after the conflict');
  db.exec('COMMIT');
  assert.deepEqual(bodies(db), ['first']);
});

test('a batch that fails after its first write undoes that write and keeps the outer transaction', async (t) => {
  const db = new DatabaseSync(':memory:');
  const app = await appFor(t, db);
  db.exec('BEGIN IMMEDIATE');
  assert.equal((await app.dispatch({ type: 'NestedNote.create', payload: { body: 'keep' }, actionId: 'keep', principal: alice })).ok, true);
  const batch = await app.batch([
    { type: 'NestedNote.create', payload: { body: 'half-written' } },
    { type: 'NestedDenied.create', payload: { body: 'denied' } },
  ], { principal: alice });
  assert.equal(batch.ok, false);
  assert.equal(batch.failure.category, 'denied');
  assert.deepEqual(bodies(db), ['keep'], 'the batch\'s first write is undone inside the outer transaction');
  assert.ok(inTransaction(db));
  db.exec('COMMIT');
  assert.deepEqual(bodies(db), ['keep']);
});
