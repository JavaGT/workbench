// Blob upload migration (v14): upload sessions and the owner and scope columns
// that quota accounting reads from BlobStore. A fresh database already has the
// columns and the session table from the canonical DDL in framework-table-names.ts.
// This migration brings a legacy database to the same shape.

import type { Migration } from './migration-ledger.ts';
import { addMissingColumns, tableExists } from './workbench-migration-columns.ts';
import { BLOB_UPLOAD_SESSION_DDL } from './framework-table-names.ts';

export const BLOB_UPLOAD_MIGRATIONS: readonly Migration[] = Object.freeze([
  {
    namespace: 'workbench',
    name: 'blob-upload-sessions-and-owner-scope',
    version: 14,
    up(db) {
      if (tableExists(db, 'BlobStore')) {
        addMissingColumns(db, 'BlobStore', [
          ['ownerId', 'TEXT'],
          ['scope', 'TEXT'],
        ]);
        db.exec('CREATE INDEX IF NOT EXISTS idx_blob_owner ON BlobStore(ownerId)');
        db.exec('CREATE INDEX IF NOT EXISTS idx_blob_scope ON BlobStore(scope)');
      }
      for (const statement of BLOB_UPLOAD_SESSION_DDL) db.exec(statement);
    },
  },
]);
