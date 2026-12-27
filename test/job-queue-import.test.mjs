// job-queue-import.test.mjs — durable attempt history (_JobAttempt) and the atomic,
// idempotent importJobs({ jobs, attempts }) boundary. Runs under Node and Bun.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { openSqliteDatabase } from '../build/sqlite-driver.mjs';
import { executeFrameworkDDL } from '../build/ddl.mjs';
import { createJobQueue } from '../build/job-queue.mjs';
import { runWorkbenchMigrations, appliedWorkbenchVersion } from '../build/workbench-migrations.mjs';
import { LEASE_EXPIRED_ERROR, RECLAIMED_ATTEMPT_ERROR } from '../build/job-queue-attempts.mjs';

const SECRET = 's3cret-job-import-test';

function freshQueue(options = {}) {
  const db = openSqliteDatabase(':memory:');
  executeFrameworkDDL(db);
  const clock = { t: 10_000 };
  const queue = createJobQueue({
    db,
    sharedSecret: SECRET,
    leaseMs: 1_000,
    heartbeatGraceMs: 1_000_000,
    now: () => clock.t,
    ...options,
  });
  return { db, queue, clock };
}

// Every field a Scope job row needs, in the shape the import takes.
function fixtureJobs() {
  return [
    { id: 'job-queued', kind: 'transcribe', scope: 'project:p1', status: 'queued', payload: { file: 'a.wav', lang: 'en' }, enqueuedAt: 1_000, updatedAt: 1_000 },
    { id: 'job-claimed', kind: 'transcribe', scope: 'project:p1', status: 'claimed', payload: { file: 'b.wav' }, enqueuedAt: 1_100, workerId: 'worker-a', claimedAt: 2_000, leaseUntil: 3_000, updatedAt: 2_000 },
    { id: 'job-running', kind: 'prepare_media', scope: 'project:p1', status: 'running', payload: { n: 3 }, enqueuedAt: 1_200, attempts: 1, maxAttempts: 4, workerId: 'worker-b', claimedAt: 2_100, leaseUntil: 3_100, progress: 42, stage: 'encoding', error: 'first try failed', updatedAt: 2_500 },
    { id: 'job-completed', kind: 'transcribe', scope: 'project:p2', status: 'completed', payload: { x: 1 }, output: { text: 'hello', words: 2 }, enqueuedAt: 900, workerId: 'worker-c', claimedAt: 950, completedAt: 990, updatedAt: 990 },
    { id: 'job-failed', kind: 'transcribe', scope: null, status: 'failed', output: { error: 'boom' }, error: 'boom', enqueuedAt: 800, attempts: 5, maxAttempts: 5, workerId: 'worker-d', claimedAt: 850, completedAt: 900, updatedAt: 900, principalKey: 'machine:worker-x', operations: ['transcribe'] },
    { id: 'job-cancelled', kind: 'index_multimodal', scope: 'project:p2', status: 'cancelled', payload: { y: [1, 2] }, enqueuedAt: 700, completedAt: 750, updatedAt: 750, requeueReason: 'paused upstream' },
  ];
}

function fixtureAttempts() {
  return [
    { id: 'att-1', jobId: 'job-running', attempt: 1, status: 'failed', workerId: 'worker-a', error: 'first try failed', startedAt: 1_500, finishedAt: 1_600 },
    { id: 'att-2', jobId: 'job-running', attempt: 2, status: 'started', workerId: 'worker-b', startedAt: 2_100 },
    { id: 'att-3', jobId: 'job-completed', attempt: 1, status: 'completed', workerId: 'worker-c', startedAt: 950, finishedAt: 990 },
    { id: 'att-4', jobId: 'job-failed', attempt: 5, status: 'failed', workerId: 'worker-d', error: 'boom', startedAt: 850, finishedAt: 900 },
    { id: 'att-5', jobId: 'job-failed', attempt: 1, status: 'cancelled', startedAt: 800, finishedAt: 810 },
    { id: 'att-6', jobId: 'job-claimed', attempt: 1, status: 'started', workerId: 'worker-a', startedAt: 2_000 },
  ];
}

// The stored value of every job field, with the import defaults filled in.
function expectedJob(record) {
  const field = (name, fallback = null) => (record[name] === undefined ? fallback : record[name]);
  return {
    id: record.id,
    kind: record.kind,
    scope: field('scope'),
    status: record.status,
    payload: field('payload'),
    output: field('output'),
    error: field('error'),
    progress: field('progress', 0),
    stage: field('stage'),
    attempts: field('attempts', 0),
    maxAttempts: field('maxAttempts'),
    workerId: field('workerId'),
    leaseUntil: field('leaseUntil'),
    enqueuedAt: record.enqueuedAt,
    claimedAt: field('claimedAt'),
    completedAt: field('completedAt'),
    updatedAt: field('updatedAt'),
    availableAt: field('availableAt'),
    requeueReason: field('requeueReason'),
    principalKey: field('principalKey'),
    operations: field('operations'),
  };
}

function expectedAttempt(record) {
  return {
    id: record.id,
    jobId: record.jobId,
    attempt: record.attempt,
    status: record.status,
    workerId: record.workerId ?? null,
    error: record.error ?? null,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt ?? null,
  };
}

function pick(object, keys) {
  return Object.fromEntries(keys.map((key) => [key, object[key]]));
}

function jobById(queue, id) {
  return queue.list({ limit: 1000 }).find((job) => job.id === id);
}

function countRows(db, table) {
  return db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c;
}

// Captures every write-visible row so a test can prove nothing changed.
function snapshot(db) {
  return {
    jobs: db.prepare('SELECT * FROM _Job ORDER BY id').all(),
    attempts: db.prepare('SELECT * FROM _JobAttempt ORDER BY id').all(),
    logs: countRows(db, '_Log'),
  };
}

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail('expected the import to be rejected');
}

test('import writes every status with its exact fields and attempt history', () => {
  const { db, queue } = freshQueue();
  const result = queue.importJobs({ jobs: fixtureJobs(), attempts: fixtureAttempts() });
  assert.deepEqual(result, { added: { jobs: 6, attempts: 6 }, unchanged: 0 });

  for (const record of fixtureJobs()) {
    const stored = jobById(queue, record.id);
    assert.ok(stored, `job ${record.id} imported`);
    assert.deepEqual(pick(stored, Object.keys(expectedJob(record))), expectedJob(record), `job ${record.id} matches`);
  }
  assert.deepEqual(jobById(queue, 'job-running').payload, { n: 3 });
  assert.deepEqual(jobById(queue, 'job-failed').operations, ['transcribe']);

  assert.deepEqual(queue.listAttempts('job-running'), [
    expectedAttempt(fixtureAttempts()[0]),
    expectedAttempt(fixtureAttempts()[1]),
  ]);
  assert.equal(queue.latestAttempt('job-running').id, 'att-2');
  assert.deepEqual(
    queue.listAttempts('job-failed').map((attempt) => attempt.id),
    ['att-5', 'att-4'],
    'ordered by attempt number',
  );
  assert.equal(queue.latestAttempt('job-queued'), null, 'a job with no attempts has no latest attempt');
  assert.equal(countRows(db, '_JobAttempt'), 6);
});

test('rerunning an identical import is a no-op counted as unchanged', () => {
  const { db, queue } = freshQueue();
  queue.importJobs({ jobs: fixtureJobs(), attempts: fixtureAttempts() });
  const before = snapshot(db);

  // Same payload with its keys in the opposite order: still identical.
  const reordered = fixtureJobs().map((job) => (job.id === 'job-queued' ? { ...job, payload: { lang: 'en', file: 'a.wav' } } : job));
  const again = queue.importJobs({ jobs: reordered, attempts: fixtureAttempts() });
  assert.deepEqual(again, { added: { jobs: 0, attempts: 0 }, unchanged: 12 });
  assert.deepEqual(snapshot(db), before);
});

test('a conflicting record rejects the whole import with 409 and writes nothing', async () => {
  const { db, queue } = freshQueue();
  queue.importJobs({ jobs: fixtureJobs(), attempts: fixtureAttempts() });
  const before = snapshot(db);

  const changedOutput = fixtureJobs().map((job) => (job.id === 'job-completed' ? { ...job, output: { text: 'changed' } } : job));
  const changedAttempt = fixtureAttempts().map((attempt) => (attempt.id === 'att-3' ? { ...attempt, finishedAt: 999 } : attempt));
  const newJob = { id: 'job-new', kind: 'transcribe', status: 'queued', enqueuedAt: 5_000 };

  const error = await rejection(Promise.resolve().then(() => queue.importJobs({
    jobs: [newJob, ...changedOutput],
    attempts: changedAttempt,
  })));
  assert.equal(error.status, 409);
  assert.equal(error.conflicts.length, 2);
  assert.match(error.conflicts[0], /job job-completed already exists with different data/);
  assert.match(error.conflicts[1], /attempt att-3 already exists with different data/);
  assert.deepEqual(snapshot(db), before, 'nothing written, including the valid new job');
  assert.equal(jobById(queue, 'job-new'), undefined);
});

const BAD_IMPORTS = [
  ['unknown status', { jobs: [{ id: 'bad', kind: 'k', status: 'stale', enqueuedAt: 1 }] }, /unknown status 'stale'/],
  ['renamed field result', { jobs: [{ id: 'bad', kind: 'k', status: 'completed', result: 1, enqueuedAt: 1 }] }, /unknown field 'result' \(use 'output'\)/],
  ['unknown import key', { jobz: [] }, /unknown field 'jobz'/],
  ['duplicate job id', { jobs: [{ id: 'bad', kind: 'k', status: 'queued', enqueuedAt: 1 }, { id: 'bad', kind: 'k', status: 'queued', enqueuedAt: 2 }] }, /'bad' appears more than once/],
  ['progress above 100', { jobs: [{ id: 'bad', kind: 'k', status: 'queued', progress: 101, enqueuedAt: 1 }] }, /progress must be an integer from 0 to 100/],
  ['claimed without a lease', { jobs: [{ id: 'bad', kind: 'k', status: 'claimed', workerId: 'w', enqueuedAt: 1 }] }, /claimed but has no workerId and leaseUntil/],
  ['zero maxAttempts', { jobs: [{ id: 'bad', kind: 'k', status: 'queued', maxAttempts: 0, enqueuedAt: 1 }] }, /maxAttempts must be an integer/],
  ['operations without principal', { jobs: [{ id: 'bad', kind: 'k', status: 'queued', operations: ['x'], enqueuedAt: 1 }] }, /operations without a principalKey/],
  ['principal without operations', { jobs: [{ id: 'bad', kind: 'k', status: 'queued', principalKey: 'machine:x', enqueuedAt: 1 }] }, /principalKey but operations is not a non-empty list/],
  ['payload that is not JSON', { jobs: [{ id: 'bad', kind: 'k', status: 'queued', payload: 10n, enqueuedAt: 1 }] }, /payload must be JSON-serializable/],
  ['negative timestamp', { jobs: [{ id: 'bad', kind: 'k', status: 'queued', enqueuedAt: -1 }] }, /enqueuedAt must be an integer/],
  ['attempt for an unknown job', { attempts: [{ id: 'bad', jobId: 'nope', attempt: 1, status: 'started', startedAt: 1 }] }, /refers to unknown job 'nope'/],
  ['attempt number below 1', { attempts: [{ id: 'bad', jobId: 'job-valid', attempt: 0, status: 'started', startedAt: 1 }] }, /attempt bad attempt must be an integer/],
  ['started attempt with finishedAt', { attempts: [{ id: 'bad', jobId: 'job-valid', attempt: 1, status: 'started', startedAt: 1, finishedAt: 2 }] }, /is started but has finishedAt/],
  ['finished attempt without finishedAt', { attempts: [{ id: 'bad', jobId: 'job-valid', attempt: 1, status: 'failed', startedAt: 1 }] }, /is failed but has no finishedAt/],
  ['attempt finishing before it starts', { attempts: [{ id: 'bad', jobId: 'job-valid', attempt: 1, status: 'failed', startedAt: 5, finishedAt: 4 }] }, /finishes before it starts/],
  ['duplicate attempt id', { attempts: [{ id: 'bad', jobId: 'job-valid', attempt: 1, status: 'started', startedAt: 1 }, { id: 'bad', jobId: 'job-valid', attempt: 2, status: 'started', startedAt: 2 }] }, /attempt id 'bad' appears more than once/],
];

for (const [label, bad, message] of BAD_IMPORTS) {
  test(`a malformed record (${label}) rejects with 400 and writes nothing`, async () => {
    const { db, queue } = freshQueue();
    const valid = { id: 'job-valid', kind: 'k', status: 'queued', enqueuedAt: 1 };
    const data = { ...bad };
    if (data.jobs) data.jobs = [valid, ...data.jobs];
    if (data.attempts) data.jobs = [valid, ...(data.jobs ?? [])];
    const before = snapshot(db);
    const error = await rejection((async () => queue.importJobs(data))());
    assert.equal(error.status, 400);
    assert.match(error.message, message);
    assert.deepEqual(snapshot(db), before, 'nothing written, not even the valid job');
  });
}

test('importing writes no _Log rows and emits no listener events', () => {
  const { db, queue } = freshQueue();
  const events = [];
  queue.onEvent((event) => events.push(event));
  const logsBefore = countRows(db, '_Log');

  queue.importJobs({ jobs: fixtureJobs(), attempts: fixtureAttempts() });

  assert.equal(events.length, 0, 'no live events for imported rows');
  assert.equal(countRows(db, '_Log'), logsBefore, 'no _Log rows written by the import');
});

test('imported terminal jobs are never claimed; imported queued jobs are', () => {
  const { queue } = freshQueue();
  queue.importJobs({ jobs: fixtureJobs(), attempts: fixtureAttempts() });

  const claimed = [];
  for (let next = queue.claim('worker-z'); next; next = queue.claim('worker-z')) claimed.push(next.id);
  assert.deepEqual(claimed, ['job-queued'], 'only the imported queued job is claimable');
  assert.equal(queue.claim('worker-z'), null);
});

test('imported leased jobs with expired leases are reclaimable after reap', () => {
  const { db, queue, clock } = freshQueue();
  queue.importJobs({ jobs: fixtureJobs(), attempts: fixtureAttempts() });
  clock.t = 10_000;

  const reaped = queue.reap();
  assert.deepEqual(reaped, { reassigned: 2, deadLettered: 0, revoked: 0 });
  assert.equal(jobById(queue, 'job-claimed').status, 'queued');
  assert.equal(jobById(queue, 'job-running').attempts, 2);

  // job-queued was imported as queued and is earliest, so it is claimed first.
  assert.equal(queue.claim('worker-z').id, 'job-queued');
  // reap() re-queues an expired lease with the retry backoff (5000 ms), so the job waits for it.
  assert.equal(queue.claim('worker-z'), null, 'reaped job waits for its backoff');
  clock.t = 15_000;
  assert.equal(queue.claim('worker-z').id, 'job-claimed', 'expired lease reclaimed after the backoff');
  const history = queue.listAttempts('job-claimed');
  assert.deepEqual(
    history.map((attempt) => [attempt.attempt, attempt.status, attempt.error]),
    [[1, 'failed', LEASE_EXPIRED_ERROR], [2, 'started', null]],
  );
  assert.equal(countRows(db, '_JobAttempt'), 8, 'six imported rows plus the attempts opened by the two claims');
});

test('imported attempt history is untouched by terminal rows', () => {
  const { queue } = freshQueue();
  queue.importJobs({ jobs: fixtureJobs(), attempts: fixtureAttempts() });
  assert.deepEqual(queue.listAttempts('job-completed'), [expectedAttempt(fixtureAttempts()[2])]);
  assert.equal(jobById(queue, 'job-completed').status, 'completed');
});

test('a row maxAttempts caps retries; rows without it use the queue maxAttempts', () => {
  const { queue } = freshQueue({ maxAttempts: 3 });
  queue.importJobs({
    jobs: [
      { id: 'capped', kind: 'k', status: 'claimed', workerId: 'w1', leaseUntil: 50_000, enqueuedAt: 1, maxAttempts: 1, claimedAt: 1 },
      { id: 'queue-cap', kind: 'k', status: 'claimed', workerId: 'w1', leaseUntil: 50_000, enqueuedAt: 2, claimedAt: 1 },
    ],
  });

  const capped = queue.submitResult('capped', 'w1', { status: 'failed', output: { error: 'once' } });
  assert.deepEqual(capped, { accepted: true, deadLettered: true, attempts: 1 });
  assert.equal(jobById(queue, 'capped').status, 'failed');

  const retried = queue.submitResult('queue-cap', 'w1', { status: 'failed', output: { error: 'again' } });
  assert.deepEqual(retried, { accepted: true, retried: true, attempts: 1 });
  assert.equal(jobById(queue, 'queue-cap').availableAt, 15_000, 'retry waits the backoff');
});

test('claiming a job whose previous attempt is still open closes that attempt', () => {
  const { queue } = freshQueue();
  queue.importJobs({
    jobs: [{ id: 'stale', kind: 'k', status: 'queued', enqueuedAt: 1 }],
    attempts: [{ id: 'old', jobId: 'stale', attempt: 1, status: 'started', workerId: 'gone', startedAt: 500 }],
  });

  const claimed = queue.claim('w2');
  assert.equal(claimed.id, 'stale');
  const history = queue.listAttempts('stale');
  assert.equal(history[0].status, 'failed');
  assert.equal(history[0].error, RECLAIMED_ATTEMPT_ERROR);
  assert.equal(history[0].finishedAt, 10_000);
  assert.deepEqual([history[1].attempt, history[1].status, history[1].workerId], [1, 'started', 'w2']);
});

test('normal lifecycle records each claim, failure, requeue and completion', () => {
  const { queue, clock } = freshQueue();
  queue.enqueue({ id: 'life', kind: 'k', scope: 'project:p9', payload: { a: 1 } });
  assert.equal(jobById(queue, 'life').updatedAt, 10_000);

  queue.claim('w1');
  assert.equal(queue.latestAttempt('life').status, 'started');
  assert.equal(queue.latestAttempt('life').attempt, 1);

  clock.t = 10_200;
  assert.deepEqual(queue.submitResult('life', 'w1', { status: 'failed', output: { error: 'boom' } }), { accepted: true, retried: true, attempts: 1 });
  let attempt = queue.listAttempts('life')[0];
  assert.deepEqual([attempt.status, attempt.error, attempt.finishedAt], ['failed', 'boom', 10_200]);
  assert.equal(jobById(queue, 'life').error, 'boom');

  clock.t = 15_200;
  queue.claim('w1');
  assert.equal(queue.latestAttempt('life').attempt, 2);
  const requeued = queue.requeue('life', 'w1', { reason: 'wait for media' });
  assert.equal(requeued.attempts, 1, 'a requeue does not consume an attempt');
  assert.equal(queue.latestAttempt('life').status, 'cancelled');
  assert.equal(queue.latestAttempt('life').finishedAt, 15_200);

  clock.t = 20_200;
  queue.claim('w1');
  clock.t = 20_500;
  const done = queue.submitResult('life', 'w1', { status: 'completed', output: { ok: true } });
  assert.deepEqual(done, { accepted: true, noop: false });
  const completed = jobById(queue, 'life');
  assert.equal(completed.completedAt, 20_500);
  assert.equal(completed.updatedAt, 20_500);
  assert.equal(completed.error, 'boom', 'the last failure reason is kept after success');
  assert.deepEqual(
    queue.listAttempts('life').map((row) => [row.attempt, row.status]),
    [[1, 'failed'], [2, 'cancelled'], [2, 'completed']],
  );
});

test('cancelJob and a lease-expiry reap close the open attempt', () => {
  const { queue, clock } = freshQueue();
  queue.enqueue({ id: 'cancelled-job', kind: 'k' });
  queue.claim('w1');
  queue.cancelJob({ jobId: 'cancelled-job', workerId: 'w1' });
  assert.equal(queue.latestAttempt('cancelled-job').status, 'cancelled');
  assert.equal(jobById(queue, 'cancelled-job').completedAt, 10_000);

  queue.enqueue({ id: 'expiring', kind: 'k' });
  queue.claim('w1');
  clock.t = 12_000;
  queue.reap();
  const expired = queue.latestAttempt('expiring');
  assert.deepEqual([expired.status, expired.error, expired.finishedAt], ['failed', LEASE_EXPIRED_ERROR, 12_000]);
});

test('a lease that expires at the attempt cap dead-letters the job and ends its attempt', () => {
  const { queue, clock } = freshQueue({ maxAttempts: 1 });
  queue.enqueue({ id: 'doomed', kind: 'k' });
  queue.claim('w1');
  clock.t = 12_000;
  assert.deepEqual(queue.reap(), { reassigned: 0, deadLettered: 1, revoked: 0 });
  const job = jobById(queue, 'doomed');
  assert.deepEqual([job.status, job.error, job.completedAt], ['failed', LEASE_EXPIRED_ERROR, 12_000]);
  assert.equal(queue.latestAttempt('doomed').status, 'failed');
});

test('the v13 migration adds the new _Job columns and _JobAttempt to a legacy database', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE _Job (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT, status TEXT NOT NULL DEFAULT 'queued',
      enqueuedAt INTEGER NOT NULL, workerId TEXT, claimedAt INTEGER, leaseUntil INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0, availableAt INTEGER, progress INTEGER NOT NULL DEFAULT 0,
      stage TEXT, scope TEXT, principalKey TEXT, operations TEXT, output TEXT, requeueReason TEXT
    )`);
    db.prepare("INSERT INTO _Job (id, kind, payload, status, enqueuedAt, attempts) VALUES ('legacy-1', 'k', '{\"a\":1}', 'claimed', 1000, 2)").run();

    runWorkbenchMigrations(db);
    assert.equal(appliedWorkbenchVersion(db), 13);
    const columns = db.prepare('PRAGMA table_info(_Job)').all().map((column) => column.name);
    for (const name of ['maxAttempts', 'error', 'completedAt', 'updatedAt']) {
      assert.ok(columns.includes(name), `${name} added`);
    }
    const legacy = db.prepare("SELECT attempts, maxAttempts, error, updatedAt FROM _Job WHERE id = 'legacy-1'").get();
    assert.deepEqual({ ...legacy }, { attempts: 2, maxAttempts: null, error: null, updatedAt: null });
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table' AND name = '_JobAttempt'").get().c, 1);

    runWorkbenchMigrations(db);
    assert.equal(appliedWorkbenchVersion(db), 13, 're-run is idempotent');
  } finally {
    db.close();
  }
});

test('the v13 migration creates _JobAttempt with the same columns as the fresh schema', () => {
  const fresh = openSqliteDatabase(':memory:');
  executeFrameworkDDL(fresh);
  const freshColumns = fresh.prepare('PRAGMA table_info(_JobAttempt)').all().map((column) => `${column.name}:${column.type}`);
  const migrated = new DatabaseSync(':memory:');
  try {
    runWorkbenchMigrations(migrated);
    const migratedColumns = migrated.prepare('PRAGMA table_info(_JobAttempt)').all().map((column) => `${column.name}:${column.type}`);
    assert.deepEqual(migratedColumns, freshColumns);
  } finally {
    migrated.close();
    fresh.close();
  }
});
