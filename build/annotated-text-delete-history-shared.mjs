import { createHash } from 'node:crypto';

export function canonicalEndpointJSON(endpoint         )         {
  if (!endpoint || typeof endpoint !== 'object' || Array.isArray(endpoint)) {
    throw new Error('annotated-text endpoint must be a structural endpoint object');
  }
  const record = endpoint                                                ;
  return JSON.stringify({ point: record.point, basisFrontier: record.basisFrontier });
}

function membershipEntrySignature(entry                                                    )         {
  return JSON.stringify([entry.ordinal, canonicalEndpointJSON(entry.start), canonicalEndpointJSON(entry.end)]);
}

export function membershipDigest(entries                                                                   )         {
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
export function canonicalAnnotationDeclaration(declaration







 )








   {
  return Object.freeze({
    annotationName: declaration.annotationName,
    fields: (declaration.fields ?? {})                                     ,
    kind: 'annotation'         ,
    empty: declaration.empty === 'orphan' ? 'orphan'          : 'delete'         ,
    cardinality: declaration.cardinality === 'one' ? 'one'          : 'many'         ,
    protects: typeof declaration.protects === 'string' ? declaration.protects : null,
    placeholder: typeof declaration.placeholder === 'string' ? declaration.placeholder : null,
    accessPolicySource: typeof declaration.accessPolicySource === 'string' ? declaration.accessPolicySource : null,
  });
}
