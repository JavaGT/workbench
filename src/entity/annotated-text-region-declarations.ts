// The single declaration-assembly seam for region planning and compensation.
//
// Authored `descriptor.annotations` is the source of family identity, fields,
// empty and protects — the same input delete capture canonicalizes. Compiled
// metadata supplies only what the authored descriptor lacks: cardinality, the
// protecting placeholder and the authorization-policy source. Both the live
// emission path and both history planners must use this one builder.

import { canonicalAnnotationDeclaration } from '../annotated-text-delete-history-shared.ts';
import type { RegionDeclaration } from '../annotated-text-region-reducer.ts';

function authoredDeclarations(compiledMeta: any, descriptor: any): any[] {
  if (!Array.isArray(descriptor?.annotations)) {
    if (compiledMeta?.annotationHandles && Object.keys(compiledMeta.annotationHandles).length > 0) {
      throw new Error('annotated-text compiled annotation handles require an authored annotations array');
    }
    return [];
  }
  return descriptor.annotations;
}

/** Declarations for loading annotation images (the identity-bearing fields). */
export function annotationDeclarationsForLoad(compiledMeta: any, descriptor: any) {
  return authoredDeclarations(compiledMeta, descriptor).map((annConfig: any) => ({
    annotationName: annConfig.annotationName,
    fields: annConfig.fields ?? {},
  }));
}

/**
 * Replay has only the persisted authored descriptor, no compiled metadata.
 * It canonicalizes the same authored entries; the region reducer's fingerprint
 * normalizes `kind`, so the two sources produce one declaration identity.
 */
export function regionDeclarationsFromAuthored(descriptor: any): RegionDeclaration[] {
  const authored = Array.isArray(descriptor?.annotations) ? descriptor.annotations : [];
  return authored.map((record: any) => canonicalAnnotationDeclaration({
    annotationName: record.annotationName,
    fields: record.fields ?? {},
    empty: record.empty,
    cardinality: record.cardinality,
    protects: record.protects,
    placeholder: record.placeholder,
    accessPolicySource: typeof record.access === 'function' ? Function.prototype.toString.call(record.access) : null,
  }) as RegionDeclaration);
}

/** Full region declarations, including placeholder and policy-source identity. */
export function regionDeclarationsFor(compiledMeta: any, descriptor: any): RegionDeclaration[] {
  return authoredDeclarations(compiledMeta, descriptor).map((annConfig: any) => {
    const family: string = annConfig.annotationName;
    const meta: any = compiledMeta?.annotationHandles?.[family];
    const protects = typeof annConfig.protects === 'string' ? annConfig.protects : null;
    const access = compiledMeta?.protectingFamilies?.[family]?.access;
    return canonicalAnnotationDeclaration({
      annotationName: family,
      fields: annConfig.fields ?? {},
      empty: annConfig.empty,
      cardinality: meta?.cardinality,
      protects,
      placeholder: compiledMeta?.protectingFamilies?.[family]?.placeholder,
      accessPolicySource: protects !== null && typeof access === 'function'
        ? Function.prototype.toString.call(access)
        : null,
    }) as RegionDeclaration;
  });
}
