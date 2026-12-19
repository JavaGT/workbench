// Prepare-time SQLite authorizer simulation for engines without setAuthorizer
// (bun:sqlite, adopted raw handles). Extracted from src/driver.ts so driver.ts
// stays focused on the transaction and connection contract.
//
// Statements are parsed into authorizer actions at prepare()/exec()/query()
// time; unrecognized statements fail closed.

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
interface AuthorizerHandle {
  prepare(sql: string): unknown;
  exec?(...args: unknown[]): unknown;
  query?(...args: unknown[]): unknown;
  setAuthorizer?(callback: SqliteAuthorizerCallback | null): void;
}

export function attachSimulatedAuthorizer(db: AuthorizerHandle): void {
  const target = db;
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
