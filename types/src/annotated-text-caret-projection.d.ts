type CaretProjection = {
    readonly kind: 'edge';
    readonly presence: string;
    readonly edge: 'start';
} | {
    readonly kind: 'caret';
    readonly presence: string;
    readonly offset: number;
} | {
    readonly kind: 'selection';
    readonly presence: string;
    readonly from: number;
    readonly to: number;
};
interface CanonicalAnnotation {
    id: string;
    family: string;
    fields: Record<string, any>;
    owner?: string;
    protectedTargetIds?: string[];
}
interface CanonicalRange {
    annotationId: string;
    start: number;
    end: number;
}
interface CanonicalMeasurement {
    id: string;
    family: string;
    formatVersion: number;
    payload: any;
}
interface CanonicalOrphan {
    id: string;
    family: string;
    fields: Record<string, any>;
    savedQuote: string;
    savedRange: [number, number];
    owner?: string;
}
interface CanonicalAnnotatedText {
    kind: string;
    version: number;
    text: string;
    annotations: CanonicalAnnotation[];
    ranges: CanonicalRange[];
    measurements: CanonicalMeasurement[];
    capabilityHints: string[];
    orphans?: CanonicalOrphan[];
}
interface ProtectorDecisions {
    version: number;
    protectors: Array<{
        protectorId: string;
        outcome: string;
    }>;
    capabilityHints: string[];
}
export declare function projectAnnotatedTextCaretForRecipient(canonical: CanonicalAnnotatedText, descriptor: any, decisions: ProtectorDecisions, caret: {
    offset: number;
    selection?: {
        from: number;
        to: number;
    };
}, presence: string): CaretProjection;
export {};
