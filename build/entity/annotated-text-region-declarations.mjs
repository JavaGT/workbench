// The single declaration-assembly seam for region planning and compensation.
//
// Authored `descriptor.annotations` is the source of family identity, fields,
// empty and protects — the same input delete capture canonicalizes. Compiled
// metadata supplies only what the authored descriptor lacks: cardinality, the
// protecting placeholder and the authorization-policy source. Both the live
// emission path and both history planners must use this one builder.

import { canonicalAnnotationDeclaration } from '../annotated-text-delete-history-shared.mjs';
import { regionDeclarationFingerprint,                        } from '../annotated-text-region-reducer.mjs';

/**
 * Pre-unification fingerprint: access-only protecting families (an `access`
 * function but no `protects` target) carried NO accessPolicySource — the
 * source was gated on `protects` being a string. Events emitted before this
 * unified builder stored that legacy fingerprint; replay must still accept
 * it or every such stored event becomes unprojectable after upgrade. New
 * emissions always use regionDeclarationFingerprint.
 */
export function legacyRegionDeclarationFingerprint(declarations                              )         {
  return regionDeclarationFingerprint(declarations.map((declaration) => (
    typeof declaration.protects === 'string' ? declaration : { ...declaration, accessPolicySource: null }
  )));
}

export function declarationFingerprintMatches(stored                           , declarations                              )          {
  if (typeof stored !== 'string') return false;
  return stored === regionDeclarationFingerprint(declarations)
    || stored === legacyRegionDeclarationFingerprint(declarations);
}

function authoredDeclarations(compiledMeta     , descriptor     )        {
  if (!Array.isArray(descriptor?.annotations)) {
    if (compiledMeta?.annotationHandles && Object.keys(compiledMeta.annotationHandles).length > 0) {
      throw new Error('annotated-text compiled annotation handles require an authored annotations array');
    }
    return [];
  }
  return descriptor.annotations;
}

/** Declarations for loading annotation images (the identity-bearing fields). */
export function annotationDeclarationsForLoad(compiledMeta     , descriptor     ) {
  return authoredDeclarations(compiledMeta, descriptor).map((annConfig     ) => ({
    annotationName: annConfig.annotationName,
    fields: annConfig.fields ?? {},
  }));
}

/** Full region declarations, including placeholder and policy-source identity. */
export function regionDeclarationsFor(compiledMeta     , descriptor     )                      {
  return authoredDeclarations(compiledMeta, descriptor).map((annConfig     ) => {
    const family         = annConfig.annotationName;
    const meta      = compiledMeta?.annotationHandles?.[family];
    const protects = typeof annConfig.protects === 'string' ? annConfig.protects : null;
    const access = compiledMeta?.protectingFamilies?.[family]?.access;
    return canonicalAnnotationDeclaration({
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
    })                     ;
  });
}
