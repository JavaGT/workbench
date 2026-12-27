// Auth coat package migrations (v10 session expiry column).

import type { Migration } from './migration-ledger.ts';
import type { DbHandle } from './driver.ts';
import { config } from './config.ts';
import { addMissingColumns, tableExists } from './workbench-migration-columns.ts';

export const AUTH_MIGRATIONS: readonly Migration[] = Object.freeze([
  {
    // v10: Session.expiresAt. Each row carries its own expiry (epoch ms) and the
    // reaper schedules on it. Legacy rows took their expiry from createdAt plus
    // the framework default, so the backfill keeps that deadline. A createdAt that
    // does not read as a number backfills to epoch 0, which is already expired
    // (fail closed). Fresh databases already include the column in CREATE TABLE.
    namespace: 'workbench',
    name: 'auth-session-expiry',
    version: 10,
    up(db: DbHandle) {
      if (!tableExists(db, 'Session')) return;
      addMissingColumns(db, 'Session', [['expiresAt', 'INTEGER']]);
      db.prepare('UPDATE Session SET expiresAt = CAST(createdAt AS INTEGER) + ? WHERE expiresAt IS NULL')
        .run(config.sessionDurationMs);
    },
  },
]);
