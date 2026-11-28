import type { AnnotatedTextAnnotationActionValues, AnnotatedTextAnnotationEntityActionHandle, AnnotatedTextAnnotationEntityRemoveActionHandle, AnnotatedTextFieldHandle } from './annotated-text-field-contracts.js';
import type { LiveDeliveryDispatchResult, LiveDeliveryHistorySession, LiveDeliverySession, LiveRetryReason } from './client-delivery.js';
import type { OnCaret } from './client-live-channel.js';
import type { ScopeDispatchResult } from './client-scope-store.js';
import type { AnyWorkbenchEntity } from './core-contracts.js';
interface AnnotatedTextStructuralEndpoint {
    readonly point: readonly ['point', readonly ['root'] | readonly ['element', readonly [readonly [string, number], number]], 'left' | 'right'];
    readonly basisFrontier: readonly (readonly [string, number])[];
}
type AnnotatedTextRange = {
    readonly annotationId: string;
    readonly start: number;
    readonly end: number;
} | {
    readonly annotationId: string;
    readonly start: AnnotatedTextStructuralEndpoint;
    readonly end: AnnotatedTextStructuralEndpoint;
};
interface AnnotatedTextRedactionMarker {
    readonly start: number;
    readonly end: number;
    readonly placeholder: string;
}
/** An annotation on the continuous document (issue #33). Its character extent
 * lives in `AnnotatedTextDocument.ranges`; `owner` is disclosed only to the
 * owning recipient. */
export interface AnnotatedTextAnnotation {
    readonly id: string;
    readonly family: string;
    readonly fields: Readonly<Record<string, unknown>>;
    readonly owner?: string;
}
/** An orphaned annotation: its range was emptied and the server preserved the
 * annotation under its saved quote instead of deleting it. */
export interface AnnotatedTextOrphan {
    readonly id: string;
    readonly family: string;
    readonly fields: Readonly<Record<string, unknown>>;
    readonly savedQuote: string;
    readonly owner?: string;
}
/** A measurement on the continuous document. `formatVersion` and `payload`
 * are validated by the field's declared measurement extension. */
export interface AnnotatedTextMeasurement {
    readonly id: string;
    readonly family: string;
    readonly formatVersion: number;
    readonly payload: unknown;
}
/**
 * The blockless recipient document (issue #33): ONE continuous `text` with
 * document-absolute UTF-16 annotation `ranges`. Read `text`, `ranges`,
 * `annotations`, `measurements`, `capabilities`, `orphans`, and `redactions`
 * directly.
 */
export interface AnnotatedTextDocument {
    readonly kind: 'workbench.annotatedText.recipient';
    readonly version: 1 | 2 | 3;
    readonly text: string;
    readonly ranges: readonly AnnotatedTextRange[];
    readonly annotations: readonly AnnotatedTextAnnotation[];
    readonly orphans?: readonly AnnotatedTextOrphan[];
    readonly measurements?: readonly AnnotatedTextMeasurement[];
    readonly capabilities: readonly string[] | null;
    readonly capabilityHints?: readonly string[];
    readonly restricted?: boolean;
    readonly redactions?: readonly AnnotatedTextRedactionMarker[];
}
export declare function materializeAnnotatedTextSnapshot(snapshot: Record<string, unknown>, declaration: AnnotatedTextFieldHandle, options?: {
    readonly binding?: unknown;
    readonly family?: unknown;
    readonly consume?: boolean;
}): AnnotatedTextDocument;
/** Project a historical-basis endpoint to an absolute UTF-16 offset. */
export declare function projectEndpointToOffset(family: unknown, endpoint: unknown): number;
/** A document-absolute UTF-16 position in the one continuous text. */
export interface AnnotatedTextPosition {
    readonly offset: number;
    readonly affinity: 'left' | 'right';
}
export interface AnnotatedTextAuthoringContext {
    readonly entity: AnyWorkbenchEntity;
    readonly field: AnnotatedTextFieldHandle;
    readonly documentId: string;
    /** Optional recipient override included in server authoring requests. */
    readonly viewAs?: string;
}
export interface AnnotatedTextHttpSessionConfig {
    readonly baseUrl: string;
    readonly context: AnnotatedTextAuthoringContext;
    readonly historySession: string;
    readonly fetchImpl?: typeof globalThis.fetch;
    readonly eventSourceFactory?: (url: string, options: EventSourceInit) => EventSource;
    readonly createActionId?: () => string;
    readonly onRecoveryDelayed?: (delayed: boolean) => void;
    /** Opt-in fold timing hook: called after each client-side fold with its applied duration in ms. */
    readonly onFoldApplied?: (fold: unknown, elapsedMs: number) => void;
    /** Idle window used to coalesce contiguous inserts; defaults to 75ms. Set to 0 to disable. */
    readonly typingBurstIdleMs?: number;
    /** Maximum age of a continuously active typing burst; defaults to 150ms. */
    readonly typingBurstMaxMs?: number;
    /** Opt in to volatile collaborator carets over the document WebSocket. */
    readonly carets?: {
        readonly wsBaseUrl: string;
        readonly socketFactory?: (url: string) => WebSocket;
    };
}
/** A client-side position into the document's single continuous text frame:
 * absolute UTF-16 offset plus placeholder-edge affinity. The session stamps
 * its own position token server-side. */
export interface AnnotatedTextEditPosition {
    readonly offset: number;
    readonly affinity: 'left' | 'right';
}
export interface AnnotatedTextHttpSession {
    readonly document: AnnotatedTextDocument | null;
    readonly family: unknown;
    readonly history: LiveDeliveryHistorySession;
    /** Number of optimistic document operations not yet reconciled by ingest. */
    pendingCount(): number;
    readonly status: LiveDeliverySession<AnnotatedTextDocument>['status'];
    /** Forwarded from the live-delivery session: why authoring recovery is held back (#252). */
    readonly recoveryReason: LiveRetryReason | null;
    readonly ready: Promise<void>;
    insert(input: {
        readonly mutationId?: string;
        readonly at: AnnotatedTextEditPosition;
        readonly text: string;
    }): Promise<LiveDeliveryDispatchResult>;
    delete(input: {
        readonly mutationId?: string;
        readonly from: AnnotatedTextEditPosition;
        readonly to: AnnotatedTextEditPosition;
    }): Promise<LiveDeliveryDispatchResult>;
    /**
     * Annotation-aware paste: inserts `text` at `at` and anchors one fresh
     * server-minted annotation of `annotation.family` (with `fields`) over the
     * inserted run, in ONE operated event and ONE undo step. Protection edges
     * are never copied. The annotation id arrives on the confirmed echo.
     */
    paste(input: {
        readonly mutationId?: string;
        readonly at: AnnotatedTextEditPosition;
        readonly text: string;
        readonly annotation: {
            readonly family: string;
            readonly fields?: Readonly<Record<string, unknown>>;
        };
    }): Promise<LiveDeliveryDispatchResult>;
    replace(input: {
        readonly mutationId?: string;
        readonly from: AnnotatedTextEditPosition;
        readonly to: AnnotatedTextEditPosition;
        readonly text: string;
    }): Promise<LiveDeliveryDispatchResult | null>;
    applyAnnotation(input: {
        readonly mutationId: string;
        readonly annotation: {
            readonly id: string;
            readonly family: string;
            readonly fields: Readonly<Record<string, unknown>>;
            readonly protectedTargetIds?: readonly string[];
        };
        readonly from: AnnotatedTextEditPosition;
        readonly to: AnnotatedTextEditPosition;
    }): Promise<ScopeDispatchResult>;
    applyAnnotationAction<Action extends AnnotatedTextAnnotationEntityActionHandle>(actionHandle: Action, input: {
        readonly mutationId: string;
        readonly from: AnnotatedTextEditPosition;
        readonly to: AnnotatedTextEditPosition;
        readonly values: AnnotatedTextAnnotationActionValues<Action>;
    }): Promise<ScopeDispatchResult>;
    /** Removes an annotation-owned related entity row and its anchor annotation in ONE settlement. `expected` is the declared stale column's opaque version token. */
    removeAnnotationEntity<Action extends AnnotatedTextAnnotationEntityRemoveActionHandle>(actionHandle: Action, input: {
        readonly mutationId: string;
        readonly annotationId: string;
        readonly relatedId: string;
        readonly expected: string;
    }): Promise<ScopeDispatchResult>;
    removeAnnotation(input: {
        readonly mutationId: string;
        readonly annotationId: string;
    }): Promise<ScopeDispatchResult>;
    publishCaret?(input: {
        readonly offset: number;
    }): boolean;
    clearCaret?(): boolean;
    onCaret?(listener: OnCaret): () => void;
    reconnect(): Promise<void>;
    recoverFromUnresolvableRange(): void;
    /** Each accepted projection publication supplies a fresh immutable document identity; duplicate delivery produces no publication; family and document are installed atomically. */
    subscribe(listener: (document: AnnotatedTextDocument | null) => void): () => void;
    close(): void;
}
export declare function createAnnotatedTextHttpSession(config: AnnotatedTextHttpSessionConfig): AnnotatedTextHttpSession;
export interface AnnotatedTextEditorBinding {
    focus(): void;
    getSelection(): AnnotatedTextEditorSelection | null;
    setAnnotationHighlight(annotationId: string, active: boolean): void;
    selectAnnotation(annotationId: string): void;
    close(): void;
}
export interface AnnotatedTextEditorPosition {
    readonly offset: number;
    readonly affinity: 'left' | 'right';
}
export interface AnnotatedTextEditorSelection {
    readonly from: AnnotatedTextEditorPosition;
    readonly to: AnnotatedTextEditorPosition;
}
export declare function bindAnnotatedTextEditor(config: {
    readonly element: HTMLElement;
    readonly session: AnnotatedTextHttpSession;
    readonly onError?: (error: unknown) => void;
}): AnnotatedTextEditorBinding;
export {};
