import type { RegionDeclaration } from '../annotated-text-region-reducer.js';
/** Declarations for loading annotation images (the identity-bearing fields). */
export declare function annotationDeclarationsForLoad(compiledMeta: any, descriptor: any): {
    annotationName: any;
    fields: any;
}[];
/** Full region declarations, including placeholder and policy-source identity. */
export declare function regionDeclarationsFor(compiledMeta: any, descriptor: any): RegionDeclaration[];
