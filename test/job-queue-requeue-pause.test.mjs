// Issue #475: worker-fenced non-consuming requeue with delay/reason, and
// durable pause/resume by kind honoured by claim() and work().

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { executeFrameworkDDL } from '../build/ddl.mjs';
import { createJobQueue } from '../build/job-queue.mjs';
import { runWorkbenchMigrations, appliedWorkbenchVersion } from '../build/workbench-migrations.mjs';
import { machinePrincipal } from '../build/schedule.mjs';

const SECRET = 's3cret-shared-deployment-key';
const WORKER = machinePrincipal({ id: 'worker:requeue-test', operations: ['execute'] });

function freshQueue({ leaseMs = 1000, heartbeatGraceMs = 100_000, now, ...rest } = {}) {
  const db = new DatabaseSync(':memory:');
  executeFrameworkDDL(db);
  const queue = createJobQueue({ db, sharedSecret: SECRET, leaseMs, heartbeatGraceMs, now, ...rest });
  return { db, queue };
}

test('requeue: worker-fenced, leaves attempts unchanged, honours delay and records reason', () => {
  let t = 10_000;
  const { db, queue } = freshQueue({ now: () => t, backoffMs: 5000 });
  const w1 = queue.registerWorker(SECRET).workerId;
  const w2 = queue.registerWorker(SECRET).workerId;
  const job = queue.enqueue({ kind: 'transcribe', payload: { a: 1 }, scope: 'project:p1' });
  const claimed = queue.claim(w1);
  assert.equal(claimed.attempts, 0);

  assert.equal(queue.requeue(job.id, w2, { delayMs: 2000, reason: 'awaiting-transcription' }), null, 'non-owner rejected');
  const stillClaimed = db.prepare('SELECT status, workerId, attempts FROM _Job WHERE id = ?').get(job.id);
  assert.equal(stillClaimed.status, 'claimed');
  assert.equal(stillClaimed.workerId, w1);
  assert.equal(stillClaimed.attempts, 0);

  const events = [];
  queue.onEvent((event) => events.push(event));
  const requeued = queue.requeue(job.id, w1, { delayMs: 2000, reason: 'awaiting-transcription' });
  assert.ok(requeued);
  assert.equal(requeued.status, 'queued');
  assert.equal(requeued.workerId, null);
  assert.equal(requeued.claimedAt, null);
  assert.equal(requeued.leaseUntil, null);
  assert.equal(requeued.attempts, 0, 'requeue does not consume an attempt');
  assert.equal(requeued.availableAt, 12_000, 'delayed by delayMs');
  assert.equal(requeued.requeueReason, 'awaiting-transcription');

  assert.equal(queue.claim(w2), null, 'not claimable before the delay elapses');
  t = 12_000;
  const reclaimed = queue.claim(w2);
  assert.equal(reclaimed.id, job.id);
  assert.equal(reclaimed.attempts, 0, 'claim still reports zero attempts');

  const requeueEvent = events.find((event) => event.data.transition === 'requeued');
  assert.ok(requeueEvent, 'requeued event emitted');
  assert.equal(requeueEvent.type, '_Job.updated');
  assert.equal(requeueEvent.scope, 'project:p1');
  assert.equal(requeueEvent.data.reason, 'awaiting-transcription');
  assert.equal(requeueEvent.data.delayMs, 2000);
  assert.equal(requeueEvent.data.status, 'queued');
  const logRow = db.prepare("SELECT * FROM _Log WHERE scope = 'project:p1' ORDER BY seq").all()
    .find((row) => JSON.parse(row.eventData).transition === 'requeued');
  assert.ok(logRow, 'durable _Log row appended for scoped job');
  db.close();
});

test('requeue: default delay is backoffMs, running jobs are allowed, terminal/queued/non-owner rejected', () => {
  let t = 1000;
  const { db, queue } = freshQueue({ now: () => t, backoffMs: 4000 });
  const w = queue.registerWorker(SECRET).workerId;
  queue.enqueue({ kind: 'k', payload: {} });
  const job = queue.claim(w);
  assert.equal(queue.heartbeat(job.id, w), true, 'flip to running');
  const requeued = queue.requeue(job.id, w);
  assert.equal(requeued.status, 'queued');
  assert.equal(requeued.availableAt, 1000 + 4000, 'default delay uses the queue backoff');
  assert.equal(requeued.requeueReason, null);
  assert.equal(queue.requeue(job.id, w), null, 'queued job is not worker-fenced');

  t = 5000;
  const claimed = queue.claim(w);
  assert.ok(queue.submitResult(claimed.id, w, { status: 'completed', output: { ok: true } }).accepted);
  assert.equal(queue.requeue(claimed.id, w), null, 'terminal job cannot be requeued');
  assert.equal(queue.requeue('missing-id', w), null);
  db.close();
});

test('requeue: invalid delay or reason throws; unscoped requeue emits no _Log event', () => {
  const { db, queue } = freshQueue({ now: () => 1000 });
  const w = queue.registerWorker(SECRET).workerId;
  queue.enqueue({ kind: 'k', payload: {} });
  const job = queue.claim(w);
  assert.throws(() => queue.requeue(job.id, w, { delayMs: -1 }), /delayMs/);
  assert.throws(() => queue.requeue(job.id, w, { delayMs: 1.5 }), /delayMs/);
  assert.throws(() => queue.requeue(job.id, w, { delayMs: Number.NaN }), /delayMs/);
  assert.throws(() => queue.requeue(job.id, w, { reason: '' }), /reason/);
  assert.throws(() => queue.requeue(job.id, w, { reason: 42 }), /reason/);

  const requeued = queue.requeue(job.id, w, { delayMs: 0, reason: 'deployment-abort' });
  assert.ok(requeued);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM _Log').get().c, 0, 'unscoped job writes no _Log');
  db.close();
});

test('pauseKind/resumeKind: durable across handles, blocks only that kind, idempotent', () => {
  const { db, queue } = freshQueue({ now: () => 1000 });
  const other = createJobQueue({ db, sharedSecret: SECRET, now: () => 1000 });
  queue.enqueue({ kind: 'a', payload: {} });
  queue.enqueue({ kind: 'b', payload: {} });
  queue.enqueue({ kind: 'a', payload: {} });

  const paused = queue.pauseKind('a', { reason: 'maintenance' });
  assert.deepEqual(paused, { kind: 'a', pausedAt: 1000, reason: 'maintenance' });
  assert.equal(queue.isKindPaused('a'), true);
  assert.equal(other.isKindPaused('a'), true, 'pause is durable in the database');
  assert.equal(queue.isKindPaused('b'), false);
  assert.equal(queue.claim('w', { kind: 'a' }), null, 'paused kind is not claimable');
  const b = other.claim('w', { kind: 'b' });
  assert.equal(b.kind, 'b', 'other kinds keep claiming');
  assert.equal(other.claim('w'), null, 'no unpaused work left');

  // Idempotent re-pause updates pausedAt/reason without duplicating.
  const again = queue.pauseKind('a', { reason: 'still down' });
  assert.equal(again.reason, 'still down');
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM _JobKindPause WHERE kind = 'a'").get().c, 1);

  assert.equal(other.resumeKind('a'), true);
  assert.equal(queue.isKindPaused('a'), false);
  assert.equal(queue.resumeKind('a'), false, 'second resume reports no row removed');
  const a = queue.claim('w', { kind: 'a' });
  assert.equal(a.kind, 'a', 'resumed kind is claimable again');
  assert.throws(() => queue.pauseKind(''), /kind/);
  assert.throws(() => queue.resumeKind(''), /kind/);
  db.close();
});

test('work() honours pauseKind: once() claims nothing while paused, runs after resume', async () => {
  let t = 1000;
  const { db, queue } = freshQueue({ now: () => t });
  queue.enqueue({ kind: 'presence-sweep', payload: {} });
  queue.pauseKind('presence-sweep');
  const ran = [];
  const worker = queue.work('presence-sweep', async (job) => {
    ran.push(job.id);
    return { ok: true };
  }, { principal: WORKER, operations: ['execute'], pollIntervalMs: Infinity });
  try {
    assert.equal(await worker.once(), null, 'paused kind is not claimed by work()');
    assert.deepEqual(ran, []);
    assert.equal(db.prepare('SELECT status FROM _Job WHERE kind = ?').get('presence-sweep').status, 'queued');

    assert.equal(queue.resumeKind('presence-sweep'), true);
    t = 2000;
    const result = await worker.once();
    assert.ok(result, 'job runs once resumed');
    assert.equal(result.result.accepted, true);
    assert.equal(ran.length, 1);
    assert.equal(db.prepare('SELECT status FROM _Job WHERE kind = ?').get('presence-sweep').status, 'completed');
  } finally {
    worker.stop();
    db.close();
  }
});

test('v9 migration adds _Job.requeueReason and _JobKindPause to a legacy database', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE _Job (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      payload TEXT,
      status TEXT NOT NULL DEFAULT 'queued',
      enqueuedAt INTEGER NOT NULL,
      workerId TEXT,
      claimedAt INTEGER,
      leaseUntil INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0,
      availableAt INTEGER,
      progress INTEGER NOT NULL DEFAULT 0,
      stage TEXT,
      scope TEXT,
      principalKey TEXT,
      operations TEXT
    )`);
    db.prepare("INSERT INTO _Job (id, kind, status, enqueuedAt, attempts) VALUES ('legacy-1', 'k', 'queued', 1000, 2)").run();
    runWorkbenchMigrations(db);
    assert.equal(appliedWorkbenchVersion(db), 12);
    const cols = new Set(db.prepare('PRAGMA table_info(_Job)').all().map((c) => c.name));
    assert.equal(cols.has('requeueReason'), true, 'v9 added requeueReason');
    const pauseCols = new Set(db.prepare('PRAGMA table_info(_JobKindPause)').all().map((c) => c.name));
    assert.deepEqual([...pauseCols].sort(), ['kind', 'pausedAt', 'reason']);
    const row = db.prepare("SELECT attempts, requeueReason FROM _Job WHERE id = 'legacy-1'").get();
    assert.equal(row.attempts, 2, 'legacy attempts preserved');
    assert.equal(row.requeueReason, null);

    runWorkbenchMigrations(db);
    assert.equal(appliedWorkbenchVersion(db), 12, 're-run is idempotent');
  } finally {
    db.close();
  }
});
