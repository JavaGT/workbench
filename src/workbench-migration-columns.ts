// Shared column-upgrade helpers for package-owned workbench migrations.

import type { DbHandle } from './driver.ts';

export function tableExists(db: DbHandle, name: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM sqlite_master WHERE type = \'table\' AND name = ?').get(name));
}

export function addMissingColumns(db: DbHandle, table: string, columns: ReadonlyArray<readonly [string, string]>): void {
  const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name as string));
  for (const [name, definition] of columns) {
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}
