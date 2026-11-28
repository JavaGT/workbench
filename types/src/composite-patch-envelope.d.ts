export type SnapshotPath = readonly string[];
export type CompositeCursorV1 = Readonly<{
    anchor: number;
    composite: number;
}>;
export type SnapshotPatchOperationV1 = {
    readonly op: 'replace-fields';
    readonly path: SnapshotPath;
    readonly value: Readonly<Record<string, unknown>>;
} | {
    readonly op: 'put-keyed';
    readonly path: SnapshotPath;
    readonly id: string;
    readonly value: Readonly<Record<string, unknown>>;
} | {
    readonly op: 'remove-keyed';
    readonly path: SnapshotPath;
    readonly id: string;
} | {
    readonly op: 'replace-many';
    readonly path: SnapshotPath;
    readonly value: readonly Readonly<Record<string, unknown>>[];
} | {
    readonly op: 'replace-one';
    readonly path: SnapshotPath;
    readonly value: Readonly<Record<string, unknown>> | null;
} | {
    readonly op: 'replace-value';
    readonly path: SnapshotPath;
    readonly value: unknown;
};
export interface CompositePatchEnvelopeV1 {
    readonly type: 'snapshot-patch';
    readonly protocol: 'snapshot-patch/v1';
    readonly declaration: string;
    readonly from: CompositeCursorV1;
    readonly to: CompositeCursorV1;
    readonly seqSpan: readonly [CompositeCursorV1, CompositeCursorV1];
    readonly actionIds?: readonly string[];
    /**
     * Action ids whose committed effect was ROUTED but provably INVISIBLE to
     * this declaration/recipient (empty-patch dispositions — cross-exam 6).
     * Only these may settle optimistic state on an otherwise empty patch; an
     * action absent from both `actionIds` and `routedInvisibleActionIds` never
     * settles from a patch round-trip alone.
     */
    readonly routedInvisibleActionIds?: readonly string[];
    readonly operations: readonly SnapshotPatchOperationV1[];
    readonly projectionToken: string;
}
/**
 * Strict structural validation of one candidate envelope. Returns the typed
 * envelope or null — callers treat null as snapshot recovery, never as a
 * partial application (#122 design §9).
 */
export declare function validateCompositePatchEnvelope(candidate: unknown): CompositePatchEnvelopeV1 | null;
/** Deep structural equality of two composite cursors. */
export declare function cursorEquals(left: CompositeCursorV1, right: CompositeCursorV1): boolean;
