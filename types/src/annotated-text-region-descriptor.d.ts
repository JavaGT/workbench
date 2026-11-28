import type { Frontier } from './annotated-text.js';
export declare const REGION_DESCRIPTOR_VERSION = 10;
export declare const REGION_EDIT_KIND = "region.edit";
export type RegionEditTransition = Readonly<{
    kind: 'range.set';
    annotationId: string;
    ranges: readonly Readonly<{
        start: number;
        end: number;
    }>[];
}> | Readonly<{
    kind: 'remove';
    annotationId: string;
}> | Readonly<{
    kind: 'create';
    annotation: Readonly<{
        id: string;
        family: string;
        fields: Readonly<Record<string, unknown>>;
        protectedTargetIds: readonly string[];
    }>;
    ranges: readonly Readonly<{
        start: number;
        end: number;
    }>[];
}>;
export type RegionFamilyBasis = Readonly<{
    version: 1;
    id: string;
    frontier: Frontier;
}>;
export type RegionEditDescriptor = Readonly<{
    version: typeof REGION_DESCRIPTOR_VERSION;
    kind: typeof REGION_EDIT_KIND;
    id: string;
    basis: RegionFamilyBasis;
    from: number;
    to: number;
    coveredTextDigest: string;
    affectedClosureDigest: string;
    expectedCoveredAnnotationIds: readonly string[];
    replacement: string;
    transitions: readonly RegionEditTransition[];
}>;
/**
 * Parse the closed v10 `region.edit` descriptor. Unknown keys, bad Unicode,
 * non-canonical order, and over-limit payloads fail before any derived
 * allocation. The planner re-checks identity/digest staleness against live state.
 */
export declare function parseRegionEditDescriptor(raw: unknown): RegionEditDescriptor;
export declare function isRegionEditDescriptor(value: unknown): value is RegionEditDescriptor;
