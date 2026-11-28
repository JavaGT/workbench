import type { ContinuousTextFamily } from './annotated-text-continuous.js';
import type { StructuralEndpoint } from './annotated-text-family.js';
import type { Frontier } from './annotated-text.js';
interface PlanBefore {
    structuralRevision: number;
    frontier: Frontier;
}
interface TextPlan {
    version: 14;
    id: string;
    before: PlanBefore;
    after: {
        structuralRevision: number;
        frontier: Frontier;
    };
    operation: any;
    facts: any;
}
interface Annotation {
    id: string;
    family: string;
    empty: 'delete' | 'orphan';
    cardinality?: 'many' | 'one';
    fields?: Record<string, unknown>;
    protectedTargetIds?: readonly string[];
}
/** Declared edited-word behavior per family (Decision 0025 policy 4). */
export type EditOverlapBehavior = {
    kind: 'remove';
} | {
    kind: 'fields';
    fields: Record<string, unknown>;
};
interface AnnotationRange {
    annotationId: string;
    start: StructuralEndpoint;
    end: StructuralEndpoint;
}
type OffsetEdit = {
    kind: 'text.insert';
    at: {
        offset: number;
        affinity: 'left' | 'right';
    };
    text: string;
} | {
    kind: 'text.delete';
    from: {
        offset: number;
    };
    to: {
        offset: number;
    };
} | {
    kind: 'text.replace';
    text: string;
    from: {
        offset: number;
        affinity: 'left' | 'right';
    };
    to: {
        offset: number;
    };
};
/**
 * Edited-word overlap detection (Decision 0025 policy 4). A text edit that
 * touches a range of a family declaring `editOverlap` adjusts the owning
 * annotation: removal, or a field patch. Offsets resolve against the BEFORE
 * family — the edit's own coordinates.
 *
 * An insert counts only when strictly interior (`start < at < end`): typing
 * exactly at a word boundary must not clear the neighbors' evidence. A
 * delete/replace counts on any positive-width intersection with [from, to).
 * Fully-covered ranges are excluded — they already resolve through the
 * ordinary emptied dispositions, never twice.
 */
export declare function findEditOverlapIds({ family, annotations, ranges, edit, editOverlapByFamily }: {
    family: ContinuousTextFamily;
    annotations: Annotation[];
    ranges: AnnotationRange[];
    edit: OffsetEdit;
    editOverlapByFamily: Record<string, EditOverlapBehavior>;
}): {
    removeIds: string[];
    approximateIds: string[];
};
/**
 * Plan a document-wide text insert/delete/replace. The edit names ABSOLUTE
 * offsets; the operation applies to the whole continuous family.
 *
 * `editOverlapByFamily` carries the declared edited-word behaviors (Decision
 * 0025 policy 4): families whose overlapped annotations are removed or field-
 * patched by the edit. `annotationFields` holds the stored field records for
 * families with a `{ fields }` behavior so patches merge over current values;
 * an id missing from the map fails closed. Overlaps already emptied by the
 * edit resolve through the ordinary emptied dispositions, never twice.
 */
export declare function planTextOffsetEdit({ documentId, structureVersion, family, actor, lamport, edit, annotations, ranges, editOverlapByFamily, annotationFields }: {
    documentId: string;
    structureVersion: number;
    family: ContinuousTextFamily;
    actor: string;
    lamport: number;
    edit: OffsetEdit;
    annotations?: Annotation[];
    ranges?: AnnotationRange[];
    editOverlapByFamily?: Record<string, EditOverlapBehavior>;
    annotationFields?: ReadonlyMap<string, Record<string, unknown>>;
}): TextPlan;
/** Plan a document-range annotation.apply: one contiguous range, no blocks. */
export declare function planTextRangeApply({ documentId, structureVersion, family, annotation, from, to, ranges, actorId, cardinality, sameFamilyAnnotationIds }: {
    documentId: string;
    structureVersion: number;
    family: ContinuousTextFamily;
    annotation: Annotation;
    from: {
        offset: number;
        affinity: 'left' | 'right';
    };
    to: {
        offset: number;
        affinity: 'left' | 'right';
    };
    ranges?: AnnotationRange[];
    actorId: string;
    cardinality?: 'many' | 'one';
    sameFamilyAnnotationIds?: Set<string> | null;
}): TextPlan;
/** Plan a document-range annotation.remove. */
export declare function planAnnotationRemove({ documentId, structureVersion, family, annotationId, annotations, ranges }: {
    documentId: string;
    structureVersion: number;
    family: ContinuousTextFamily;
    annotationId: string;
    annotations: Annotation[];
    ranges: AnnotationRange[];
}): TextPlan;
/**
 * Plan the semantic atomic annotation.update (#174): new fields (and optionally
 * a moved range) on an EXISTING annotation, committed as ONE history step.
 *
 * Range unchanged → every existing endpoint object passes through VERBATIM, so
 * the stored basis anchors (decision 0023) survive untouched. Range changed →
 * mirrors planTextRangeApply: offsets resolve on the current frontier and an
 * exclusive 'one'-cardinality family trims overlapped same-family ranges.
 */
export declare function planAnnotationUpdate({ documentId, structureVersion, family, target, fields, annotations, ranges, actorId, cardinality, sameFamilyAnnotationIds, selection }: {
    documentId: string;
    structureVersion: number;
    family: ContinuousTextFamily;
    /** The stored annotation being updated ({ id, family, empty }); identity is immutable. */
    target: Annotation & {
        fields?: Record<string, unknown>;
        protectedTargetIds?: readonly string[];
    };
    /** The complete new field record (every declared field). */
    fields: Record<string, unknown>;
    annotations: Annotation[];
    ranges: AnnotationRange[];
    actorId: string;
    cardinality?: 'many' | 'one';
    sameFamilyAnnotationIds?: Set<string> | null;
    selection?: {
        startOffset: number;
        startAffinity: 'left' | 'right';
        endOffset: number;
        endAffinity: 'left' | 'right';
    } | null;
}): TextPlan;
/**
 * Plan an annotation-aware paste as one text event. The copied annotation is
 * deliberately supplied with a caller-minted fresh id by admission; this
 * planner only anchors that new identity to the inserted scalars. Existing
 * overlap policy effects are inherited from the ordinary insert planner, so a
 * paste cannot create a second text-edit authority.
 */
export declare function planAnnotationPaste({ documentId, structureVersion, family, actor, lamport, text, at, annotation, annotations, ranges, editOverlapByFamily, annotationFields, actorId, }: {
    documentId: string;
    structureVersion: number;
    family: ContinuousTextFamily;
    actor: string;
    lamport: number;
    text: string;
    at: {
        offset: number;
        affinity: 'left' | 'right';
    };
    annotation: Annotation & {
        orphan?: {
            savedQuote: string;
            lastRange: number[] | null;
        } | null;
    };
    annotations?: Array<Annotation & {
        orphan?: {
            savedQuote: string;
            lastRange: number[] | null;
        } | null;
    }>;
    ranges?: AnnotationRange[];
    editOverlapByFamily?: Record<string, EditOverlapBehavior>;
    annotationFields?: ReadonlyMap<string, Record<string, unknown>>;
    actorId: string;
}): TextPlan;
export {};
