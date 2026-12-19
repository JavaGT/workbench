export class QueryScopedReadError extends Error {
  constructor(message: string) {
    super(`Invalid query-scoped read: ${message}`);
    this.name = 'QueryScopedReadError';
  }
}

function failQuery(message: string): never {
  throw new QueryScopedReadError(message);
}

export function assertKeys(
  value: object,
  allowed: readonly string[],
  label: string,
  fail: (message: string) => never = failQuery,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail(`${label} contains an unknown property.`);
  }
}

export function identifier(name: string, label: string): string {
  if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new TypeError(`${label} must be a SQL identifier`);
  }
  return name;
}

export function fieldsOf(entity: { readonly fields?: Readonly<Record<string, unknown>> }): Set<string> {
  return new Set(['id', ...Object.keys(entity.fields ?? {})]);
}

export function collectAstFields(ast: unknown, result: Set<string>, seen = new Set<object>()): void {
  if (ast === null || typeof ast !== 'object' || seen.has(ast)) return;
  seen.add(ast);
  const record = ast as Record<string, unknown>;
  if (typeof record.field === 'string') result.add(record.field);
  for (const value of Object.values(record)) {
    if (typeof value === 'function') continue;
    if (Array.isArray(value)) {
      for (const entry of value) collectAstFields(entry, result, seen);
    } else {
      collectAstFields(value, result, seen);
    }
  }
}
