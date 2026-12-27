// Auth coat package migrations (v10 session expiry, v11 invitation code digests, v12 user profile).

import { createHash } from 'node:crypto';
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
  {
    // v11: Invitation codes are stored as SHA-256 digests in `tokenHash`. Legacy
    // rows kept the plain code in `token`. Each pending code is digested (the same
    // hash the app uses for lookups), then the plain column is cleared, so the
    // invitation still redeems and no code stays readable at rest. `email` is the
    // optional binding: NULL means no binding. Fresh databases have no `token`.
    namespace: 'workbench',
    name: 'auth-invitation-token-hash',
    version: 11,
    up(db: DbHandle) {
      if (!tableExists(db, 'Invitation')) return;
      addMissingColumns(db, 'Invitation', [['tokenHash', 'TEXT'], ['email', 'TEXT']]);
      const columns = db.prepare('PRAGMA table_info(Invitation)').all() as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'token')) return;
      const legacy = db
        .prepare('SELECT id, token FROM Invitation WHERE token IS NOT NULL AND tokenHash IS NULL')
        .all() as Array<{ id: string; token: string }>;
      const digest = db.prepare('UPDATE Invitation SET tokenHash = :tokenHash, token = NULL WHERE id = :id');
      for (const row of legacy) {
        digest.run({ tokenHash: createHash('sha256').update(row.token).digest('hex'), id: row.id });
      }
    },
  },
  {
    // v12: User.profile holds app metadata as JSON text (avatar, colour, blocks,
    // locale). NULL means the account has none. Fresh databases already have it.
    namespace: 'workbench',
    name: 'auth-user-profile',
    version: 12,
    up(db: DbHandle) {
      if (!tableExists(db, 'User')) return;
      addMissingColumns(db, 'User', [['profile', 'TEXT']]);
    },
  },
]);
