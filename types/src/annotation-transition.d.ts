import type { StoredAnnotationImage } from './annotated-text-delete-history.js';
export type AnnotationTransition = Readonly<{
    before: readonly StoredAnnotationImage[];
    after: readonly StoredAnnotationImage[];
}>;
/**
 * Validate an `annotationTransition` ({ before, after } complete-image arrays,
 * each canonically ordered by id) and return its frozen canonical form.
 * Throws on anything malformed — gates fail closed on throw.
 */
export declare function parseAnnotationTransition(value: unknown): AnnotationTransition;
