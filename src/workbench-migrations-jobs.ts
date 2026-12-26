// Job-queue package migrations (v8 output column, v9 requeue reason and
// durable per-kind pause).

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
