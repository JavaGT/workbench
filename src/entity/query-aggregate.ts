// Typed grouped/aggregate reads over one compiled Entity.
//
// This is a variant of the query-scoped-read contract: the same validated
// filters, compiled grant scope, SQLite read snapshot and committed revision
// fence, with bounded dimensions/measures and deterministic secondary sort.
// It is not a second write, authorization or reconciliation path.

import { canonicalStringify } from '../canonical-json.ts';
import {
  assertQueryableEntity,
  asSafeRevision,
  compileFilterExpression,
  compileHostFilter,
  compileQueryContract,
  namespaceSqlParams,
  queryAuthorizationFields,
  QueryScopedReadError,
  readCommittedRevision,
  withReadSnapshot,
  type CompiledExpressionLeaf,
  type FilterExpressionCompileState,
  type QueryEntity,
  type QueryFilter,
  type QueryFilterExpression,
  type QuerySnapshotDb,
} from '../query-scoped-read.ts';

export const QUERY_AGGREGATE_OPERATIONS = Object.freeze([
  'count',
  'countDistinct',
  'sum',
  'avg',
  'min',
  'max',
] as const);
export type QueryAggregateOperation = (typeof QUERY_AGGREGATE_OPERATIONS)[number];

export const QUERY_AGGREGATE_MAX_DIMENSIONS = 4;
export const QUERY_AGGREGATE_MAX_MEASURES = 8;
export const QUERY_AGGREGATE_MAX_SORTS = 4;
export const QUERY_AGGREGATE_MAX_LIMIT = 500;
export const QUERY_AGGREGATE_MAX_OFFSET = 100_000;

export type QueryAggregateMeasure =
  | { readonly op: 'count'; readonly alias: string; readonly field?: never }
  | { readonly op: 'countDistinct' | 'min' | 'max'; readonly alias: string; readonly field: string }
  | { readonly op: 'sum' | 'avg'; readonly alias: string; readonly field: string };

export interface QueryAggregateSort {
  readonly key: string;
  readonly direction: 'asc' | 'desc';
}

export interface QueryAggregateContract {
  readonly entity: string;
  readonly filters?: readonly QueryFilter[];
  readonly where?: QueryFilterExpression | null;
  readonly expression?: QueryFilterExpression | null;
  readonly groupBy: readonly string[];
  readonly measures: readonly QueryAggregateMeasure[];
  readonly sort?: readonly QueryAggregateSort[];
  readonly limit: number;
  readonly offset?: number;
  readonly includeTotal?: boolean;
}

export interface CompiledQueryAggregate {
  readonly entity: string;
  readonly identity: string;
  readonly filters: readonly QueryFilter[];
  readonly where: QueryFilterExpression | null;
  readonly groupBy: readonly string[];
  readonly measures: readonly QueryAggregateMeasure[];
  readonly sort: readonly QueryAggregateSort[];
  readonly limit: number;
  readonly offset: number;
  readonly includeTotal: boolean;
  readonly dependencyFields: readonly string[];
}

export interface QueryAggregateResult {
  readonly rows: readonly Record<string, unknown>[];
  readonly revision: number;
  readonly queryIdentity: string;
  readonly offset: number;
  readonly limit: number;
  readonly totalGroups?: number;
  readonly hasMore?: boolean;
}

const CONTRACT_KEYS = Object.freeze([
  'entity', 'filters', 'where', 'expression', 'groupBy', 'measures', 'sort', 'limit', 'offset', 'includeTotal',
]);
const MEASURE_KEYS = Object.freeze(['op', 'alias', 'field']);
const SORT_KEYS = Object.freeze(['key', 'direction']);
const AGGREGATE_FIELD_TYPES = new Set(['text', 'number', 'date', 'epoch', 'boolean', 'ref', 'option']);
const NUMERIC_FIELD_TYPES = new Set(['number', 'date', 'epoch']);

function fail(message: string): never {
  throw new QueryScopedReadError(message);
}

function objectValue(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`);
  return Object.fromEntries(Object.entries(value));
}

function arrayValue(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) fail(`${label} must be an array.`);
  return value;
}

function assertKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`${label} contains an unknown property.`);
}

function identifier(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) fail(`${label} must be a SQL identifier.`);
  return value;
}

function quotedIdentifier(value: unknown, label: string): string {
  return `"${identifier(value, label)}"`;
}

function fieldType(entity: QueryEntity, field: string, label: string): string {
  if (field === 'id') return 'text';
  const descriptor = entity.fields[field];
  if (!descriptor || descriptor.kind !== 'value' || typeof descriptor.type !== 'string' || !AGGREGATE_FIELD_TYPES.has(descriptor.type)) {
    fail(`${label} '${field}' is not a declared scalar field.`);
  }
  return descriptor.type;
}

function parseMeasure(value: unknown, entity: QueryEntity, aliases: Set<string>, dimensions: Set<string>): QueryAggregateMeasure {
  const measure = objectValue(value, 'measure');
  assertKeys(measure, MEASURE_KEYS, 'measure');
  const alias = identifier(measure.alias, 'measure alias');
  const aliasKey = alias.toLowerCase();
  if (aliases.has(aliasKey)) fail(`duplicate measure alias '${alias}'.`);
  if (dimensions.has(aliasKey)) fail(`measure alias '${alias}' collides with a group field.`);
  aliases.add(aliasKey);
  const op = measure.op;
  if (op === 'count') {
    if (Object.hasOwn(measure, 'field')) fail('count does not accept a field.');
    return Object.freeze({ op, alias });
  }
  const field = identifier(measure.field, 'measure field');
  const type = fieldType(entity, field, 'measure field');
  if (op === 'sum' || op === 'avg') {
    if (!NUMERIC_FIELD_TYPES.has(type)) fail(`${op} requires a number/date/epoch field.`);
    return Object.freeze({ op, alias, field });
  }
  if (op === 'countDistinct' || op === 'min' || op === 'max') return Object.freeze({ op, alias, field });
  return fail(`unsupported aggregate operation '${String(op)}'.`);
}

function parseSort(value: unknown, keys: ReadonlySet<string>): readonly QueryAggregateSort[] {
  if (value === undefined) return Object.freeze([]);
  const entries = arrayValue(value, 'sort');
  if (entries.length > QUERY_AGGREGATE_MAX_SORTS) fail(`sort may contain at most ${QUERY_AGGREGATE_MAX_SORTS} entries.`);
  // Canonicalize to the declared casing so identity is stable across
  // case-variant spellings and execute-time tie-breaks compare exactly.
  const declaredByLower = new Map([...keys].map((key) => [key.toLowerCase(), key]));
  const seen = new Set<string>();
  const sort = entries.map((entry) => {
    const item = objectValue(entry, 'sort entry');
    assertKeys(item, SORT_KEYS, 'sort entry');
    const key = identifier(item.key, 'sort key');
    const keyName = key.toLowerCase();
    const declared = declaredByLower.get(keyName);
    if (declared === undefined) fail(`sort references unknown group field or measure alias '${key}'.`);
    if (seen.has(keyName)) fail(`duplicate sort key '${key}'.`);
    seen.add(keyName);
    const direction = item.direction === undefined ? 'asc' : item.direction;
    if (direction !== 'asc' && direction !== 'desc') fail('sort direction must be asc or desc.');
    return Object.freeze({ key: declared, direction });
  });
  return Object.freeze(sort);
}

export function compileQueryAggregate(input: unknown, entity: QueryEntity): CompiledQueryAggregate {
  const contract = objectValue(input, 'aggregate contract');
  assertKeys(contract, CONTRACT_KEYS, 'aggregate contract');
  if (contract.entity !== entity.name) fail('aggregate contract entity does not match the compiled entity.');

  // Reuse the row contract's filter grammar and queryability gate. Its dummy
  // sort/page size are not part of the aggregate identity.
  const base = compileQueryContract({
    entity: contract.entity,
    ...(contract.filters !== undefined ? { filters: contract.filters } : {}),
    ...(contract.where !== undefined ? { where: contract.where } : {}),
    ...(contract.expression !== undefined ? { expression: contract.expression } : {}),
    sort: { field: 'id', direction: 'asc' },
    pageSize: 1,
  }, entity);

  const dimensions = arrayValue(contract.groupBy, 'groupBy');
  if (dimensions.length > QUERY_AGGREGATE_MAX_DIMENSIONS) fail(`groupBy may contain at most ${QUERY_AGGREGATE_MAX_DIMENSIONS} fields.`);
  const dimensionSet = new Set<string>();
  const dimensionKeys = new Set<string>();
  const groupBy = dimensions.map((entry) => {
    const field = identifier(entry, 'group field');
    fieldType(entity, field, 'group field');
    if (dimensionSet.has(field)) fail(`duplicate group field '${field}'.`);
    dimensionSet.add(field);
    dimensionKeys.add(field.toLowerCase());
    return field;
  });

  const measureEntries = arrayValue(contract.measures, 'measures');
  if (measureEntries.length === 0 || measureEntries.length > QUERY_AGGREGATE_MAX_MEASURES) {
    fail(`measures must contain 1 through ${QUERY_AGGREGATE_MAX_MEASURES} entries.`);
  }
  const aliasKeys = new Set<string>();
  const measures = measureEntries.map((entry) => parseMeasure(entry, entity, aliasKeys, dimensionKeys));
  const aliases = new Set(measures.map((measure) => measure.alias));

  const limit = contract.limit;
  if (!Number.isSafeInteger(limit) || Number(limit) < 1 || Number(limit) > QUERY_AGGREGATE_MAX_LIMIT) {
    fail(`limit must be an integer from 1 through ${QUERY_AGGREGATE_MAX_LIMIT}.`);
  }
  const offset = contract.offset === undefined ? 0 : contract.offset;
  if (!Number.isSafeInteger(offset) || Number(offset) < 0 || Number(offset) > QUERY_AGGREGATE_MAX_OFFSET) {
    fail(`offset must be an integer from 0 through ${QUERY_AGGREGATE_MAX_OFFSET}.`);
  }
  const includeTotal = contract.includeTotal === undefined ? false : contract.includeTotal;
  if (typeof includeTotal !== 'boolean') fail('includeTotal must be a boolean.');
  const sort = parseSort(contract.sort, new Set([...groupBy, ...aliases]));
  const dependencies = new Set(base.dependencyFields.filter((field) => field !== 'id'));
  for (const field of groupBy) dependencies.add(field);
  for (const measure of measures) if (measure.field !== undefined) dependencies.add(measure.field);
  for (const field of queryAuthorizationFields(entity)) dependencies.add(field);

  const identity = canonicalStringify({
    entity: entity.name,
    filters: base.filters,
    where: base.where,
    groupBy,
    measures,
    sort,
    limit,
    offset,
    includeTotal,
  });
  return Object.freeze({
    entity: entity.name,
    identity,
    filters: base.filters,
    where: base.where,
    groupBy: Object.freeze(groupBy),
    measures: Object.freeze(measures),
    sort,
    limit: Number(limit),
    offset: Number(offset),
    includeTotal,
    dependencyFields: Object.freeze([...dependencies]),
  });
}

function filterSql(compiled: CompiledQueryAggregate, entity: QueryEntity, params: Record<string, unknown>): string {
  const state: FilterExpressionCompileState = { leaves: 0, paramIndex: 0 };
  const parts: string[] = [];
  for (const filter of compiled.filters) {
    state.leaves += 1;
    parts.push(compileHostFilter(filter, entity, params, state.paramIndex++).sql);
  }
  if (compiled.where !== null && compiled.where !== undefined) {
    const leaf = (node: Record<string, unknown>, exprState: FilterExpressionCompileState): CompiledExpressionLeaf => {
      if (node.kind !== 'term') fail('filter expression uses an unsupported node kind.');
      const compiledLeaf = compileHostFilter(node, entity, params, exprState.paramIndex++, { allowKind: true, label: 'term expression' });
      const normalized = compiledLeaf.op === 'isEmpty' || compiledLeaf.op === 'isNotEmpty'
        ? Object.freeze({ kind: 'term' as const, field: compiledLeaf.field, op: compiledLeaf.op })
        : Object.freeze({ kind: 'term' as const, field: compiledLeaf.field, op: compiledLeaf.op, value: compiledLeaf.value });
      return { sql: compiledLeaf.sql, normalized, fields: [compiledLeaf.field] };
    };
    parts.push(compileFilterExpression(compiled.where, leaf, state).sql);
  }
  return parts.join(' AND ');
}

function grantSql(entity: QueryEntity, principal: unknown): { sql: string; params: Record<string, unknown> } {
  assertQueryableEntity(entity);
  if (typeof entity.scopeFilter !== 'function') fail('entity has no compiled grant filter.');
  const grant = entity.scopeFilter(principal);
  if (!grant || typeof grant.sql !== 'string') fail('compiled grant filter is malformed.');
  return namespaceSqlParams(grant.sql, grant.params, 'qaggGrant');
}

function measureSql(measure: QueryAggregateMeasure): string {
  if (measure.op === 'count') return 'COUNT(*)';
  const column = `t0.${quotedIdentifier(measure.field, 'measure field')}`;
  if (measure.op === 'countDistinct') return `COUNT(DISTINCT ${column})`;
  return `${measure.op.toUpperCase()}(${column})`;
}

function resultRow(value: unknown, keys: readonly string[]): Record<string, unknown> {
  const raw = objectValue(value, 'aggregate row');
  // fromEntries defines own properties instead of assigning: plain
  // assignment of a '__proto__' alias would hit the prototype setter,
  // silently drop the measure, and read back Object.prototype.
  return Object.freeze(Object.fromEntries(keys.map((key) => [key, raw[key]])));
}

export function executeQueryAggregate(
  db: QuerySnapshotDb,
  entity: QueryEntity,
  principal: unknown,
  compiledInput: CompiledQueryAggregate,
): QueryAggregateResult {
  assertQueryableEntity(entity);
  if (!compiledInput || typeof compiledInput !== 'object') fail('compiled aggregate must be an object.');
  // Execute-time revalidation, mirroring the row path (selectAuthorizedPage):
  // CompiledQueryAggregate is a plain structural type, so a hand-fabricated
  // or deserialized value must not be trusted for SQL generation or bounds
  // (a negative LIMIT is unbounded in SQLite). Recompile through the one
  // compiler and require the identity to match; only the recompiled,
  // allowlisted shape reaches SQL below.
  const compiled = compileQueryAggregate({
    entity: compiledInput.entity,
    filters: compiledInput.filters,
    ...(compiledInput.where !== null && compiledInput.where !== undefined ? { where: compiledInput.where } : {}),
    groupBy: compiledInput.groupBy,
    measures: compiledInput.measures,
    sort: compiledInput.sort,
    limit: compiledInput.limit,
    offset: compiledInput.offset,
    includeTotal: compiledInput.includeTotal,
  }, entity);
  if (compiled.identity !== compiledInput.identity) fail('compiled aggregate identity does not match its contract.');
  return withReadSnapshot(db, () => {
    const revision = readCommittedRevision(db);
    const params: Record<string, unknown> = {};
    const grant = grantSql(entity, principal);
    Object.assign(params, grant.params);
    const extraWhere = filterSql(compiled, entity, params);
    const where = [`(${grant.sql})`, ...(extraWhere ? [extraWhere] : [])].join(' AND ');
    const table = quotedIdentifier(entity.name, 'entity name');
    const groupColumns = compiled.groupBy.map((field) => `t0.${quotedIdentifier(field, 'group field')}`);
    const select = [
      ...compiled.groupBy.map((field) => `t0.${quotedIdentifier(field, 'group field')} AS ${quotedIdentifier(field, 'group field')}`),
      ...compiled.measures.map((measure) => `${measureSql(measure)} AS ${quotedIdentifier(measure.alias, 'measure alias')}`),
    ].join(', ');
    const group = groupColumns.length > 0 ? ` GROUP BY ${groupColumns.join(', ')}` : '';
    const sortKeys = new Set(compiled.sort.map((entry) => entry.key));
    const order = [
      ...compiled.sort.map((entry) => `${quotedIdentifier(entry.key, 'sort key')} ${entry.direction.toUpperCase()}`),
      ...compiled.groupBy.filter((field) => !sortKeys.has(field)).map((field) => `${quotedIdentifier(field, 'group field')} ASC`),
    ].join(', ');
    const sql = `SELECT ${select} FROM ${table} AS t0 WHERE ${where}${group}${order ? ` ORDER BY ${order}` : ''} LIMIT :qagg_limit OFFSET :qagg_offset`;
    const pageParams = { ...params, qagg_limit: compiled.limit, qagg_offset: compiled.offset };
    const keys = [...compiled.groupBy, ...compiled.measures.map((measure) => measure.alias)];
    const rows = db.prepare(sql).all(pageParams).map((row) => resultRow(row, keys));
    let totalGroups: number | undefined;
    if (compiled.includeTotal) {
      if (compiled.groupBy.length === 0) {
        // SQL aggregates without GROUP BY always produce exactly one totals
        // row, even when the filtered source set is empty.
        totalGroups = 1;
      } else {
        const countSql = `SELECT COUNT(*) AS n FROM (SELECT 1 FROM ${table} AS t0 WHERE ${where}${group}) AS qagg_groups`;
        const count = db.prepare(countSql).get(params);
        totalGroups = asSafeRevision(objectValue(count, 'aggregate count').n, 'aggregate group count');
      }
    }
    return Object.freeze({
      rows: Object.freeze(rows),
      revision,
      queryIdentity: compiled.identity,
      offset: compiled.offset,
      limit: compiled.limit,
      ...(totalGroups !== undefined ? {
        totalGroups,
        hasMore: compiled.offset + rows.length < totalGroups,
      } : {}),
    });
  });
}
