import { test } from 'node:test';
import assert from 'node:assert/strict';

import { entity, everyone, grant, read, scope, subscribe, text, write } from '../build/index.mjs';
import { createWorkbenchTestHarness } from '../build/server.mjs';

const Note = entity('HarnessNote', {
  title: text(),
  grant: [scope(() => everyone({})).can(() => grant(read, write, subscribe))],
});

test('test harness boots an in-memory app with header fixture principals', async () => {
  const harness = await createWorkbenchTestHarness({ entities: [Note], quiet: true });
  try {
    assert.match(harness.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.equal(harness.principalOf({ headers: { 'x-test-user': 'bob' } }).id, 'bob');
    assert.equal(harness.principalOf({ headers: {} }).id, 'alice');
    assert.equal(harness.principalOf({ headers: new Headers({ 'x-test-user': 'carol' }) }).id, 'carol');

    const created = await harness.app.dispatch({
      actionId: 'harness-note-create',
      type: 'HarnessNote.create',
      principal: harness.principal('alice'),
      payload: { id: 'n1', title: 'booted' },
    });
    assert.equal(created.ok, true, JSON.stringify(created));

    const listed = await fetch(`${harness.origin}/HarnessNote`, { headers: { 'x-test-user': 'bob' } });
    assert.equal(listed.status, 200);
    const rows = await listed.json();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, 'booted');

    const client = harness.queryAs('alice');
    assert.equal(typeof client.queryEntity, 'function');
    const page = await client.queryEntity('HarnessNote', { sort: { field: 'title', direction: 'asc' }, pageSize: 10 });
    assert.deepEqual(page.rows.map((row) => row.title), ['booted']);
  } finally {
    await harness.close();
  }
  assert.throws(() => harness.db.prepare('SELECT 1'), /not open/i);
});

test('test harness honors a caller-supplied default user and does not close a caller db', async () => {
  const { openSqliteDatabase } = await import('../build/sqlite-driver.mjs');
  const db = openSqliteDatabase(':memory:');
  const harness = await createWorkbenchTestHarness({ entities: [Note], db, defaultUser: 'zoe', quiet: true });
  try {
    assert.equal(harness.principalOf({ headers: {} }).id, 'zoe');
    assert.equal(harness.db, db);
  } finally {
    await harness.close();
  }
  // Caller-owned handle stays open after harness close.
  db.prepare('SELECT 1');
  db.close();
});
