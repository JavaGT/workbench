import type { StoredAnnotationImage, StoredMembershipEntry } from './annotated-text-delete-history.js';
import { type ContinuousTextFamily } from './annotated-text-continuous.js';
import type { RegionEditDescriptor, RegionEditTransition } from './annotated-text-region-descriptor.js';
export declare const REGION_POSTIMAGE_DISAGREES = "region postimage disagrees with operated event";
export type RegionMembership = StoredMembershipEntry;
export type RegionOrphanImage = Readonly<{
    savedQuote: string;
    lastRange: readonly [number, number] | null;
}>;
export type RegionAnnotationImage = Readonly<{
    id: string;
    family: string;
    fields: Readonly<Record<string, unknown>>;
    protectedTargetIds: readonly string[];
    memberships: readonly RegionMembership[];
    orphan: RegionOrphanImage | null;
    empty: 'delete' | 'orphan';
    cardinality: 'many' | 'one';
    prerequisites: readonly Readonly<{
        entity: string;
        id: string;
    }>[];
}>;
export type RegionDeclaration = Readonly<{
    annotationName: string;
    fields: Readonly<Record<string, unknown>>;
    empty?: string;
    cardinality?: string;
    kind?: string;
    protects?: string | null;
    /** Declared restricted placeholder for protecting families (#148 rev 2). */
    placeholder?: string | null;
    /**
     * Declared authorization-policy handle: the guard-source text of the
     * compiled `access` function (or null for plain annotations). The SOURCE
     * TEXT is the stable identity — a function identity would differ per
     * compile, and any policy change rewrites the source, changing the
     * fingerprint and invalidating old v16 events as required.
     */
    accessPolicySource?: string | null;
}>;
export type RegionPostimage = Readonly<{
    annotations: readonly RegionAnnotationImage[];
    /** Complete sorted before-closure images — the v16 before-side witness. */
    beforeAnnotations: readonly RegionAnnotationImage[];
    affectedIds: readonly string[];
    emptied: ReadonlyArray<Readonly<{
        annotationId: string;
        disposition: Readonly<{
            kind: 'deleted' | 'orphaned';
            family: string;
            savedQuote: string | null;
            lastRange: readonly [number, number] | null;
        }>;
    }>>;
    beforeDigest: string;
    afterDigest: string;
    /** Fingerprint-covered side digests — present when the caller supplies the compiled fingerprint (v16). */
    witnessBeforeDigest?: string;
    witnessAfterDigest?: string;
}>;
export declare function digestAffectedClosure(annotations: readonly RegionAnnotationImage[], declarationFingerprint?: string): string;
export declare function sortAnnotations<T extends {
    id: string;
}>(annotations: readonly T[]): T[];
/**
 * Complete affected closure: intersecting memberships, explicitly named IDs,
 * and the protecting/protected transitive fixed point. Cycles are retained
 * once each. Result is sorted by annotation ID; memberships stay in ordinal order.
 */
export declare function computeAffectedClosure({ annotations, family, from, to, namedIds, }: {
    annotations: readonly RegionAnnotationImage[];
    family: ContinuousTextFamily;
    from: number;
    to: number;
    namedIds: Iterable<string>;
}): RegionAnnotationImage[];
export declare function assertRegionClosureLimits(annotations: readonly RegionAnnotationImage[]): void;
/**
 * Deterministic postimage of the affected closure. Callers supply the complete
 * before-closure (not a sparse list) and the already-applied afterFamily.
 */
export declare function reduceRegionPostimage({ beforeFamily, afterFamily, beforeAnnotations, region, transitions, declarations, expectedBeforeDigest, declarationFingerprint, }: {
    beforeFamily: ContinuousTextFamily;
    afterFamily: ContinuousTextFamily;
    beforeAnnotations: readonly RegionAnnotationImage[];
    region: Readonly<{
        from: number;
        to: number;
    }>;
    transitions: readonly RegionEditTransition[];
    declarations: readonly RegionDeclaration[];
    expectedBeforeDigest?: string;
    /** When provided, both side digests cover the declaration fingerprint. */
    declarationFingerprint?: string;
}): RegionPostimage;
/** Lift a storage-loaded delete-history image into the region-closure shape. */
export declare function regionImageFromStored(image: StoredAnnotationImage & {
    empty?: string;
    cardinality?: string;
    orphan?: RegionOrphanImage | null;
}, declaration?: RegionDeclaration): RegionAnnotationImage;
export declare function namedTransitionIds(descriptor: RegionEditDescriptor): string[];
/**
 * SHA-256 over canonical family names, declared fields/types, empty/cardinality
 * policy, protecting relation, placeholder declaration, and the named
 * authorization-policy handle. Replay requires the currently compiled value.
 */
export declare function regionDeclarationFingerprint(declarations: readonly RegionDeclaration[]): string;
/**
 * The one completeness predicate. Given the planner/reducer-computed postimage
 * plus the live pre-image annotations, prove:
 * - before side equals the complete affected closure of the pre-image;
 * - after side equals the fresh reducer-derived postimage closure;
 * - created/removed IDs explain the set difference exactly;
 * - every edge resolves inside its own side's ID set (no dangling targets).
 * Throws ValidationError (`annotated-text-region-limit`) on overflow and
 * `region witness disagrees with operated event` on incompleteness.
 */
export declare function assertCompleteRegionWitness({ postimage, liveAnnotations, family, from, to, namedIds, }: {
    postimage: RegionPostimage;
    liveAnnotations: readonly RegionAnnotationImage[];
    family: ContinuousTextFamily;
    from: number;
    to: number;
    namedIds: readonly string[];
}): void;
