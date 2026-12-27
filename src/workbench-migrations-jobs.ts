// Job-queue package migrations (v8 output column, v9 requeue reason and
// durable per-kind pause, v13 attempt history and the _Job columns an imported
// job needs).

import type { Migration } from './migration-ledger.ts';
import { addMissingColumns, tableExists } from './workbench-migration-columns.ts';

export const JOB_QUEUE_MIGRATIONS: readonly Migration[] = Object.freeze([
  {
    // v8: add dedicated `output` column to `_Job` so completed job results no
    // longer overwrite the immutable input `payload` (#286). Fresh databases
    // already include `output` in CREATE TABLE IF NOT EXISTS, so v8 is an
    // idempotent no-op on fresh DBs and an additive column upgrade on legacy DBs.
    namespace: 'workbench',
    name: 'job-output-column',
    version: 8,
    up(db) {
      if (!tableExists(db, '_Job')) return;
      addMissingColumns(db, '_Job', [
        ['output', 'TEXT'],
      ]);
    },
  },
  {
    // v9: non-consuming requeue and durable per-kind pause. Adds the
    // requeueReason column to _Job and the _JobKindPause table. Fresh databases
    // already include both in the canonical DDL, so v9 is an idempotent no-op
    // there and an additive upgrade on legacy databases.
    namespace: 'workbench',
    name: 'job-requeue-and-kind-pause',
    version: 9,
    up(db) {
      if (tableExists(db, '_Job')) {
        addMissingColumns(db, '_Job', [
          ['requeueReason', 'TEXT'],
        ]);
      }
      db.exec(`CREATE TABLE IF NOT EXISTS _JobKindPause (
        kind TEXT PRIMARY KEY,
        pausedAt INTEGER NOT NULL,
        reason TEXT
      )`);
    },
  },
]);

// Kept apart from JOB_QUEUE_MIGRATIONS because the auth migrations (v10-v12) sit
// between v9 and v13. WORKBENCH_MIGRATIONS spreads this array last, so its final
// entry is always the newest version.
export const JOB_ATTEMPT_MIGRATIONS: readonly Migration[] = Object.freeze([
  {
    // v13: durable attempt history (_JobAttempt) and the nullable _Job columns
    // that hold an imported job's exact state (maxAttempts, error, completedAt,
    // updatedAt). Existing rows keep NULL there, which means "not recorded".
    // Column and table text must match the canonical DDL in framework-table-names.ts.
    namespace: 'workbench',
    name: 'job-attempt-history-and-import-columns',
    version: 13,
    up(db) {
      if (tableExists(db, '_Job')) {
        addMissingColumns(db, '_Job', [
          ['maxAttempts', 'INTEGER'],
          ['error', 'TEXT'],
          ['completedAt', 'INTEGER'],
          ['updatedAt', 'INTEGER'],
        ]);
      }
      db.exec(`CREATE TABLE IF NOT EXISTS _JobAttempt (
        id TEXT PRIMARY KEY,
        jobId TEXT NOT NULL REFERENCES _Job(id) ON DELETE CASCADE,
        attempt INTEGER NOT NULL CHECK (attempt >= 1),
        status TEXT NOT NULL CHECK (status IN ('started', 'completed', 'failed', 'cancelled')),
        workerId TEXT,
        error TEXT,
        startedAt INTEGER NOT NULL,
        finishedAt INTEGER
      )`);
      db.exec('CREATE INDEX IF NOT EXISTS idx__job_attempt_job ON _JobAttempt (jobId, attempt, startedAt)');
    },
  },
]);
