import { createHash } from 'node:crypto';
import { isObjectRecord } from './object-record.ts';

export function exactKeys(value: object, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

export function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function parseAnnotationPrerequisites(
  value: unknown,
  where: string,
  fail: (message: string) => never,
): Array<Readonly<{ entity: string; id: string }>> {
  if (!Array.isArray(value)) fail(`${where} must be an array`);
  const prerequisites: Array<Readonly<{ entity: string; id: string }>> = [];
  let previous: string | null = null;
  for (const entry of value) {
    if (!isObjectRecord(entry) || !exactKeys(entry, ['entity', 'id'])) fail(`${where} entries must carry exactly { entity, id }`);
    const { entity, id } = entry as Record<string, unknown>;
    if (typeof entity !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entity)) fail(`${where} entity must be an identifier`);
    if (typeof id !== 'string' || id.length === 0) fail(`${where} id must be a non-empty string`);
    const signature = `${entity}\u0000${id}`;
    if (previous !== null && signature <= previous) fail(`${where} must be sorted and unique`);
    previous = signature;
    prerequisites.push(Object.freeze({ entity, id }));
  }
  return prerequisites;
}

export function canonicalEndpointJSON(endpoint: unknown): string {
  if (!endpoint || typeof endpoint !== 'object' || Array.isArray(endpoint)) {
    throw new Error('annotated-text endpoint must be a structural endpoint object');
  }
  const record = endpoint as { point?: unknown; basisFrontier?: unknown };
  return JSON.stringify({ point: record.point, basisFrontier: record.basisFrontier });
}

function membershipEntrySignature(entry: { ordinal: unknown; start: unknown; end: unknown }): string {
  return JSON.stringify([entry.ordinal, canonicalEndpointJSON(entry.start), canonicalEndpointJSON(entry.end)]);
}

export function membershipDigest(entries: ReadonlyArray<{ ordinal: unknown; start: unknown; end: unknown }>): string {
  const signatures = entries.map(membershipEntrySignature).sort();
  return createHash('sha256').update(JSON.stringify(signatures)).digest('hex');
}

/**
 * The single declaration identity used by delete capture, restore and history
 * compensation. Authored shapes (`annotation()` / `protectingAnnotation()`) and
 * compiled metadata normalize through this one function, so a default applied
 * on only one side cannot silently drift the fingerprint and turn a valid
 * native undo into a durable no-op.
 */
export function canonicalAnnotationDeclaration(declaration: {
  annotationName: string;
  fields?: unknown;
  empty?: unknown;
  cardinality?: unknown;
  protects?: unknown;
  placeholder?: unknown;
  accessPolicySource?: unknown;
}): Readonly<{
  annotationName: string;
  fields: Readonly<Record<string, unknown>>;
  kind: 'annotation';
  empty: 'delete' | 'orphan';
  cardinality: 'many' | 'one';
  protects: string | null;
  placeholder: string | null;
  accessPolicySource: string | null;
}> {
  return Object.freeze({
    annotationName: declaration.annotationName,
    fields: (declaration.fields ?? {}) as Readonly<Record<string, unknown>>,
    kind: 'annotation' as const,
    empty: declaration.empty === 'orphan' ? 'orphan' as const : 'delete' as const,
    cardinality: declaration.cardinality === 'one' ? 'one' as const : 'many' as const,
    protects: typeof declaration.protects === 'string' ? declaration.protects : null,
    placeholder: typeof declaration.placeholder === 'string' ? declaration.placeholder : null,
    accessPolicySource: typeof declaration.accessPolicySource === 'string' ? declaration.accessPolicySource : null,
  });
}
