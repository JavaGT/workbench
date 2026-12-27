// The single declaration-assembly seam for region planning and compensation.
//
// Authored `descriptor.annotations` is the source of family identity, fields,
// empty and protects — the same input delete capture canonicalizes. Compiled
// metadata supplies only what the authored descriptor lacks: cardinality, the
// protecting placeholder and the authorization-policy source. Both the live
// emission path and both history planners must use this one builder.

import { isGeometryAnchorKind, normalizeAppliesTo } from '../annotated-text-anchor.ts';
import { canonicalAnnotationDeclaration } from '../annotated-text-delete-history-shared.ts';
import { regionDeclarationFingerprint, regionOrderingForStoredFingerprint, type RegionDeclaration } from '../annotated-text-region-reducer.ts';

/**
 * Pre-unification fingerprint (Form C): every non-protects-string
 * declaration had its accessPolicySource nullified — in that era the
 * source was gated on `protects` being a string, so access-only protecting
 * families (an `access` function but no `protects` target) carried NO
 * accessPolicySource. Events emitted before this
 * unified builder stored that legacy fingerprint; replay must still accept
 * it or every such stored event becomes unprojectable after upgrade. That
 * era ordered declarations by locale, so this is the v1 (legacy-locale)
 * fingerprint over the nullified declarations — distinct from the reducer's
 * same-named v1 helper, which keeps the policy sources. New emissions
 * always use the current regionDeclarationFingerprint.
 */
export function legacyRegionDeclarationFingerprint(declarations: readonly RegionDeclaration[]): string {
  return regionDeclarationFingerprint(declarations.map((declaration) => (
    typeof declaration.protects === 'string' ? declaration : { ...declaration, accessPolicySource: null }
  )), 'legacy-locale');
}

/** True for the current fingerprint, the v1 ordering fingerprint, or the pre-unification access-only one. */
export function declarationFingerprintMatches(stored: string | null | undefined, declarations: readonly RegionDeclaration[]): boolean {
  if (typeof stored !== 'string') return false;
  return regionOrderingForStoredFingerprint(declarations, stored) !== null
    || stored === legacyRegionDeclarationFingerprint(declarations);
}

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
 * Full region declarations, including placeholder and policy-source identity.
 * `appliesTo` is attached only to families that may hold a geometry anchor, so
 * text-only declarations keep their historical shape and fingerprint.
 */
export function regionDeclarationsFor(compiledMeta: any, descriptor: any): RegionDeclaration[] {
  return authoredDeclarations(compiledMeta, descriptor).map((annConfig: any) => {
    const family: string = annConfig.annotationName;
    const meta: any = compiledMeta?.annotationHandles?.[family];
    const protects = typeof annConfig.protects === 'string' ? annConfig.protects : null;
    const access = compiledMeta?.protectingFamilies?.[family]?.access;
    const declaration = canonicalAnnotationDeclaration({
      annotationName: family,
      fields: annConfig.fields ?? {},
      empty: annConfig.empty,
      cardinality: meta?.cardinality,
      protects,
      placeholder: compiledMeta?.protectingFamilies?.[family]?.placeholder,
      // A protecting family with `access` but no `protects` is legal; the
      // policy source is part of the declaration identity either way. This
      // builder is the single declaration-assembly seam for every path.
      accessPolicySource: typeof access === 'function'
        ? Function.prototype.toString.call(access)
        : null,
    }) as RegionDeclaration;
    const appliesTo = normalizeAppliesTo(annConfig.appliesTo ?? 'text-range') ?? ['text-range'];
    return appliesTo.some(isGeometryAnchorKind) ? { ...declaration, appliesTo } : declaration;
  });
}
