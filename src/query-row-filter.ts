// The JavaScript projection of a compiled query filter (ADR-0009 §6).
//
// A query filter is declared once and compiled once, to SQL: `compileFilterPredicate`
// in query-scoped-read.ts is the sole leaf compiler, and that SQL is
// authoritative. A caller that holds rows but no database — an optimistic
// overlay, or a client deciding what it already has — needs the same decision
// without SQL.
//
// This module is that projection, and not a second grammar: it reads the
// *normalized* filter tree the SQL compiler already produced
// (`CompiledQuery.filters` / `.where`), and re-decides nothing about which
// fields, operators or values are legal.
//
// Three verdicts, and the caller only ever sees those three:
//
//   true        the database keeps the row.
//   false       the database drops it. A comparison against a NULL cell is
//               false, because a WHERE clause discards NULL — but it is TRUE
//               under a `not`, which the SQL compiler spells COALESCE(..., 0).
//   uncertain   this row cannot answer the question, so the caller must refetch.
//               Two causes, both fail-closed: the row omits the field (the SQL
//               path always returns every column, so that is a partial row), or
//               the stored cell and the bound value are of different storage
//               classes, where SQLite's column affinity — which a row alone does
//               not carry — decides the comparison.
//
// There is deliberately no boolean "matches": collapsing `uncertain` into false
// is the one mistake this API exists to prevent, and a convenience method would
// make it one call away.
//
// test/query-filter-agreement.test.mjs pins the projection against the SQL page
// over one corpus, including NULL and empty text, numeric-looking text, mixed
// storage classes, like-metacharacter needles, and ASCII-only case folding.

import { UNEVALUABLE } from './scope-sql.ts';
import {
  QueryScopedReadError,
  bindTypedValue,
  fieldTypeOf,
  type CompiledQuery,
  type QueryEntity,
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
  decide(row: Record<string, unknown>): QueryRowVerdict;
}

type RowRecord = Record<string, unknown>;

/** A bound, already-normalized comparison. */
interface BoundTerm {
  readonly field: string;
  readonly op: QueryOperator;
  readonly fieldType: QueryFieldType;
  readonly value: unknown;
}

// SQLite orders and compares by storage class. A row carries the stored class;
// it does not carry the column's declared affinity, which is what SQLite uses to
// coerce a text cell against a numeric parameter. So a cross-class comparison
// cannot be settled from a row alone and is reported as uncertain rather than
// guessed at.
function storageClass(value: unknown): 'null' | 'number' | 'text' | 'blob' {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'bigint') return 'number';
  if (value instanceof Uint8Array) return 'blob';
  return 'text';
}

/**
 * A stored cell, tolerant of a hydrated row.
 *
 * Filters are defined over what the database compares — dates as epoch millis,
 * booleans as 1/0 — so a hydrated row (Date, boolean) is normalized back to the
 * stored form. A string that looks like a date is NOT normalized: without its
 * column's affinity it is just text, and it lands in the uncertain bucket.
 */
function storedCell(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

function cellOf(row: RowRecord, field: string): unknown | typeof UNEVALUABLE {
  if (row === null || typeof row !== 'object' || !Object.hasOwn(row, field)) return UNEVALUABLE;
  const value = row[field];
  if (value === undefined) return UNEVALUABLE;
  return storedCell(value);
}

// SQLite's LIKE folds ASCII case only and compares the text rendering of the
// cell, so a numeric or blob cell is rendered rather than rejected; the compiler
// has already escaped % and _ in the needle, leaving a literal substring test.
function likeContainsText(cell: unknown, needle: string): boolean {
  const text = cell instanceof Uint8Array ? new TextDecoder().decode(cell) : String(cell);
  const fold = (value: string) => value.replace(/[A-Z]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 32));
  return fold(text).includes(fold(needle));
}

function evaluateTerm(term: BoundTerm, cell: unknown | typeof UNEVALUABLE): RowTruth {
  if (cell === UNEVALUABLE) return UNEVALUABLE;
  const { op, fieldType, value } = term;
  if (op === 'isEmpty') return fieldType === 'text' ? cell === null || cell === '' : cell === null;
  if (op === 'isNotEmpty') return fieldType === 'text' ? cell !== null && cell !== '' : cell !== null;
  if (cell === null) return SQL_NULL;

  if (op === 'contains') return likeContainsText(cell, String(value));
  if (op === 'in') return (Array.isArray(value) ? value : []).some((entry) => storedEqual(cell, entry));
  if (op === 'eq') return storedEqual(cell, value);
  return storedCompare(cell, value, op);
}

const CLASS_ORDER = { null: 0, number: 1, text: 2, blob: 3 } as const;

// Affinity belongs to the column, not to a row: the compiler has already given
// the bound value the field's own type, so what remains is SQLite's storage-class
// rule — different classes are never equal, and order by class
// (number < text < blob). Only a same-class pair compares by value.
function storedEqual(cell: unknown, bound: unknown): boolean {
  if (storageClass(cell) !== storageClass(bound)) return false;
  if (typeof cell === 'number' && typeof bound === 'number') return cell === bound;
  if (typeof cell === 'string' && typeof bound === 'string') return cell === bound;
  if (cell instanceof Uint8Array && bound instanceof Uint8Array) {
    if (cell.length !== bound.length) return false;
    for (let index = 0; index < cell.length; index += 1) if (cell[index] !== bound[index]) return false;
    return true;
  }
  return false;
}

function storedCompare(cell: unknown, bound: unknown, op: QueryOperator): boolean {
  const classOrder = CLASS_ORDER[storageClass(cell)] - CLASS_ORDER[storageClass(bound)];
  const order = classOrder !== 0
    ? classOrder
    : typeof cell === 'number' && typeof bound === 'number'
      ? (cell === bound ? 0 : cell < bound ? -1 : 1)
      : typeof cell === 'string' && typeof bound === 'string'
        ? compareCodePoints(cell, bound)
        : 0;
  if (op === 'gt') return order > 0;
  if (op === 'gte') return order >= 0;
  if (op === 'lt') return order < 0;
  return order <= 0;
}

// BINARY collation compares UTF-8 bytes, which for UTF-8 is code point order.
// JavaScript's `<` compares UTF-16 code units, which disagrees for astral
// characters against U+E000–U+FFFF.
function compareCodePoints(a: string, b: string): number {
  const left = [...a];
  const right = [...b];
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const leftCode = left[index].codePointAt(0) ?? 0;
    const rightCode = right[index].codePointAt(0) ?? 0;
    if (leftCode !== rightCode) return leftCode < rightCode ? -1 : 1;
  }
  return left.length === right.length ? 0 : left.length < right.length ? -1 : 1;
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
      if (isAnd && verdict === false) return false;
      if (!isAnd && verdict === true) return true;
      if (verdict === UNEVALUABLE) sawUnevaluable = true;
      else if (verdict === SQL_NULL) sawNull = true;
    }
    // Uncertainty outranks NULL: a branch that cannot be decided at all must not
    // be reported as a definite NULL, or an enclosing `not` would admit it.
    if (sawUnevaluable) return UNEVALUABLE;
    if (sawNull) return SQL_NULL;
    return isAnd;
  }
  if (node.kind === 'not') {
    const inner = evaluateExpression(node.child, entity, read);
    if (inner === UNEVALUABLE) return UNEVALUABLE;
    // Mirrors the compiler's `NOT COALESCE((...), 0)`: NULL becomes false first.
    return inner !== true;
  }
  return evaluateTerm(termOf(entity, node.field, node.op ?? 'eq', node.value), read(node.field));
}

function termOf(entity: QueryEntity, field: string, op: QueryOperator, value: unknown): BoundTerm {
  const fieldType = fieldTypeOf(entity, field);
  if (op === 'isEmpty' || op === 'isNotEmpty') return { field, op, fieldType, value: null };
  if (op === 'in') {
    // The SQL compiler rejects a non-array or an exceed-limit list at compile
    // time, so a malformed one reaching a public CompiledQuery is an error here
    // too — not a silent empty match.
    if (!Array.isArray(value)) throw new QueryScopedReadError('in requires an array of values.');
    return { field, op, fieldType, value: value.map((entry) => bindTypedValue(fieldType, entry, 'in value')) };
  }
  return { field, op, fieldType, value: bindTypedValue(fieldType, value, 'filter value') };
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
 * Every bound value is resolved once, here, so a malformed contract fails at
 * compile instead of throwing halfway through a row iteration.
 */
export function compileQueryRowFilter(compiled: CompiledQuery, entity: QueryEntity): QueryRowFilter {
  const terms = compiled.filters.map((filter) => termOf(entity, filter.field, filter.op ?? 'eq', filter.value));
  const where = compiled.where;
  const declared = new Set<string>(compiled.filters.map((filter) => filter.field));
  if (where !== null) expressionFields(where, declared);

  const evaluate = (row: RowRecord): RowTruth => {
    const read = (field: string): unknown | typeof UNEVALUABLE => cellOf(row, field);
    for (const term of terms) {
      const verdict = evaluateTerm(term, read(term.field));
      if (verdict !== true) return verdict;
    }
    if (where === null) return true;
    return evaluateExpression(where, entity, read);
  };

  return Object.freeze({
    fields: Object.freeze([...declared].sort()),
    decide(row: RowRecord): QueryRowVerdict {
      const verdict = evaluate(row);
      if (verdict === UNEVALUABLE) return 'uncertain';
      return verdict === true ? 'keep' : 'drop';
    },
  });
}
