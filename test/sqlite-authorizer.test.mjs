import { test } from 'node:test';
import assert from 'node:assert/strict';

import { openSqliteDatabase } from '../build/sqlite-driver.mjs';

// bun:sqlite has no sqlite3_set_authorizer, so the driver simulates it at
// prepare() time. These tests pin the simulation contract: callbacks see
// parsed actions, denial throws, and statements the parser cannot
// recognize fail closed instead of slipping through unpoliced.

const SQLITE_OK = 0;
const SQLITE_INSERT = 18;
const SQLITE_DELETE = 9;
const SQLITE_READ = 20;
const SQLITE_SELECT = 21;
const SQLITE_UPDATE = 23;
const SQLITE_FUNCTION = 31;

function memoryDb() {
  const db = openSqliteDatabase(':memory:');
  db.exec('CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT)');
  db.exec('CREATE TABLE owned (id TEXT PRIMARY KEY)');
  return db;
}

function recordingAuthorizer(seen, decide) {
  return (actionCode, arg1, arg2, dbName) => {
    seen.push({ actionCode, arg1, arg2, dbName });
    return decide ? decide(actionCode, arg1, arg2) : SQLITE_OK;
  };
}

test('Bun handles always expose setAuthorizer', () => {
  const db = memoryDb();
  try {
    assert.equal(typeof db.setAuthorizer, 'function');
  } finally {
    db.close();
  }
});

test('prepare reports SELECT, READ, INSERT, UPDATE, DELETE and FUNCTION actions', () => {
  const db = memoryDb();
  try {
    const seen = [];
    db.setAuthorizer(recordingAuthorizer(seen));
    db.prepare('SELECT id FROM notes WHERE id = ?');
    db.prepare(`INSERT INTO notes (id, title) VALUES (?, 'x')`);
    db.prepare('UPDATE notes SET title = ? WHERE id = ?');
    db.prepare('DELETE FROM notes WHERE id = ?');
    // The authorizer approves the FUNCTION action, then the engine rejects
    // the unknown function at prepare time.
    assert.throws(() => db.prepare('SELECT my_custom_function(id) FROM notes'), /no such function/);
    db.setAuthorizer(null);

    const has = (actionCode, arg1, arg2 = null) =>
      seen.some((a) => a.actionCode === actionCode && a.arg1 === arg1 && a.arg2 === arg2 && a.dbName === 'main');
    assert.ok(has(SQLITE_SELECT, null), 'SELECT action reported');
    assert.ok(has(SQLITE_READ, 'notes'), 'READ notes reported');
    assert.ok(has(SQLITE_INSERT, 'notes'), 'INSERT notes reported');
    assert.ok(has(SQLITE_UPDATE, 'notes'), 'UPDATE notes reported');
    assert.ok(has(SQLITE_DELETE, 'notes'), 'DELETE notes reported');
    assert.ok(has(SQLITE_FUNCTION, null, 'my_custom_function'), 'FUNCTION my_custom_function reported');
  } finally {
    db.close();
  }
});

test('a denying callback makes prepare throw and the statement never reaches the engine', () => {
  const db = memoryDb();
  try {
    db.setAuthorizer(recordingAuthorizer([], (actionCode) => (actionCode === SQLITE_INSERT ? 1 : SQLITE_OK)));
    assert.throws(() => db.prepare('INSERT INTO notes (id) VALUES (?)'), /authorizer denied notes/);
    db.setAuthorizer(null);
    const row = db.prepare('SELECT COUNT(*) AS n FROM notes').get();
    assert.equal(row.n, 0);
  } finally {
    db.close();
  }
});

test('unrecognized write statements fail closed even under an allow-all callback', () => {
  const db = memoryDb();
  try {
    db.setAuthorizer(recordingAuthorizer([]));
    assert.throws(() => db.prepare('DELETE FROM'), /unrecognized statement/);
    assert.throws(() => db.prepare('INSERT INTO'), /unrecognized statement/);
    assert.throws(() => db.prepare('INSERT INTO (SELECT 1)'), /unrecognized statement/);
    db.setAuthorizer(null);
  } finally {
    db.close();
  }
});

test('clearing the authorizer stops policing prepare', () => {
  const db = memoryDb();
  try {
    db.setAuthorizer(() => 1);
    assert.throws(() => db.prepare('SELECT id FROM notes'));
    db.setAuthorizer(null);
    db.prepare('SELECT id FROM notes');
  } finally {
    db.close();
  }
});

test('exec is not policed by the simulated authorizer', () => {
  const db = memoryDb();
  try {
    db.setAuthorizer(() => 1);
    db.exec("INSERT INTO notes (id, title) VALUES ('free', 'pass')");
    db.setAuthorizer(null);
    const row = db.prepare('SELECT title FROM notes WHERE id = ?').get('free');
    assert.equal(row.title, 'pass');
  } finally {
    db.close();
  }
});
