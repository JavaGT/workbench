import type { Frontier, StructuralPoint, TextElement, TextState } from './annotated-text.js';
export interface StructuralEndpoint {
    point: StructuralPoint;
    basisFrontier: Frontier;
}
export declare function rgaTraversal(checkpoint: TextState): Array<[string, TextElement]>;
export declare function assertStructuralEndpoint(endpoint: unknown): StructuralEndpoint;
