// Resumable blob uploads (#478): sessions, quotas, owner checks, expiry, and the
// v14 migration. Each HTTP test starts its own app on a temporary blob root.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { text, ref, blob, scope, grant, read, write, subscribe, principal } from '../build/index.mjs';
import workbench, { entity } from '../build/internal.mjs';
import { executeFrameworkDDL } from '../build/ddl.mjs';
import { runWorkbenchMigrations, WORKBENCH_MIGRATIONS } from '../build/workbench-migrations.mjs';
import { MIGRATION_LEDGER_TABLE } from '../build/migration-ledger.mjs';

function noteEntity() {
  return entity('Note', {
    body: text(),
    photo: blob(),
    owner: ref('User', { role: 'owner', readonly: true }),
    grant: () => [
      scope(({ is }) => is.owner()).can(async ({ is }) =>
        (await is.owner()) ? grant(read, write, subscribe) : grant(read)),
    ],
  });
}

// The caller is the `x-user` header, so one test can act as several people.
async function harness(t, quotas = {}) {
  const db = new DatabaseSync(':memory:');
  const root = mkdtempSync(path.join(tmpdir(), 'workbench-resumable-'));
  const app = workbench({ db, blobs: { root, quotas } });
  app.mount('/notes', noteEntity());
  await app.ddl();
  app.listen(0, { principalOf: (req) => principal({ type: 'user', id: req.headers['x-user'] ?? 'u1' }) });
  await app.ready;
  const base = `http://127.0.0.1:${app.httpServer.address().port}`;
  t.after(() => {
    app.httpServer.close();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { app, db, base, root, stagingDir: path.join(root, '.resumable-uploads') };
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const call = (base, user, pathname, init = {}) =>
  fetch(`${base}${pathname}`, { ...init, headers: { 'x-user': user, ...init.headers } });

function openSession(base, user, body, scopeKey) {
  const query = scopeKey ? `?scope=${scopeKey}` : '';
  return call(base, user, `/blobs/uploads${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ filename: 'file.bin', contentType: 'application/octet-stream', ...body }),
  });
}

function sendChunk(base, user, id, offset, bytes) {
  return call(base, user, `/blobs/uploads/${id}`, {
    method: 'PATCH',
    headers: { 'upload-offset': String(offset), 'content-type': 'application/offset+octet-stream' },
    body: bytes,
  });
}

function finalize(base, user, id) {
  return call(base, user, `/blobs/uploads/${id}/finalize`, { method: 'POST' });
}

function singleUpload(base, user, bytes, scopeKey) {
  const query = scopeKey ? `?scope=${scopeKey}` : '';
  return call(base, user, `/blobs${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: bytes,
  });
}

async function json(response) {
  return { status: response.status, body: await response.json() };
}

function stagedFiles(stagingDir) {
  return existsSync(stagingDir) ? readdirSync(stagingDir) : [];
}

test('a session survives a dropped chunk, finalizes once, and serves the same bytes', async (t) => {
  const { base, db, stagingDir } = await harness(t);
  const payload = randomBytes(60_000);
  const opened = await json(await openSession(base, 'u1', { expectedSize: payload.length, expectedSha256: sha256(payload), filename: 'clip.mp4', contentType: 'video/mp4' }));
  assert.equal(opened.status, 201);
  assert.equal(opened.body.status, 'open');
  assert.equal(opened.body.receivedBytes, 0);

  const first = await json(await sendChunk(base, 'u1', opened.body.id, 0, payload.subarray(0, 25_000)));
  assert.equal(first.body.receivedBytes, 25_000);

  // A chunk whose body is cut off mid-stream must not change the session.
  const cut = new ReadableStream({
    start(controller) {
      controller.enqueue(payload.subarray(25_000, 27_000));
      controller.error(new Error('network dropped'));
    },
  });
  await assert.rejects(fetch(`${base}/blobs/uploads/${opened.body.id}`, {
    method: 'PATCH',
    headers: { 'x-user': 'u1', 'upload-offset': '25000' },
    body: cut,
    duplex: 'half',
  }));

  const status = await json(await call(base, 'u1', `/blobs/uploads/${opened.body.id}`));
  assert.equal(status.body.receivedBytes, 25_000, 'the client resumes from the recorded offset');

  for (let offset = 25_000; offset < payload.length; offset += 20_000) {
    const end = Math.min(offset + 20_000, payload.length);
    const sent = await json(await sendChunk(base, 'u1', opened.body.id, offset, payload.subarray(offset, end)));
    assert.equal(sent.status, 200);
    assert.equal(sent.body.receivedBytes, end);
  }

  const done = await json(await finalize(base, 'u1', opened.body.id));
  assert.equal(done.status, 200);
  assert.equal(done.body.size, payload.length);
  assert.equal(done.body.sha256, sha256(payload));
  assert.equal(done.body.mime, 'video/mp4');

  const again = await json(await finalize(base, 'u1', opened.body.id));
  assert.equal(again.body.id, done.body.id, 'a repeated finalize returns the same blob');

  const row = db.prepare('SELECT COUNT(*) AS c FROM BlobStore WHERE id = ?').get(done.body.id);
  assert.equal(row.c, 1, 'one blob row, however many finalize calls');
  assert.deepEqual(stagedFiles(stagingDir), [], 'the staging file is gone after finalize');

  const note = await json(await call(base, 'u1', '/notes', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'n', photo: done.body.id }),
  }));
  const served = await call(base, 'u1', `/blobs/Note/${note.body.id}/photo`);
  assert.equal(served.status, 200);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), payload, 'the authorized read returns the uploaded bytes');
});

test('an out-of-order chunk gets 409 with the bytes already received', async (t) => {
  const { base } = await harness(t);
  const opened = await json(await openSession(base, 'u1', { expectedSize: 10 }));
  const wrong = await json(await sendChunk(base, 'u1', opened.body.id, 5, Buffer.from('12345')));
  assert.equal(wrong.status, 409);
  assert.equal(wrong.body.failure.details.receivedBytes, 0);
  const right = await json(await sendChunk(base, 'u1', opened.body.id, 0, Buffer.from('12345')));
  assert.equal(right.status, 200);
  assert.equal(right.body.receivedBytes, 5);
});

test('finalize refuses an incomplete upload and a checksum mismatch, and registers nothing', async (t) => {
  const { base, db } = await harness(t);
  const opened = await json(await openSession(base, 'u1', { expectedSize: 10, expectedSha256: sha256(Buffer.from('0123456789')) }));
  await sendChunk(base, 'u1', opened.body.id, 0, Buffer.from('01234'));
  const early = await json(await finalize(base, 'u1', opened.body.id));
  assert.equal(early.status, 409);
  assert.equal(early.body.failure.details.receivedBytes, 5);

  await sendChunk(base, 'u1', opened.body.id, 5, Buffer.from('98765'));
  const mismatch = await json(await finalize(base, 'u1', opened.body.id));
  assert.equal(mismatch.status, 422);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM BlobStore').get().c, 0, 'no blob row was registered');

  const aborted = await json(await call(base, 'u1', `/blobs/uploads/${opened.body.id}`, { method: 'DELETE' }));
  assert.equal(aborted.body.status, 'aborted');
});

test('a single POST and resumable sessions share the byte quotas, including bytes held in flight', async (t) => {
  const { app, base } = await harness(t, { maxFileBytes: 100, maxOwnerBytes: 150, maxScopeBytes: 120, maxTotalBytes: 300 });

  assert.equal((await singleUpload(base, 'u1', Buffer.alloc(101))).status, 413, 'maxFileBytes is enforced on POST /blobs');
  assert.equal((await singleUpload(base, 'u1', Buffer.alloc(100), 'p1')).status, 201);

  const overScope = await json(await openSession(base, 'u1', { expectedSize: 50 }, 'p1'));
  assert.equal(overScope.status, 413, 'maxScopeBytes is enforced on a session');
  assert.equal(overScope.body.failure.details.limit, 'scope');

  assert.equal((await openSession(base, 'u1', { expectedSize: 50 }, 'p2')).status, 201);
  assert.equal((await openSession(base, 'u1', { expectedSize: 1 }, 'p2')).status, 413, 'the owner limit counts open sessions');

  assert.equal((await openSession(base, 'u2', { expectedSize: 101 })).status, 413, 'maxFileBytes applies to sessions');
  assert.equal((await openSession(base, 'u2', { expectedSize: 100 }, 'p3')).status, 201);
  assert.equal((await singleUpload(base, 'u3', Buffer.alloc(60))).status, 413, 'maxTotalBytes counts everything held');

  const held = app.blobs.quota.reserveDirectUpload({ ownerId: 'u4', scope: null, bytes: 40 });
  const blockedByHold = await json(await openSession(base, 'u4', { expectedSize: 20 }));
  assert.equal(blockedByHold.status, 413, 'a single upload holding bytes in flight blocks a session');
  held();
  assert.equal((await openSession(base, 'u4', { expectedSize: 20 })).status, 201, 'releasing the hold frees the bytes');
});

test('the concurrency cap returns 429 and frees a slot on finalize, abort and expiry', async (t) => {
  const { app, base, db } = await harness(t, { maxConcurrentUploads: 2 });
  const s1 = (await json(await openSession(base, 'u1', { expectedSize: 4 }))).body;
  const s2 = (await json(await openSession(base, 'u1', { expectedSize: 4 }))).body;
  assert.equal((await openSession(base, 'u1', { expectedSize: 4 })).status, 429);
  assert.equal((await openSession(base, 'u2', { expectedSize: 4 })).status, 201, 'the cap is per owner');

  await sendChunk(base, 'u1', s1.id, 0, Buffer.from('abcd'));
  assert.equal((await finalize(base, 'u1', s1.id)).status, 200);
  const s3 = (await json(await openSession(base, 'u1', { expectedSize: 4 }))).body;

  await call(base, 'u1', `/blobs/uploads/${s2.id}`, { method: 'DELETE' });
  const s4 = (await json(await openSession(base, 'u1', { expectedSize: 4 }))).body;
  assert.equal((await openSession(base, 'u1', { expectedSize: 4 })).status, 429);

  db.prepare("UPDATE _BlobUploadSession SET expiresAt = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(s3.id);
  const reaped = await app.blobs.reapExpiredUploadSessions();
  assert.equal(reaped.expired, 1);
  assert.equal((await openSession(base, 'u1', { expectedSize: 4 })).status, 201, 'expiry frees the slot');
  assert.ok(s4.id);
});

test('another caller cannot inspect, append, finalize or abort a session', async (t) => {
  const { base } = await harness(t);
  const owned = (await json(await openSession(base, 'u1', { expectedSize: 3 }))).body;

  assert.equal((await call(base, 'u2', `/blobs/uploads/${owned.id}`)).status, 404);
  assert.equal((await sendChunk(base, 'u2', owned.id, 0, Buffer.from('abc'))).status, 404);
  assert.equal((await finalize(base, 'u2', owned.id)).status, 404);
  assert.equal((await call(base, 'u2', `/blobs/uploads/${owned.id}`, { method: 'DELETE' })).status, 404);

  const unchanged = await json(await call(base, 'u1', `/blobs/uploads/${owned.id}`));
  assert.equal(unchanged.body.status, 'open');
  assert.equal(unchanged.body.receivedBytes, 0);
});

test('the expiry reaper removes stale and stray staging files and frees the quota', async (t) => {
  const { app, base, db, stagingDir } = await harness(t, { maxOwnerBytes: 10 });
  const stale = (await json(await openSession(base, 'u1', { expectedSize: 10 }))).body;
  assert.equal((await openSession(base, 'u1', { expectedSize: 1 })).status, 413);
  await sendChunk(base, 'u1', stale.id, 0, Buffer.from('0123456789'));
  assert.equal(stagedFiles(stagingDir).length, 1);

  writeFileSync(path.join(stagingDir, randomUUID()), 'left behind by a crash');
  db.prepare("UPDATE _BlobUploadSession SET expiresAt = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(stale.id);
  const reaped = await app.blobs.reapExpiredUploadSessions();
  assert.deepEqual(reaped, { expired: 1, removedFiles: 1 }, 'the expiry removes the session file; the sweep removes the stray one');
  assert.deepEqual(stagedFiles(stagingDir), []);
  assert.equal(db.prepare('SELECT status FROM _BlobUploadSession WHERE id = ?').get(stale.id).status, 'expired');
  assert.equal((await openSession(base, 'u1', { expectedSize: 10 })).status, 201, 'the expired session released its bytes');
});

test('migration v14 brings a v13 database to the fresh schema and keeps its rows', async () => {
  const fresh = new DatabaseSync(':memory:');
  executeFrameworkDDL(fresh);
  runWorkbenchMigrations(fresh);

  const legacy = new DatabaseSync(':memory:');
  executeFrameworkDDL(legacy);
  runWorkbenchMigrations(legacy);
  legacy.exec('DROP INDEX IF EXISTS idx_blob_owner; DROP INDEX IF EXISTS idx_blob_scope; DROP TABLE _BlobUploadSession;');
  legacy.exec('ALTER TABLE BlobStore DROP COLUMN ownerId; ALTER TABLE BlobStore DROP COLUMN scope;');
  legacy.prepare(`DELETE FROM ${MIGRATION_LEDGER_TABLE} WHERE namespace = 'workbench' AND version = 14`).run();
  legacy.prepare("INSERT INTO BlobStore (id, status, md5, sha256, size, mime, createdAt) VALUES ('old1', 'adopted', 'm', 's', 3, NULL, '2026-01-01T00:00:00.000Z')").run();
  assert.equal(WORKBENCH_MIGRATIONS.at(-1).version, 14);

  runWorkbenchMigrations(legacy);

  const shape = (db) => ({
    blobStore: db.prepare('PRAGMA table_info(BlobStore)').all().map((c) => `${c.name}:${c.type}:${c.notnull}`),
    session: db.prepare('PRAGMA table_info(_BlobUploadSession)').all().map((c) => `${c.name}:${c.type}:${c.notnull}:${c.pk}`),
    indexes: db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('BlobStore', '_BlobUploadSession') ORDER BY name").all().map((r) => r.name),
  });
  assert.deepEqual(shape(legacy), shape(fresh));
  const kept = legacy.prepare("SELECT status, ownerId, scope FROM BlobStore WHERE id = 'old1'").get();
  assert.deepEqual({ ...kept }, { status: 'adopted', ownerId: null, scope: null }, 'legacy rows survive with no owner');
});
