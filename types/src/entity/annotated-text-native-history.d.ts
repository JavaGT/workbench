import { type Anchor, type OpId } from '../annotated-text.js';
import { type AnnotationDeclarationShape, type DeleteFact, type StoredAnnotationImage } from '../annotated-text-delete-history.js';
import { type ContinuousTextFamily } from '../annotated-text-continuous.js';
import type { RegionEditTransition } from '../annotated-text-region-descriptor.js';
export declare const NATIVE_TEXT_HISTORY_VERSION = 1;
export declare const NATIVE_TEXT_HISTORY_KIND = "annotated-text.native-text-history";
export declare const NATIVE_COMPENSATION_VERSION = 1;
export declare const NATIVE_COMPENSATION_KIND = "annotated-text.native-compensation";
export interface NativeTextInsertContribution {
    readonly kind: 'text.insert';
    readonly opId: OpId;
    readonly anchor: Anchor;
    readonly text: string;
    readonly scalarCount: number;
}
export interface NativeTextHistoryFact {
    readonly version: typeof NATIVE_TEXT_HISTORY_VERSION;
    readonly kind: typeof NATIVE_TEXT_HISTORY_KIND;
    readonly documentId: string;
    readonly editKind: 'text.delete' | 'text.replace';
    readonly from: number;
    readonly to: number;
    readonly deleteFact: DeleteFact;
    readonly insertContribution?: NativeTextInsertContribution;
    readonly beforeTransitions: readonly RegionEditTransition[];
    readonly afterTransitions: readonly RegionEditTransition[];
    readonly unsupportedOverlap?: boolean;
}
export interface NativeCompensationFact {
    readonly version: typeof NATIVE_COMPENSATION_VERSION;
    readonly kind: typeof NATIVE_COMPENSATION_KIND;
    readonly documentId: string;
    readonly linkage: Readonly<{
        rootActionId: string;
        targetActionId: string;
        direction: 'undo' | 'redo';
        outcome: 'applied' | 'noop';
    }>;
    /** Why a whole move no-op'd; null exactly when the compensation applied. */
    readonly noop: Readonly<{
        code: string;
        reason: string;
    }> | null;
    readonly origin: NativeTextHistoryFact;
}
export declare function nativeBeforeTransitions(deleteFact: DeleteFact): readonly RegionEditTransition[];
export declare function captureNativeDeleteReplaceHistory({ documentId, editKind, data, beforeFamily, beforeImages, declarations, }: {
    documentId: string;
    editKind: 'text.delete' | 'text.replace';
    data: Record<string, unknown>;
    beforeFamily: ContinuousTextFamily;
    beforeImages: readonly StoredAnnotationImage[];
    declarations: Iterable<AnnotationDeclarationShape>;
}): NativeTextHistoryFact;
export declare function parseNativeTextInsertContribution(value: unknown): NativeTextInsertContribution;
export declare function parseNativeTextHistoryFact(value: unknown): NativeTextHistoryFact;
export declare function parseNativeCompensationFact(value: unknown): NativeCompensationFact;
export declare function isNativeTextHistoryFact(value: unknown): value is NativeTextHistoryFact;
export declare function isNativeCompensationFact(value: unknown): value is NativeCompensationFact;
