// driver.mjs — the db driver contract (seam-review §2.1, priority #7).
//
// CONTRACT: a workbench db driver is a SYNCHRONOUS EMBEDDED single-writer handle
// with this shape:
//
//   {
//     prepare(sql) -> { run(...args), get(...args), all(...args) },
//     exec(sql),
//     txn(fn)            -> async; BEGIN IMMEDIATE / await fn() / COMMIT, ROLLBACK on throw,
//     exclusiveTxn(fn)   -> sync; BEGIN EXCLUSIVE / fn() / COMMIT inside the try so a
//                          failing COMMIT still ROLLBACKs
//                         (the exclusive-upgrade lane — e.g. package schema migrations),
//     readSnapshotTxn(fn)-> async; BEGIN (deferred) / await fn() / COMMIT in a finally,
//                         never ROLLBACK — a read-only consistent snapshot that does NOT
//                         take the write lock,
//     begin(),       commit(),       rollback(),       // sync primitives for callers
//                                                   // that cannot use the callback form
//     upsert({ table, keyColumns, columns, values }),
//   }
//
// - `prepare` returns a statement whose `run` returns `{ changes }`, whose `get`
//   returns `undefined` when no row matches, and whose `all` returns an array.
//   BOTH `:name` named params and `?` positional params must work.
// - The driver is SYNCHRONOUS and EMBEDDED (node:sqlite DatabaseSync, a file,
//   :memory:, or a sync libSQL bridge). ASYNC / NETWORK drivers are OUT OF
//   CONTRACT: the writeQueue + in-transaction admission rely on single-writer
//   semantics — commitEvents brackets `await`s (projection consumers, blob adopt,
//   admission, effect recursion) inside ONE open BEGIN..COMMIT, and an async
//   driver would yield the writer mutex mid-transaction, letting a second
//   dispatch interleave inside the same txn and breaking the single-writer
//   kernel. There is no async driver path; do not add one.
//
// The framework never calls `BEGIN`/`COMMIT`/`ROLLBACK` literals or hand-rolled
// upsert SQL itself. Call sites go through the dispatcher functions below
// (`txn`, `exclusiveTxn`, `readSnapshotTxn`, `begin`, `commit`, `rollback`,
// `upsert`), which route to the driver's own methods when present and otherwise
// fall back to the SQLite defaults implemented here. Those three transaction
// modes are the ONLY transaction shapes the framework may use — the standard
// immediate txn, the exclusive-upgrade lane, and the read-only consistent
// snapshot — and driver.ts is the only module that issues BEGIN/COMMIT/ROLLBACK
// literals. That fallback is what lets a raw node:sqlite DatabaseSync
// (the shape ~29 test files pass straight to createServer) work unchanged: it is
// a valid driver because wrapDriver attaches the defaults to it.

// Type-only import: db-adapter.ts imports DbHandle from this module, so a
// runtime import would cycle. ReadMirrorDescription is erased at emit.
import type { ReadMirrorDescription } from './db-adapter.ts';

// Loose, Workbench-like db surface. A conforming driver may provide its own
// txn/upsert; a raw handle falls back to the SQLite defaults wrapped here.
export type DbStatement = {
  run(...args: unknown[]): { changes: number };
  get(...args: unknown[]): Record<string, unknown> | undefined;
  all(...args: unknown[]): Record<string, unknown>[];
};

export type DbHandle = {
  prepare(sql: string): DbStatement;
  exec(sql: string): unknown;
  txn?: (fn: () => Promise<unknown> | unknown) => Promise<unknown>;
  exclusiveTxn?: (fn: () => unknown) => unknown;
  readSnapshotTxn?: (fn: () => Promise<unknown> | unknown) => Promise<unknown>;
  begin?: () => void;
  commit?: () => void;
  rollback?: () => void;
  upsert?: (opts: UpsertOptions) => void;
  /** Live transaction-state flag. `node:sqlite` exposes this directly; a raw
   *  `bun:sqlite` handle exposes `inTransaction` and gets a live alias below. */
  readonly isTransaction?: boolean;
  readonly inTransaction?: boolean;
};

export type UpsertOptions = {
  table: string;
  keyColumns: string[];
  columns?: string[];
  values: Record<string, unknown>;
};

// ---- SQLite default implementations (the fallback + the wrapped-handle body) ----

// Prepared statements are immutable SQL programs tied to one database handle.
// Keep one per handle and SQL text so the commit loop does not recompile its
// fixed statements for every action. The WeakMap lets a closed database and its
// statements become collectible together; custom drivers still use their own
// prepare implementation through the same helper.
const preparedStatements = new WeakMap<object, Map<string, unknown>>();

export function prepareCached<Statement>(db: { prepare(sql: string): Statement }, sql: string): Statement {
  let statements = preparedStatements.get(db as object);
  if (!statements) {
    statements = new Map();
    preparedStatements.set(db as object, statements);
  }
  let statement = statements.get(sql);
  if (!statement) {
    statement = db.prepare(sql);
    statements.set(sql, statement);
  }
  return statement as Statement;
}

// COMMIT inside the try: a failing COMMIT still attempts ROLLBACK so a
// transaction that could not be committed does not stay open with uncertain
// state. The commit-loop writer relies on single-writer semantics — leaving an
// uncommitted txn behind would be a durability hazard.
async function sqliteTxn(db: DbHandle, fn: () => unknown): Promise<unknown> {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back or txn unusable */
    }
    throw err;
  }
}

// Exclusive-upgrade lane: BEGIN EXCLUSIVE / fn() / COMMIT inside the try so a
// failing COMMIT still attempts ROLLBACK — the same shape as sqliteTxn but with
// the exclusive variant. Used by the package schema migrations where deferred
// would break the one-lane ruling. Synchronous: the migration lane's body has
// no awaits.
function sqliteExclusiveTxn(db: DbHandle, fn: () => unknown): unknown {
  db.exec('BEGIN EXCLUSIVE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back or txn unusable */
    }
    throw err;
  }
}

// Read-only consistent snapshot: BEGIN (deferred, no write lock) / await fn /
// COMMIT in a finally. Never ROLLBACKs — a capture error still releases the read
// transaction and propagates to the caller, which decides what a failed capture
// means (e.g. a denied snapshot). Deferred must stay deferred: this mode runs
// BEFORE authorization awaits and must not take the write lock.
async function sqliteReadSnapshotTxn(db: DbHandle, fn: () => unknown): Promise<unknown> {
  db.exec('BEGIN');
  try {
    return await fn();
  } finally {
    db.exec('COMMIT');
  }
}

function sqliteBegin(db: DbHandle) {
  db.exec('BEGIN IMMEDIATE');
}
function sqliteCommit(db: DbHandle) {
  db.exec('COMMIT');
}
function sqliteRollback(db: DbHandle) {
  db.exec('ROLLBACK');
}

// ONE upsert helper covering both idioms the codebase used to carry
// (ON CONFLICT ... DO UPDATE and INSERT OR REPLACE). All three former call sites
// target tables with a composite PRIMARY KEY and NO foreign keys / triggers, so
// REPLACE's delete-then-reinsert cascade was never depended upon — ON CONFLICT
// DO UPDATE (in-place update, no delete) is semantically equivalent and is the
// single upsert path now.
function sqliteUpsert(
  db: DbHandle,
  { table, keyColumns, columns = [], values }: UpsertOptions,
) {
  const allCols = [...keyColumns, ...columns];
  const placeholders = allCols.map((c) => ':' + c).join(', ');
  const conflictTarget = keyColumns.join(', ');
  const setClause = columns.length
    ? columns.map((c) => `${c} = excluded.${c}`).join(', ')
    : null;
  const sql =
    `INSERT INTO ${table} (${allCols.join(', ')}) VALUES (${placeholders})` +
    ` ON CONFLICT(${conflictTarget})` +
    (setClause ? ` DO UPDATE SET ${setClause}` : ' DO NOTHING');
  db.prepare(sql).run(values);
}

// ---- Dispatchers: route to the driver's own method or the SQLite fallback ----
// A raw handle (no txn/upsert attached) falls through to the SQLite defaults;
// a wrapped app.db (helpers attached by wrapDriver) calls the attached method;
// a conforming custom driver calls its own implementation. All three uniform.

export async function txn(db: DbHandle, fn: () => unknown): Promise<unknown> {
  if (typeof db.txn === 'function') return db.txn(fn);
  return sqliteTxn(db, fn);
}

export function exclusiveTxn(db: DbHandle, fn: () => unknown): unknown {
  if (typeof db.exclusiveTxn === 'function') return db.exclusiveTxn(fn);
  return sqliteExclusiveTxn(db, fn);
}

export async function readSnapshotTxn(db: DbHandle, fn: () => unknown): Promise<unknown> {
  if (typeof db.readSnapshotTxn === 'function') return db.readSnapshotTxn(fn);
  return sqliteReadSnapshotTxn(db, fn);
}

export function begin(db: DbHandle) {
  if (typeof db.begin === 'function') {
    db.begin();
    return;
  }
  sqliteBegin(db);
}

export function commit(db: DbHandle) {
  if (typeof db.commit === 'function') {
    db.commit();
    return;
  }
  sqliteCommit(db);
}

export function rollback(db: DbHandle) {
  if (typeof db.rollback === 'function') {
    db.rollback();
    return;
  }
  sqliteRollback(db);
}

export function upsert(db: DbHandle, opts: UpsertOptions) {
  if (typeof db.upsert === 'function') {
    db.upsert(opts);
    return;
  }
  sqliteUpsert(db, opts);
}

// ---- Connection PRAGMA layer (S1/A2) ------------------------------------
// THE single source of truth for connection PRAGMAs. The SQLite default adapter
// runs these fail-closed at open (it does NOT rely on wrapDriver's bootstrap);
// wrapDriver applies the same list under a thin try/catch for raw-handle test
// callers. Exactly one module declares the PRAGMA SQL — change them here only.

export type ConnectionPragmaOptions = {
  /**
   * WAL durability level. Defaults to 'FULL': every commit fsyncs the WAL, so a
   * power loss cannot lose an acknowledged durable mutation. 'NORMAL' is an
   * explicit opt-out for callers that accept losing the last transactions on
   * power loss in exchange for throughput. Never a silent fallback.
   */
  synchronous?: 'FULL' | 'NORMAL';
};

export function connectionPragmaSql({ synchronous = 'FULL' }: ConnectionPragmaOptions = {}): readonly string[] {
  return Object.freeze([
    'PRAGMA journal_mode = WAL',
    'PRAGMA foreign_keys = ON',
    `PRAGMA synchronous = ${synchronous}`,
    'PRAGMA busy_timeout = 5000',
  ]);
}

// The default connection PRAGMA list: FULL WAL durability. Kept as a named
// constant so the single-source-of-truth tests (and the adapter source guard)
// keep one obvious place to inspect; callers needing relaxed mode use
// `connectionPragmaSql({ synchronous: 'NORMAL' })` / `applyConnectionPragmas(db, ...)`.
export const CONNECTION_PRAGMA_SQL: readonly string[] = connectionPragmaSql();

// Fail-closed application: any PRAGMA error propagates. Used by the sqlite
// adapter at open, where a silent catch would leave a connection misconfigured.
export function applyConnectionPragmas(db: { exec(sql: string): unknown }, options: ConnectionPragmaOptions = {}): void {
  for (const sql of connectionPragmaSql(options)) db.exec(sql);
}

// The WAL starvation-guard checkpoint (scope#2727): wal_checkpoint(RESTART) run
// with busy_timeout 0 — saved and restored — so a reader pinning the WAL
// answers busy immediately instead of stalling the shared connection's event
// loop for the connection's full busy_timeout. Returns the checkpoint row;
// busy=1 means a reader still pins the WAL and the caller defers to its next
// poll. Lives here because the PRAGMA layer has exactly one declaring module.
export function walCheckpointRestart(db: {
  prepare(sql: string): { get(): unknown };
  exec(sql: string): unknown;
}): { busy?: number } | undefined {
  const { timeout } = db.prepare('PRAGMA busy_timeout').get() as { timeout: number };
  db.exec('PRAGMA busy_timeout = 0');
  try {
    return db.prepare('PRAGMA wal_checkpoint(RESTART)').get() as { busy?: number } | undefined;
  } finally {
    db.exec(`PRAGMA busy_timeout = ${timeout}`);
  }
}

// ---- attachDriverHelpers: attach the SQLite default txn/upsert surface ----
// The adapter needs the driver contract helpers WITHOUT wrapDriver's PRAGMA
// bootstrap (it runs the centralized layer itself, fail-closed). `this` inside
// the arrow closures is lexical, so we bind to the handle explicitly by closure
// (not `this`).
export function attachDriverHelpers(dbOrDriver: DbHandle): DbHandle {
  dbOrDriver.txn = (fn) => sqliteTxn(dbOrDriver, fn);
  dbOrDriver.exclusiveTxn = (fn) => sqliteExclusiveTxn(dbOrDriver, fn);
  dbOrDriver.readSnapshotTxn = (fn) => sqliteReadSnapshotTxn(dbOrDriver, fn);
  dbOrDriver.begin = () => sqliteBegin(dbOrDriver!);
  dbOrDriver.commit = () => sqliteCommit(dbOrDriver!);
  dbOrDriver.rollback = () => sqliteRollback(dbOrDriver!);
  dbOrDriver.upsert = (opts) => sqliteUpsert(dbOrDriver!, opts);
  return dbOrDriver;
}

// ---- wrapDriver: attach the SQLite defaults (and thin PRAGMA bootstrap) to a
// raw handle, or pass a conforming custom driver through untouched. The driver
// IS the raw handle with helpers attached (object expansion, not a wrapper
// proxy), so `app.db.prepare` keeps working — entity code and tests reach it
// everywhere.
//
// A conforming custom driver (already provides txn AND upsert) owns its own
// bootstrap, so NO PRAGMAs run for it — it may not even be SQLite. PRAGMAs run
// only on the default path (raw DatabaseSync or a bare object) and are guarded
// so a mock/stub db without a working .exec is a no-op. This path is a THIN
// back-compat bootstrap for raw-handle callers: the PRAGMA SQL itself lives in
// CONNECTION_PRAGMA_SQL above, and the sqlite adapter does not rely on it.
//
// ---- prepare-time authorizer simulation (bun:sqlite has no setAuthorizer) ----

export const SQLITE_OK = 0;
const SQLITE_INSERT = 18;
const SQLITE_DELETE = 9;
const SQLITE_READ = 20;
const SQLITE_SELECT = 21;
const SQLITE_UPDATE = 23;
const SQLITE_FUNCTION = 31;

interface AuthorizedAction {
  readonly actionCode: number;
  readonly arg1: string | null;
  readonly arg2: string | null;
}

const SQL_WORDS_THAT_ARE_NOT_FUNCTIONS = new Set([
  'and', 'asc', 'as', 'between', 'by', 'case', 'check', 'conflict', 'desc',
  'distinct', 'do', 'else', 'end', 'exists', 'from', 'glob', 'group', 'having',
  'if', 'in', 'into', 'is', 'key', 'like', 'limit', 'match', 'not', 'nothing',
  'null', 'on', 'or', 'order', 'over', 'partition', 'primary', 'returning',
  'select', 'set', 'table', 'then', 'union', 'update', 'values', 'when',
  'where', 'with',
]);

const FROM_LIST_STOP_WORDS = new Set([
  'where', 'group', 'order', 'limit', 'offset', 'having', 'union',
  'intersect', 'except', 'on', 'join', 'left', 'right', 'inner', 'outer',
  'cross', 'natural', 'using', 'values', 'returning', 'window', 'fetch',
  'for', 'as',
]);

function normalizedIdentifier(raw: string): string {
  const first = raw[0];
  if (first === '"' || first === '`' || first === '[') {
    const closing = first === '[' ? ']' : first;
    return raw
      .slice(1, raw.endsWith(closing) ? -1 : undefined)
      .replace(/""|``|\]\]/g, '')
      .toLowerCase();
  }
  return raw.toLowerCase();
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ');
}

const AUTHORIZER_IDENTIFIER = String.raw`(?:"[^"]+"|` + '`[^`]+`' + String.raw`|\[[^\]]+\]|[A-Za-z_][\w$]*)`;
const AUTHORIZER_QUALIFIED_TABLE = `(?:${AUTHORIZER_IDENTIFIER}\\s*\\.\\s*)?(${AUTHORIZER_IDENTIFIER})`;
const AUTHORIZER_IDENTIFIER_AT = new RegExp(`^(${AUTHORIZER_IDENTIFIER})(?:\\s*\\.\\s*(${AUTHORIZER_IDENTIFIER}))?`);

function skipWhitespace(sql: string, index: number): number {
  let i = index;
  while (i < sql.length && /\s/.test(sql[i]!)) i += 1;
  return i;
}

function readWord(sql: string, index: number): { word: string; end: number } | null {
  const match = /^[A-Za-z_][\w$]*/.exec(sql.slice(index));
  if (!match) return null;
  return { word: match[0], end: index + match[0].length };
}

function collectFromList(
  sql: string,
  start: number,
  add: (name: string) => void,
): void {
  let index = start;
  for (;;) {
    index = skipWhitespace(sql, index);
    const ident = AUTHORIZER_IDENTIFIER_AT.exec(sql.slice(index));
    if (!ident) return;
    const tableToken = ident[2] ?? ident[1]!;
    add(tableToken);
    index += ident[0].length;
    const afterTable = skipWhitespace(sql, index);
    const maybeAlias = readWord(sql, afterTable);
    if (maybeAlias) {
      const lower = maybeAlias.word.toLowerCase();
      if (lower === 'as') {
        const aliasIndex = skipWhitespace(sql, maybeAlias.end);
        const alias = AUTHORIZER_IDENTIFIER_AT.exec(sql.slice(aliasIndex));
        if (alias) index = aliasIndex + alias[0].length;
        else index = maybeAlias.end;
      } else if (!FROM_LIST_STOP_WORDS.has(lower)) {
        index = maybeAlias.end;
      } else {
        index = afterTable;
      }
    } else {
      index = afterTable;
    }
    index = skipWhitespace(sql, index);
    if (sql[index] === ',') {
      index += 1;
      continue;
    }
    return;
  }
}

export function statementActionsForAuthorizer(sql: string): AuthorizedAction[] | null {
  const withoutStringLiterals = sql.replace(/'(?:''|[^'])*'/g, "''");
  const cleaned = stripSqlComments(withoutStringLiterals).trim();
  const verb = /^(SELECT|INSERT|UPDATE|DELETE)\b/i.exec(cleaned)?.[1]?.toUpperCase();
  if (!verb) return null;
  const actions: AuthorizedAction[] = [];
  const add = (actionCode: number, name: string) =>
    actions.push({ actionCode, arg1: normalizedIdentifier(name), arg2: null });

  const insertTables = new RegExp(String.raw`\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+${AUTHORIZER_QUALIFIED_TABLE}`, 'gi');
  const updateTables = new RegExp(String.raw`\bUPDATE\s+${AUTHORIZER_QUALIFIED_TABLE}`, 'gi');
  const deleteTables = new RegExp(String.raw`\bDELETE\s+FROM\s+${AUTHORIZER_QUALIFIED_TABLE}`, 'gi');
  let writeActions = 0;
  if (verb === 'INSERT') {
    for (const match of cleaned.matchAll(insertTables)) {
      add(SQLITE_INSERT, match[1]!);
      writeActions += 1;
    }
  }
  if (verb === 'UPDATE') {
    for (const match of cleaned.matchAll(updateTables)) {
      if (normalizedIdentifier(match[1]!) === 'set') continue;
      add(SQLITE_UPDATE, match[1]!);
      writeActions += 1;
    }
  }
  if (verb === 'DELETE') {
    for (const match of cleaned.matchAll(deleteTables)) {
      add(SQLITE_DELETE, match[1]!);
      writeActions += 1;
    }
  }
  if ((verb === 'INSERT' || verb === 'UPDATE' || verb === 'DELETE') && writeActions === 0) {
    return null;
  }
  for (const match of cleaned.matchAll(/\b(?:FROM|JOIN)\s+/gi)) {
    collectFromList(cleaned, match.index + match[0].length, (name) =>
      add(SQLITE_READ, name),
    );
  }
  if (verb === 'SELECT') actions.push({ actionCode: SQLITE_SELECT, arg1: null, arg2: null });

  const tables = new Set(actions.map((action) => action.arg1));
  for (const match of cleaned.matchAll(/\b([A-Za-z_][\w$]*)\s*\(/g)) {
    const name = match[1]!.toLowerCase();
    if (SQL_WORDS_THAT_ARE_NOT_FUNCTIONS.has(name) || tables.has(name)) continue;
    actions.push({ actionCode: SQLITE_FUNCTION, arg1: null, arg2: name });
  }
  return actions;
}

// Multi-statement strings must be policed segment by segment: parsing only
// the leading statement would let a stacked INSERT;DELETE slip its second
// half past the callback. String literals are blanked before splitting so
// a semicolon inside a literal cannot forge a segment boundary.
export function statementActionList(sql: string): AuthorizedAction[] | null {
  const withoutStringLiterals = sql.replace(/'(?:''|[^'])*'/g, "''");
  const cleaned = stripSqlComments(withoutStringLiterals);
  const segments = cleaned
    .split(';')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
  if (segments.length === 0) return null;
  const actions: AuthorizedAction[] = [];
  for (const segment of segments) {
    const segmentActions = statementActionsForAuthorizer(segment);
    if (segmentActions === null) return null;
    actions.push(...segmentActions);
  }
  return actions;
}

export type SqliteAuthorizerCallback = (
  actionCode: number,
  arg1: string | null,
  arg2: string | null,
  dbName: string | null,
  triggerOrView: string | null,
) => number;

/**
 * Give an adopted raw handle (e.g. a consumer-supplied bun:sqlite Database)
 * the same simulated authorizer the Bun driver facade provides: when the
 * handle has no working `setAuthorizer`, install one that polices
 * `prepare()`, `query()`, and `exec()` by parsing statements into
 * authorizer actions, fail-closed on unrecognized statements. Handles
 * that already expose `setAuthorizer` (real engine support or a prior
 * install) are left untouched.
 */
export function attachSimulatedAuthorizer(db: DbHandle): void {
  const target = db as DbHandle & {
    prepare: (sql: string) => unknown;
    exec?: (...args: unknown[]) => unknown;
    query?: (...args: unknown[]) => unknown;
    setAuthorizer?: (callback: SqliteAuthorizerCallback | null) => void;
  };
  if (typeof target.setAuthorizer === 'function' || typeof target.prepare !== 'function') return;
  const originalPrepare = target.prepare.bind(target);
  const normalizedStatements = new WeakSet<object>();
  let authorizer: SqliteAuthorizerCallback | null = null;
  const enforceAuthorizer = (sql: string): void => {
    if (!authorizer) return;
    const actions = statementActionList(sql);
    if (actions === null) throw new Error('SQLite authorizer denied an unrecognized statement');
    for (const action of actions) {
      if (authorizer(action.actionCode, action.arg1, action.arg2, 'main', null) !== SQLITE_OK) {
        throw new Error(`SQLite authorizer denied ${action.arg1 ?? 'statement'} (action ${action.actionCode})`);
      }
    }
  };
  Object.defineProperty(target, 'setAuthorizer', {
    configurable: true,
    value: (callback: SqliteAuthorizerCallback | null): void => {
      authorizer = callback;
    },
  });
  Object.defineProperty(target, 'prepare', {
    configurable: true,
    value: (sql: string): unknown => {
      enforceAuthorizer(sql);
      return originalPrepare(sql);
    },
  });
  if (typeof target.exec === 'function') {
    const originalExec = target.exec.bind(target);
    Object.defineProperty(target, 'exec', {
      configurable: true,
      writable: true,
      value: (...args: unknown[]): unknown => {
        enforceAuthorizer(String(args[0]));
        return originalExec(...args);
      },
    });
  }
  if (typeof target.query === 'function') {
    const originalQuery = target.query.bind(target);
    Object.defineProperty(target, 'query', {
      configurable: true,
      writable: true,
      value: (...args: unknown[]): unknown => {
        enforceAuthorizer(String(args[0]));
        return originalQuery(...args);
      },
    });
  }
  // Adopted Bun handles return null from Statement.get() on a miss; the
  // DbHandle contract (and the Bun facade) normalize that to undefined.
  // Wrap prepare output so internal consumers see one miss shape.
  const policingPrepare = target.prepare;
  Object.defineProperty(target, 'prepare', {
    configurable: true,
    value: (sql: string): unknown => {
      const statement = policingPrepare(sql) as { get: (...args: unknown[]) => unknown };
      if (statement && typeof statement === 'object' && !normalizedStatements.has(statement)) {
        const originalGet = statement.get.bind(statement);
        Object.defineProperty(statement, 'get', {
          configurable: true,
          value: (...args: unknown[]): unknown => originalGet(...args) ?? undefined,
        });
        normalizedStatements.add(statement);
      }
      return statement;
    },
  });
}

// Raw `bun:sqlite` Database handles name the same live flag `inTransaction`
// while every consumer (query-scoped-read.ts, job-queue.ts) reads
// `isTransaction`. When the handle does not already declare `isTransaction`
// (`node:sqlite` does), attach a LIVE getter backed by `inTransaction` so those
// consumers see the real state without forcing callers through
// openSqliteDatabase. A getter — not a copied boolean — keeps nested BEGIN /
// COMMIT transitions visible to the read-snapshot and job-queue seams.
export function wrapDriver(dbOrDriver: DbHandle | null | undefined): DbHandle | null | undefined {
  if (dbOrDriver == null) return dbOrDriver;
  const isConformingDriver =
    typeof dbOrDriver.txn === 'function' && typeof dbOrDriver.upsert === 'function';
  if (isConformingDriver) return dbOrDriver;
  if (!('isTransaction' in dbOrDriver) && 'inTransaction' in dbOrDriver) {
    Object.defineProperty(dbOrDriver, 'isTransaction', {
      configurable: true,
      enumerable: false,
      get: () => Boolean((dbOrDriver as { inTransaction?: unknown }).inTransaction),
    });
  }
  try {
    attachSimulatedAuthorizer(dbOrDriver);
  } catch {
    /* frozen or mock handle — authorizer-gated features fail closed at bind time */
  }
  attachDriverHelpers(dbOrDriver);
  if (typeof dbOrDriver.exec === 'function') {
    try {
      applyConnectionPragmas(dbOrDriver);
    } catch {
      /* mock/stub db — no-op */
    }
  }
  return dbOrDriver;
}

// ---- Read-mirror description builder (S1/A5) -------------------------------
// The ONE builder for controlled read-mirror descriptions. It pins the literal
// mode (`mode=ro`) and the `readOnly: true` contract flag; it never carries a
// write path. Opening these descriptions (src/read-mirror.ts) enforces
// read-only at the engine AND via a query-class rejector — belt and suspenders.
export function buildReadMirrorDescription(dbFile: string): ReadMirrorDescription {
  return {
    kind: 'read-mirror',
    mode: 'read-only',
    readOnly: true,
    connectionString: `file:${dbFile}?mode=ro`,
  };
}

// ---- Shared-state PRAGMA seam (S1/A5) ------------------------------------
// The maintenance seam is the SOLE route for toggling shared-state PRAGMAs on
// the shared connection (S1/B1 consumes it). A raw `PRAGMA foreign_keys`
// toggle anywhere else is forbidden: CONNECTION_PRAGMA_SQL pins the connection
// defaults, and the helpers here restore `foreign_keys = ON` in a finally even
// when the maintenance body throws. driver.ts is the only module allowed to
// issue this toggle (the write-coordinator red-line test enforces that).
export function setForeignKeys(db: DbHandle, enabled: boolean): void {
  db.exec(`PRAGMA foreign_keys = ${enabled ? 'ON' : 'OFF'}`);
}

// Serialized wiring lives in src/maintenance.ts (the write coordinator turn);
// this is the raw PRAGMA bracket, kept here so driver.ts stays the single
// source of the statement text. The body may be sync OR async; the result is
// assimilated through Promise.resolve so `foreign_keys` stays OFF while the
// body is still running (an async body that yields must not see enforcement
// re-enabled under it), and the restore runs on every exit path — fulfilled,
// rejected, a synchronous throw, or a thenable whose `then` getter throws.
export function withForeignKeysDisabled<T>(db: DbHandle, fn: () => T | Promise<T>): T | Promise<T> {
  setForeignKeys(db, false);
  let value: T | Promise<T>;
  try {
    value = fn();
  } catch (err) {
    setForeignKeys(db, true);
    throw err;
  }
  const restore = () => setForeignKeys(db, true);
  // Assimilate through Promise.resolve so a throwing `then` getter is routed
  // into a rejected promise instead of escaping un-restored. The surrounding
  // try/catch is defensive: even if Promise.resolve itself threw synchronously,
  // the restore to `foreign_keys = ON` still runs before the error escapes.
  try {
    return Promise.resolve(value).then(
      (resolved) => {
        restore();
        return resolved;
      },
      (err) => {
        restore();
        throw err;
      },
    );
  } catch (err) {
    restore();
    throw err;
  }
}
