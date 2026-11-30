import { createHash } from 'node:crypto';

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
