export type OpId = readonly [actor: string, counter: number];
export type Frontier = readonly OpId[];
export type Anchor = readonly ['root'] | readonly ['element', readonly [op: OpId, ordinal: number]];
export type StructuralPoint = readonly ['point', Anchor, 'left' | 'right'];
export type DeleteSpan = readonly [op: OpId, first: number, count: number];
export type TextOpBody = readonly ['insert', Anchor, string] | readonly ['delete', readonly DeleteSpan[]];
export type TextOp = readonly ['workbench.text', 1, OpId, number, Frontier, TextOpBody];
export interface TextElement {
    op: OpId;
    ordinal: number;
    scalar: string;
    parent: string;
    lamport: number;
    deletedBy: string[];
}
export interface TextRegistryEntry {
    digest: string;
    op: TextOp;
}
export interface TextState {
    version: 1;
    frontier: Frontier;
    elements: Record<string, TextElement>;
    operations: Record<string, TextRegistryEntry>;
    pending: Record<string, TextRegistryEntry>;
    maxPending: number;
    rebootstrapRequired: boolean;
}
export interface CompactTextCheckpoint {
    version: 2;
    frontier: Frontier;
    operations: Record<string, TextRegistryEntry>;
    pending: Record<string, TextRegistryEntry>;
    maxPending: number;
    rebootstrapRequired: boolean;
}
export interface InsertRun {
    readonly op: OpId;
    readonly opKey: string;
    readonly lamport: number;
    readonly parentKey: string;
    readonly text: string;
    readonly scalarCount: number;
    readonly isBmp: boolean;
    utf16Starts?: Uint32Array;
}
export interface RgaPiece {
    readonly op: OpId;
    readonly opKey: string;
    readonly lamport: number;
    readonly parentKey: string;
    readonly startOrdinal: number;
    readonly length: number;
    readonly deleted: boolean;
    readonly text: string;
    readonly isBmp: boolean;
    readonly run: InsertRun;
}
interface TextStateOptions {
    maxPending?: number;
}
export declare function assertWellFormedText(text: string): string;
export declare function ensureRunUtf16Starts(run: InsertRun): Uint32Array;
export declare function scalarCount(text: string): number;
export declare function assertUtf16Offset(text: string, offset: number): number;
export declare function assertUtf16Range(text: string, start: number, end: number): [number, number];
export declare function assertOpId(value: unknown): OpId;
export declare function compareOpId(left: OpId, right: OpId): number;
/**
 * Compare two operation IDs that were already validated at their trust boundary
 * (admission / checkpoint). Used by hot full-document traversal sorts so they
 * do not re-run assertOpId -> assertClosedArray + assertActor regex for every
 * comparison, which is the dominant per-keystroke cost in large transcripts.
 */
export declare function compareOpIdValidated(left: OpId, right: OpId): number;
export declare function assertFrontier(value: unknown): Frontier;
export declare function frontierCounter(frontier: Frontier, actor: string): number;
export declare function frontierDominates(left: Frontier, right: Frontier): boolean;
/** Like frontierDominates, for frontiers already validated at their boundary. */
export declare function frontierDominatesValidated(left: Frontier, right: Frontier): boolean;
export declare function assertAnchor(value: unknown): Anchor;
export declare function compareInsertOrder(left: TextOp, right: TextOp): number;
export declare function assertTextOp(value: unknown): TextOp;
export declare function canonicalTextOp(value: unknown): TextOp;
export declare function assertStructuralPoint(value: unknown): StructuralPoint;
export declare function createTextState(options?: TextStateOptions): TextState;
/** O(1) max element Lamport clock for a validated TextState (avoids O(chars) scans). */
export declare function textStateMaxLamport(state: TextState): number;
/** O(1) total element count (live + tombstones) for a validated TextState. */
export declare function textStateElementCount(state: TextState): number;
/** O(1) membership check for an element key without materializing `state.elements`. */
export declare function hasTextElement(state: TextState, key: string): boolean;
/** O(1) liveness check for an element key without materializing `state.elements`. */
export declare function isTextElementLive(state: TextState, key: string): boolean;
export declare function restoreTextCheckpoint(checkpoint: unknown): TextState;
export declare function textCheckpoint(state: TextState): TextState;
/**
 * Durable checkpoint form. Element topology and tombstones are deterministic
 * reducer output, so persisting them beside the operation registry duplicates
 * almost the entire document on every edit. Version 2 stores only the causal
 * operation registry plus its integrity frontier; restore derives the exact
 * same v1 in-memory state and continues accepting historical v1 checkpoints.
 */
export declare function compactTextCheckpoint(state: TextState): CompactTextCheckpoint;
/**
 * Run/piece-aware RGA DFS traversal derived directly from RunState.
 * Splitting each insert run at external child anchors and delete interval
 * boundaries produces a piece sequence strictly isomorphic to scalar-by-scalar
 * RGA traversal in O(pieces log pieces) instead of O(chars).
 */
export declare function buildRgaPieces(state: TextState): RgaPiece[];
export declare function materializeText(state: TextState): string;
export declare function applyTextOp(current: TextState, value: unknown): TextState;
export {};
