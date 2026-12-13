// Shape-only object guard for envelope validation: any non-null, non-array
// object. Deliberately distinct from field-strategy's isPlainObject, which
// also requires an Object.prototype or null prototype — envelope parsers
// here accept any object shape and reject on exact keys afterwards.
export function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
