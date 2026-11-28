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
 * returns the frozen canonical envelope plus its canonical UTF-8 JSON text.
 * The text is what `_Log` must store verbatim — appendEvents never re-stringifies
 * a branded v16 event.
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
    /** Single-use admission capability for the pipeline-copied append path. */
    capability: {
        nonce: string;
    };
};
/**
 * The ONLY canonical byte serializer for operated events. For a branded v16
 * envelope it emits sorted-key canonical UTF-8 JSON under the full 2 MiB
 * event/depth/string accounting; anything else falls back to stable
 * JSON.stringify (legacy rows keep their current durable representation).
 */
export declare function serializeV16OperatedEvent(event: OperatedWireEnvelope): string;
export interface V16AdmissionIdentity {
    owningScope: string;
    entity: string;
    field: string;
    documentId: string;
    actionId: string;
}
/**
 * Read the brand off an appended event's data. Returns null unless `data` is
 * exactly the constructor's frozen return carrying a valid stamp. (Exported
 * for the committed-log append authority only.)
 */
export declare function readV16Brand(data: unknown): {
    eventDataText: string;
    nonce: string;
} | null;
/**
 * The deterministic single-use admission token: binds owning scope, entity,
 * field, document, exact canonical bytes, and the canonical action/append id.
 * Two distinct actions with identical bytes derive distinct nonces; any change
 * to the binding or the bytes changes the nonce and fails verification.
 */
export declare function v16AdmissionNonce(identity: V16AdmissionIdentity, canonicalText: string): string;
/**
 * The bytes digest recorded with a nonce claim — binds the capability to the
 * exact canonical envelope. Exported for committed-log's durable claim row.
 */
export declare function v16CapabilityBytesDigest(canonicalText: string): string;
export {};
