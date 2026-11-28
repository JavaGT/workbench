// Authored public SQLite schema declaration vocabulary.
//
// `SqliteSchemaResult` is the value `defineSqliteSchema(...)` returns and the
// shape accepted by `workbench({ schema })`. It lived in `src/server.d.ts` with
// no authored source; this module restates it as authored TypeScript so the
// option contract can be generated without importing a hand-written `.d.ts`.
// A later B1 slice replaces this restatement with the implementation type.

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

export interface SqliteSchemaResult {
  readonly name: string;
  readonly tableNames: readonly string[];
  /** Immutable declarations used to verify schema-owned entity tables at startup. */
  readonly tables: readonly Readonly<TableDeclaration>[];
  /** Tables supplied outside this schema's lifecycle, used for startup census validation. */
  readonly externalTables: readonly { readonly name: string; readonly columns: readonly string[] }[];
  /** Triggers supplied outside this schema's lifecycle, used for startup census validation. */
  readonly externalTriggers: readonly { readonly name: string }[];
  /** Indexes supplied outside this schema's lifecycle, used for startup census validation. */
  readonly externalIndexes: readonly { readonly name: string; readonly table?: string }[];
  readonly virtualTables: readonly Readonly<VirtualTableDeclaration>[];
  readonly triggers: readonly Readonly<TriggerDeclaration>[];
  readonly migrations: readonly NamespacedMigration[];
  /** Executed by `prepare`: CREATE TABLE / CREATE INDEX (IF NOT EXISTS). */
  readonly ddl: readonly string[];
  /** Plugin-owned virtual tables — compiled but NOT executed by `prepare`. */
  readonly virtualTableDdl: readonly string[];
  /** Declared triggers — compiled but NEVER created/dropped by `prepare`. */
  readonly triggerDdl: readonly string[];
  prepare(db: WorkbenchDatabase, options?: { skipMigrations?: boolean; skipIndexes?: boolean; now?: () => string }): void;
}
