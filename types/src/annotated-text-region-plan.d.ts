import type { Frontier } from './annotated-text.js';
import { type ContinuousTextFamily } from './annotated-text-continuous.js';
import { type DeleteFact, type StoredAnnotationImage } from './annotated-text-delete-history.js';
import { type RegionEditDescriptor } from './annotated-text-region-descriptor.js';
import { type RegionDeclaration, type RegionPostimage } from './annotated-text-region-reducer.js';
export type RegionTextOperations = Readonly<{
    kind: 'none';
}> | Readonly<{
    kind: 'delete';
    operation: unknown;
}> | Readonly<{
    kind: 'insert';
    operation: unknown;
}> | Readonly<{
    kind: 'replace';
    operations: readonly [unknown, unknown];
}>;
export type RegionPlan = Readonly<{
    descriptor: RegionEditDescriptor;
    before: Readonly<{
        structuralRevision: number;
        frontier: Frontier;
    }>;
    after: Readonly<{
        structuralRevision: number;
        frontier: Frontier;
    }>;
    afterFamily: ContinuousTextFamily;
    textOperations: RegionTextOperations;
    postimage: RegionPostimage;
    contribution: DeleteFact | null;
    /** SHA-256 over the compiled annotation declarations (v16 witness). */
    declarationFingerprint: string;
}>;
export declare function planRegionEdit({ descriptor: rawDescriptor, family, structureVersion, annotations, declarations, actor, lamport, }: {
    descriptor: unknown;
    family: ContinuousTextFamily;
    structureVersion: number;
    annotations: readonly (StoredAnnotationImage & {
        empty?: string;
        cardinality?: string;
    })[];
    declarations: readonly RegionDeclaration[];
    actor: string;
    lamport: number;
}): RegionPlan;
