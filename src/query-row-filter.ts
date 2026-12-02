// The JavaScript projection of a compiled query filter (ADR-0009).
//
// A query filter is declared once and compiled once, to SQL: `compileFilterPredicate`
// in query-scoped-read.ts is the sole leaf compiler, and that SQL is
// authoritative on the server. A caller that holds rows but no database — an
// optimistic overlay deciding whether a pending write still belongs in a page,
// or a client that filters what it already has — needs the same decision
// without SQL.
//
// This module is that projection, and deliberately not a second grammar: it
// reads the *normalized* filter tree the SQL compiler already produced
// (`CompiledQuery.filters` / `.where`) and reuses the three-valued reference
// implementation the authorization scope established in scope-sql.ts
// (`sqlNull`, `sqliteEqual`, UNEVALUABLE) plus the SQL compiler's own value
// binding (`bindTypedValue`) and field typing (`fieldTypeOf`). Nothing about
// which fields, operators or values are legal is re-decided here.
//
// Four verdicts, not two, and the distinction is load-bearing:
//
//   true / false  the database decides.
//   SQL_NULL      a comparison against a NULL cell. A WHERE clause discards it,
//                 and `not` inverts it, because the SQL compiler wraps its child
//                 in `COALESCE(..., 0)`. So NULL is "not satisfied" at the top
//                 level but TRUE underneath a `not`.
//   UNEVALUABLE   the row does not carry the field at all. The SQL path always
//                 returns every column, so this is a caller-supplied partial
//                 row: no predicate can be proven about it and no enclosing
//                 `not` may flip that silence into membership. It is the same
//                 rule scope-sql.ts applies to incomplete rows.
//
// test/query-filter-agreement.test.mjs pins the two projections together: the
// SQL page and this filter run over one seeded corpus, including NULL and empty
// text, numeric text, like-metacharacter needles, and non-ASCII ordering.

import {
  UNEVALUABLE,
  sqlNull,
  sqliteEqual,
} from './scope-sql.ts';
import {
  QueryScopedReadError,
  bindTypedValue,
  fieldTypeOf,
  type CompiledQuery,
  type QueryEntity,
  type QueryFilter,
  type QueryFilterExpression,
  type QueryFieldType,
  type QueryOperator,
} from './query-scoped-read.ts';

/** A comparison the database evaluated to SQL NULL. */
const SQL_NULL: unique symbol = Symbol('query-row-filter.sql-null');

type RowTruth = true | false | typeof SQL_NULL | typeof UNEVALUABLE;

export type QueryRowVerdict = 'keep' | 'drop' | 'uncertain';

export interface QueryRowFilter {
  /** Fields the decision reads; a write to any of them can change membership. */
  readonly fields: readonly string[];
  /** True only when the SQL WHERE clause would keep this row. */
  matches(row: Record<string, unknown>): boolean;
  /**
   * The same decision as three values, for callers that must distinguish "known
   * to be outside the filter" from "cannot be decided from this row": an
   * `uncertain` verdict means the row omits a filtered field, so a caller must
   * fall back to a refetch rather than dropping it.
   */
  decide(row: Record<string, unknown>): QueryRowVerdict;
}

type RowRecord = Record<string, unknown>;

/**
 * A stored cell, tolerant of a hydrated row.
 *
 * Filters are defined over what the database compares — dates as epoch millis,
 * booleans as 1/0 (see `bindTypedValue`) — so a caller holding a hydrated row
 * (Date, boolean) is normalized back to the stored form instead of being
 * rejected. Anything else is passed through untouched.
 */
function storedCell(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

// A missing field is not SQL NULL: it is a row that cannot answer the question,
// so it is UNEVALUABLE before any comparison happens.
function cellOf(row: RowRecord, field: string): unknown | typeof UNEVALUABLE {
  if (row === null || typeof row !== 'object' || !Object.hasOwn(row, field)) return UNEVALUABLE;
  const value = row[field];
  if (value === undefined) return UNEVALUABLE;
  return storedCell(value);
}

// SQLite orders by storage class first (NULL < number < text < blob), then
// within a class.
function storageClass(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number' || typeof value === 'bigint') return 1;
  if (value instanceof Uint8Array) return 3;
  return 2;
}

// Text comparison is BINARY collation: byte order, which for UTF-8 is code
// point order. JavaScript's `<` compares UTF-16 code units, which disagrees with
// code point order for astral characters against U+E000–U+FFFF, so the compare
// walks code points explicitly instead of relying on `<`.
function compareText(a: string, b: string): number {
  const left = [...a];
  const right = [...b];
  const shared = Math.min(left.length, right.length);
  for (let index = 0; index < shared; index += 1) {
    const leftCode = left[index].codePointAt(0) ?? 0;
    const rightCode = right[index].codePointAt(0) ?? 0;
    if (leftCode !== rightCode) return leftCode < rightCode ? -1 : 1;
  }
  if (left.length === right.length) return 0;
  return left.length < right.length ? -1 : 1;
}

function sqliteCompare(a: unknown, b: unknown): number {
  const classA = storageClass(a);
  const classB = storageClass(b);
  if (classA !== classB) return classA < classB ? -1 : 1;
  if (classA === 1) {
    const numberA = Number(a);
    const numberB = Number(b);
    if (numberA === numberB) return 0;
    return numberA < numberB ? -1 : 1;
  }
  if (classA === 3) {
    const bytesA = a as Uint8Array;
    const bytesB = b as Uint8Array;
    const shared = Math.min(bytesA.length, bytesB.length);
    for (let index = 0; index < shared; index += 1) {
      if (bytesA[index] !== bytesB[index]) return bytesA[index] < bytesB[index] ? -1 : 1;
    }
    if (bytesA.length === bytesB.length) return 0;
    return bytesA.length < bytesB.length ? -1 : 1;
  }
  return compareText(String(a), String(b));
}

// SQLite's LIKE is case-insensitive for ASCII only, and the SQL compiler has
// already escaped `%`/`_` in the needle, so the predicate is a literal
// substring test with the same ASCII-only folding. `contains` is only legal on
// text fields, so a non-string cell here comes from an option or JSON column.
function likeText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return String(value);
}

function asciiFold(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 32));
}

function likeContains(cell: unknown, needle: string): boolean {
  return asciiFold(likeText(cell)).includes(asciiFold(needle));
}

/**
 * The value a comparison runs against, in the form the database stores.
 *
 * `isEmpty`/`isNotEmpty` take no value, `in` binds one value per list entry (the
 * SQL compiler does the same, and a raw list is not itself a SQL scalar), and
 * everything else binds a single value — dates to epoch millis, booleans to 1/0.
 */
function bindFilterValue(fieldType: QueryFieldType, op: QueryOperator, value: unknown): unknown {
  if (op === 'isEmpty' || op === 'isNotEmpty') return null;
  if (op === 'in') {
    return Array.isArray(value)
      ? value.map((entry) => bindTypedValue(fieldType, entry, 'in value'))
      : [];
  }
  return bindTypedValue(fieldType, value, 'filter value');
}

function evaluateTerm(
  fieldType: QueryFieldType,
  op: QueryOperator,
  bound: unknown,
  cell: unknown | typeof UNEVALUABLE,
): RowTruth {
  if (cell === UNEVALUABLE) return UNEVALUABLE;
  if (op === 'isEmpty') return fieldType === 'text' ? cell === null || cell === '' : cell === null;
  if (op === 'isNotEmpty') return fieldType === 'text' ? cell !== null && cell !== '' : cell !== null;
  // A NULL operand compares to NULL in SQLite, and a WHERE clause discards NULL.
  if (sqlNull(cell) || sqlNull(bound)) return SQL_NULL;
  if (op === 'eq') return sqliteEqual(cell, bound);
  if (op === 'contains') return likeContains(cell, String(bound));
  if (op === 'in') {
    const values = Array.isArray(bound) ? bound : [];
    // `x IN (v...)` is `x = v1 OR ...`. The compiler rejects a NULL list entry,
    // so a miss here is a real false rather than a NULL.
    return values.some((value) => sqliteEqual(cell, value));
  }
  const order = sqliteCompare(cell, bound);
  if (op === 'gt') return order > 0;
  if (op === 'gte') return order >= 0;
  if (op === 'lt') return order < 0;
  if (op === 'lte') return order <= 0;
  throw new QueryScopedReadError(`operator '${op}' has no row-filter projection.`);
}

function evaluateExpression(
  node: QueryFilterExpression,
  entity: QueryEntity,
  read: (field: string) => unknown | typeof UNEVALUABLE,
): RowTruth {
  if (node.kind === 'and' || node.kind === 'or') {
    const isAnd = node.kind === 'and';
    let sawNull = false;
    let sawUnevaluable = false;
    for (const child of node.children) {
      const verdict = evaluateExpression(child, entity, read);
      // Kleene logic: false short-circuits `and`, true short-circuits `or`.
      if (isAnd && verdict === false) return false;
      if (!isAnd && verdict === true) return true;
      if (verdict === UNEVALUABLE) sawUnevaluable = true;
      else if (verdict === SQL_NULL) sawNull = true;
    }
    // A partial row outranks a NULL: the branch cannot be decided at all, so no
    // enclosing `not` may treat the result as a definite NULL.
    if (sawUnevaluable) return UNEVALUABLE;
    if (sawNull) return SQL_NULL;
    return isAnd;
  }
  if (node.kind === 'not') {
    // Mirrors the SQL compiler's `NOT COALESCE((...), 0)`: a NULL child is false
    // here, so NOT NULL is TRUE. An unevaluable child stays unevaluable.
    const inner = evaluateExpression(node.child, entity, read);
    if (inner === UNEVALUABLE) return UNEVALUABLE;
    return inner !== true;
  }
  const fieldType = fieldTypeOf(entity, node.field);
  const op = node.op ?? 'eq';
  return evaluateTerm(fieldType, op, bindFilterValue(fieldType, op, node.value), read(node.field));
}

function expressionFields(node: QueryFilterExpression, out: Set<string>): Set<string> {
  if (node.kind === 'and' || node.kind === 'or') {
    for (const child of node.children) expressionFields(child, out);
    return out;
  }
  if (node.kind === 'not') {
    expressionFields(node.child, out);
    return out;
  }
  out.add(node.field);
  return out;
}

/**
 * Compile one row filter from an already-compiled query contract.
 *
 * The contract is validated and normalized before it reaches here, so this
 * cannot widen what a query may ask for: it can only repeat the compiler's
 * decision in JavaScript.
 */
export function compileQueryRowFilter(compiled: CompiledQuery, entity: QueryEntity): QueryRowFilter {
  const filters = compiled.filters;
  const where = compiled.where;
  const declared = new Set<string>(filters.map((filter: QueryFilter) => filter.field));
  if (where !== null) expressionFields(where, declared);
  const fields = Object.freeze([...declared].sort());

  const evaluate = (row: RowRecord): RowTruth => {
    const read = (field: string): unknown | typeof UNEVALUABLE => cellOf(row, field);
    for (const filter of filters) {
      const fieldType = fieldTypeOf(entity, filter.field);
      const op = filter.op ?? 'eq';
      const verdict = evaluateTerm(
        fieldType,
        op,
        bindFilterValue(fieldType, op, filter.value),
        read(filter.field),
      );
      if (verdict === false) return false;
      if (verdict === UNEVALUABLE) return UNEVALUABLE;
      if (verdict === SQL_NULL) return SQL_NULL;
    }
    if (where === null) return true;
    return evaluateExpression(where, entity, read);
  };

  return Object.freeze({
    fields,
    matches(row: RowRecord): boolean {
      return evaluate(row) === true;
    },
    decide(row: RowRecord): QueryRowVerdict {
      const verdict = evaluate(row);
      if (verdict === UNEVALUABLE) return 'uncertain';
      return verdict === true ? 'keep' : 'drop';
    },
  });
}
