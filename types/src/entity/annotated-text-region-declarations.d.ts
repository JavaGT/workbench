import type { RegionDeclaration } from '../annotated-text-region-reducer.js';
/** Declarations for loading annotation images (the identity-bearing fields). */
export declare function annotationDeclarationsForLoad(compiledMeta: any, descriptor: any): {
    annotationName: any;
    fields: any;
}[];
/**
 * Replay has only the persisted authored descriptor, no compiled metadata.
 * It canonicalizes the same authored entries; the region reducer's fingerprint
 * normalizes `kind`, so the two sources produce one declaration identity.
 */
export declare function regionDeclarationsFromAuthored(descriptor: any): RegionDeclaration[];
/** Full region declarations, including placeholder and policy-source identity. */
export declare function regionDeclarationsFor(compiledMeta: any, descriptor: any): RegionDeclaration[];
