// Authored public SQLite schema declaration vocabulary.

import type { WorkbenchDatabase } from './core-contracts.ts';

export interface Migration {
  /** Per-namespace migration ledger identity (S2/A4 namespaced ledger, #90). */
  namespace: string;
  /** Human-readable migration name, unique per namespace. */
  name: string;
  /** Positive version; identity is the (namespace, version) pair. */
  version: number;
  /** Cross-namespace dependencies, e.g. `"workbench@5"`. */
  dependencies?: readonly string[];
  /** Pinned immutable fingerprint; when absent the runner derives one from `up`. */
  checksum?: string;
  /** The package/app version that supplied this migration. */
  suppliedBy?: string;
  up(db: WorkbenchDatabase): void;
}

// ---------------------------------------------------------------------------
// Blob store
// ---------------------------------------------------------------------------

export interface ColumnDeclaration {
  name: string;
  type: 'text' | 'integer' | 'real' | 'blob';
  primaryKey?: boolean;
  notNull?: boolean;
  default?: string | number;
  defaultExpression?: 'CURRENT_DATE' | 'CURRENT_TIME' | 'CURRENT_TIMESTAMP' | "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
  /** Column collation (e.g. `NOCASE`). */
  collation?: string;
  /** Raw CHECK expression for the column. */
  check?: string;
}

export interface ForeignKeyDeclaration {
  columns: readonly string[];
  references: { table: string; columns: readonly string[] };
  onDelete?: 'cascade' | 'set null' | 'set default' | 'restrict' | 'no action';
  onUpdate?: 'cascade' | 'set null' | 'set default' | 'restrict' | 'no action';
}

export interface UniqueConstraintDeclaration {
  /** Optional name; named unique constraints occupy SQLite's index namespace. */
  name?: string;
  columns: readonly string[];
}

export interface CheckConstraintDeclaration {
  name?: string;
  /** Raw CHECK expression. */
  expression: string;
}

export interface IndexDeclaration {
  name: string;
  /** Column terms. Optional when `expression` terms are declared instead. */
  columns?: readonly string[];
  /** Raw expression terms (e.g. `lower("title")`), emitted after column terms. */
  expression?: readonly string[];
  unique?: boolean;
  /** Partial-index predicate (raw boolean expression). */
  where?: string;
}

export interface TriggerDeclaration {
  name: string;
  timing: 'before' | 'after' | 'instead of';
  event: 'insert' | 'update' | 'delete';
  /** `UPDATE OF` column list — only valid for `event: 'update'`. */
  columnNames?: readonly string[];
  /** Raw WHEN predicate; `NEW.`/`OLD.` references must resolve to declared columns. */
  when?: string;
  /** Raw semicolon-terminated statements inside `BEGIN … END`. */
  body: string;
}

export interface VirtualTableDeclaration {
  name: string;
  /** Only `fts5` is available in this cut; other modules are rejected. */
  module: 'fts5';
  /** Raw module arguments, e.g. `title`, `content='articles'`, `tokenize='porter'`. */
  options: readonly string[];
  ownerPluginId: string;
  /** Shadow tables (e.g. FTS `_data`/`_idx`) this plugin owns — attributed in the census. */
  shadowTables: readonly string[];
}

export interface TableDeclaration {
  name: string;
  columns: readonly ColumnDeclaration[];
  foreignKeys?: readonly ForeignKeyDeclaration[];
  indexes?: readonly IndexDeclaration[];
  primaryKey?: readonly string[];
  /** Table-level UNIQUE constraints. */
  unique?: readonly UniqueConstraintDeclaration[];
  /** Table-level CHECK constraints. */
  check?: readonly CheckConstraintDeclaration[];
  /** Emit the STRICT table policy. */
  strict?: boolean;
  /** Emit WITHOUT ROWID; requires a declared primary key. */
  withoutRowid?: boolean;
  /** Declared triggers — compiled to DDL but never created at prepare time. */
  triggers?: readonly TriggerDeclaration[];
}

export interface NamespacedMigration extends Migration {}
