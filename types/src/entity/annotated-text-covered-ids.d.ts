import { type ContinuousTextFamily } from '../annotated-text-continuous.js';
export declare function coveredAnnotationIds(images: readonly {
    id: string;
    memberships: readonly {
        start: unknown;
        end: unknown;
    }[];
}[], family: ContinuousTextFamily, from: number, to: number): string[];
