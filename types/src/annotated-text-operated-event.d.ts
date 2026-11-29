import type { RegionEditTransition } from './annotated-text-region-descriptor.js';
import type { RegionPlan, RegionTextOperations } from './annotated-text-region-plan.js';
import type { RegionAnnotationImage, RegionPostimage } from './annotated-text-region-reducer.js';
export declare const OPERATED_FACT_KEYS: readonly ['actorId', 'annotation', 'annotationUpdates', 'emptiedAnnotations', 'family', 'lifecycle', 'measurements', 'ranges', 'removedAnnotationIds', 'result', 'selectedRange'];
export declare const OPERATED_ENVELOPE_KEYS: readonly ['after', 'before', 'facts', 'id', 'operation', 'version'];
export type FamilyProof = Readonly<{
    kind: 'checkpoint';
    checkpoint: unknown;
}> | Readonly<{
    kind: 'derive-and-check-frontier';
}>;
export type OperatedFacts = Readonly<{
    actorId: string | null;
    annotation: Record<string, unknown> | null;
    annotationUpdates: readonly unknown[];
    emptiedAnnotations: readonly unknown[];
    family: unknown;
    lifecycle: unknown;
    measurements: readonly unknown[];
    ranges: readonly unknown[];
    removedAnnotationIds: readonly unknown[];
    result: unknown;
    selectedRange: Record<string, unknown> | null;
}>;
export type TextRevision = Readonly<{
    structuralRevision: number;
    frontier: unknown[];
}>;
export type CanonicalTextApply = Readonly<{
    kind: 'text.apply';
    id: string;
    before: TextRevision;
    after: TextRevision;
    operation: unknown[];
    facts: OperatedFacts;
    familyProof: FamilyProof;
    wireVersion: 14;
}>;
export type CanonicalTextReplace = Readonly<{
    kind: 'text.replace';
    id: string;
    before: TextRevision;
    after: TextRevision;
    operations: readonly unknown[];
    facts: OperatedFacts;
    familyProof: FamilyProof;
    wireVersion: 14;
}>;
export type CanonicalAnnotationApplyRange = Readonly<{
    kind: 'annotation.apply-range';
    id: string;
    before: TextRevision;
    after: TextRevision;
    annotation: unknown;
    selection: unknown;
    facts: OperatedFacts;
    familyProof: FamilyProof;
    wireVersion: 14;
}>;
export type CanonicalAnnotationRemove = Readonly<{
    kind: 'annotation.remove';
    id: string;
    before: TextRevision;
    after: TextRevision;
    annotationId: string;
    facts: OperatedFacts;
    familyProof: FamilyProof;
    wireVersion: 14;
}>;
export type CanonicalAnnotationUpdate = Readonly<{
    kind: 'annotation.update';
    id: string;
    before: TextRevision;
    after: TextRevision;
    annotation: unknown;
    selection: unknown;
    historyAuthored: boolean;
    facts: OperatedFacts;
    familyProof: FamilyProof;
    wireVersion: 14;
}>;
export type CanonicalRegionEdit = Readonly<{
    kind: 'region.edit';
    id: string;
    before: TextRevision;
    after: TextRevision;
    from: number;
    to: number;
    text: RegionTextOperations;
    transitions: readonly RegionEditTransition[];
    beforeDigest: string;
    afterDigest: string;
    affectedIds: readonly string[];
    declarationFingerprint: string | null;
    witnessBefore: readonly RegionAnnotationImage[] | null;
    witnessAfter: readonly RegionAnnotationImage[] | null;
    facts: OperatedFacts;
    familyProof: FamilyProof;
    wireVersion: 16;
}>;
export type CanonicalOperatedEvent = CanonicalTextApply | CanonicalTextReplace | CanonicalAnnotationApplyRange | CanonicalAnnotationRemove | CanonicalAnnotationUpdate | CanonicalRegionEdit;
export type OperatedWireEnvelope = Readonly<{
    version: 14 | 16;
    id: string;
    before: TextRevision;
    after: TextRevision;
    operation: Record<string, unknown>;
    facts: OperatedFacts;
}>;
export declare function packOperatedFacts(data: Record<string, unknown> | {
    [key: string]: unknown;
}): OperatedFacts;
export declare function normalizeOperatedEvent(raw: unknown, context: {
    entity: string;
    field: string;
}): CanonicalOperatedEvent;
/**
 * The ONLY parser for persisted v16 `_Log.eventData` text. Uses standard
 * JSON.parse, then structural validation and a canonical byte-for-byte
 * reserialize check. Duplicate keys, noncanonical key order/encoding, trailing
 * bytes, and over-limit payloads all fail that equality check — there is no
 * separate in-process JSON scanner to keep in sync (#315).
 * Returns the same canonical boundary as `normalizeOperatedEvent`.
 */
export declare function parseStoredV16OperatedEvent(eventDataText: string, context: {
    entity: string;
    field: string;
}): CanonicalRegionEdit;
interface LegacyOperatedEventInput {
    id: string;
    before: TextRevision;
    after: TextRevision;
    operation: Record<string, unknown>;
    annotation?: unknown;
    annotationUpdates?: unknown;
    ranges?: unknown;
    measurements?: unknown;
    lifecycle?: unknown;
    result?: unknown;
    emptiedAnnotations?: unknown;
    actorId?: unknown;
    selectedRange?: unknown;
    removedAnnotationIds?: unknown;
}
export declare function constructV14OperatedEvent(data: LegacyOperatedEventInput): OperatedWireEnvelope;
/** Loose revision shape for v16 envelope before/after (TS7-safe element type). */
type LegacyTextRevision = Readonly<{
    structuralRevision: number;
    frontier: ReadonlyArray<unknown>;
}>;
/** One complete bounded closure side of a v16 witness. */
export type RegionWitnessSide = readonly RegionAnnotationImage[];
/** Emptied dispositions carried by a v16 witness. */
export type RegionWitnessEmptied = RegionPostimage['emptied'];
/**
 * The ONLY new-emission region constructor. Takes the planner's validated
 * result (postimage already proven by `assertCompleteRegionWitness`) and
 * returns the exact frozen canonical envelope plus its canonical UTF-8 JSON
 * text. The envelope's object identity is its in-process admission capability;
 * `_Log` remains the durable one-shot replay guard.
 */
export declare function constructV16RegionEvent(plan: RegionPlan, admission?: V16AdmissionIdentity): {
    event: {
        version: 16;
        id: string;
        before: LegacyTextRevision;
        after: LegacyTextRevision;
        operation: Record<string, unknown>;
        facts: OperatedFacts;
    };
    eventDataText: string;
};
/**
 * The ONLY canonical byte serializer for operated events. A v16 envelope
 * emits sorted-key canonical UTF-8 JSON under the full 2 MiB
 * event/depth/string accounting; anything else falls back to stable
 * JSON.stringify (legacy rows keep their current durable representation).
 */
export declare function serializeV16OperatedEvent(event: OperatedWireEnvelope): string;
export interface V16AdmissionIdentity {
    readonly owningScope: string;
    readonly entity: string;
    readonly field: string;
    readonly documentId: string;
    readonly actionId: string;
}
export interface V16Admission {
    readonly eventDataText: string;
    readonly identity: V16AdmissionIdentity;
}
/** Read admission for the exact constructor-owned frozen envelope. */
export declare function readV16Admission(data: unknown): V16Admission | null;
export {};
