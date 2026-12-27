// Optional annotated-text subpath entry.
//
// TYPE AUTHORITY: the blockless continuous annotated-text model. See
//   src/annotated-text-continuous.ts           one RGA text stream per document,
//                                              absolute UTF-16 offsets, annotations
//                                              as character ranges resolved to
//                                              structural endpoints (issue #33)
//   src/annotated-text-recipient-projection.ts canonical -> recipient projection
// The canonical document is {kind:'workbench.annotatedText.canonical', version:1,
// text, annotations, ranges, measurements, capabilityHints, orphans?}; the
// recipient projection is {kind:'workbench.annotatedText.recipient', version:3
// (fully-visible, anchored ranges) or version:1 (redacted/restricted, offset
// ranges), text, ranges, annotations, measurements, capabilityHints}. Version
// map and deprecation policy: docs/annotated-text.md (`Version map and
// deprecations`); only the legacy unified `AnnotatedTextRecipientDocument`
// name below is `@deprecated`.

export { ValidationError } from './index.js';

// Registry/snapshot values live in this package's runtime (annotated-text-field
// and annotated-text-snapshot modules); core staged types no longer promise
// them, so declare them here like the field builders below.
export function registerAnnotatedTextContract(contractName: string, contract: { readonly kind: 'measurement' | 'measurement-query' | 'event'; readonly [key: string]: unknown }): void;
export function registerAnnotatedTextStructuralExtension(extensionName: string, spec: AnnotatedTextStructuralExtensionSpec): void;
export function readAnnotatedTextForRecipient(input: {
  readonly app: WorkbenchApp;
  readonly entity: AnyWorkbenchEntity;
  readonly field: AnnotatedTextFieldHandle;
  readonly documentId: string;
  readonly expectedOwningScope: AnnotatedTextExpectedOwningScope;
  readonly principal: Principal;
}): Promise<AnnotatedTextRecipientReadResult>;
export function exportAnnotatedText(input: {
  readonly app: WorkbenchApp;
  readonly entity: AnyWorkbenchEntity;
  readonly field: AnnotatedTextFieldHandle;
  readonly documentId: string;
  readonly expectedOwningScope: AnnotatedTextExpectedOwningScope;
  readonly principal: Principal;
}): Promise<AnnotatedTextCanonicalDocument>;

export type {
  AnnotatedTextOptions,
  AnnotatedTextAnnotationDescriptor,
  AnnotatedTextShowThrough,
  AnnotatedTextProtectingAnnotationDescriptor,
  AnnotatedTextMeasurementDescriptor,
  AnnotatedTextActionDescriptor,
  AnnotatedTextAnnotationEntityActionDescriptor,
  AnnotatedTextAnnotationEntityActionHandle,
  AnnotatedTextAnnotationEntityRemoveContext,
  AnnotatedTextAnnotationEntityRemoveActionDescriptor,
  AnnotatedTextAnnotationEntityRemoveActionHandle,
  AnnotatedTextCompiledActionHandle,
  AnnotatedTextActionHandles,
  AnnotatedTextAnnotationActionValues,
  AnnotatedTextAnnotationHandle,
  AnnotatedTextMeasurementHandle,
  AnnotatedTextCapabilityHandle,
  AnnotatedTextFieldHandle,
  AnnotatedTextMeasurementValidationInput,
  AnnotatedTextMeasurementRecipientInput,
  AnnotatedTextMeasurementRecipientRecord,
  AnnotatedTextMeasurementRecipientSource,
  AnnotatedTextMeasurementRecipientRedaction,
  AnnotatedTextStructuralExtensionSpec,
  AnnotatedTextAuthoringBinding,
  AnnotatedTextOperationCommand,
  AnnotatedTextOperationEdit,
  AnnotatedTextOperationPayload,
  AnnotatedTextActionAnnotation,
  AnnotatedTextActionRequest,
  AnnotatedTextCanonicalDocument,
  AnnotatedTextDocumentRange,
  AnnotatedTextRecipientRange,
  AnnotatedTextStructuralEndpoint,
  AnnotatedTextOrphan,
  AnnotatedTextMeasurement,
  AnnotatedTextRecipientRedaction,
  AnnotatedTextRecipientWireDocument,
  AnnotatedTextRecipientWireV1Document,
  AnnotatedTextRecipientWireV2Document,
  AnnotatedTextRecipientWireV3Document,
  AnnotatedTextRecipientCompactRange,
  AnnotatedTextStructuralPoint,
  AnnotatedTextFrontier,
  AnnotatedTextRecipientMaterializedDocument,
  AnnotatedTextRecipientDocument,
  AnnotatedTextExpectedOwningScope,
  AnnotatedTextRecipientReadResult,
  AnnotatedTextCreateInput,
  AnnotatedTextCreateSourceMeasurement,
  AnnotatedTextRegionRelativeRange,
  AnnotatedTextRegionEditTransition,
  AnnotatedTextRegionEditDescriptor,
  AnnotatedTextRegionBuildInput,
  AnnotatedTextOperationRegion,
  AnnotatedTextOperationHandle,
  AnnotatedTextErrorCode,
  ValidationFailureDetails,
} from './index.js';

export function parseRegionEditDescriptor(raw: unknown): AnnotatedTextRegionEditDescriptor;
export function isRegionEditDescriptor(value: unknown): value is AnnotatedTextRegionEditDescriptor;

// ---------------------------------------------------------------------------
// createAnnotatedTextHttpSession — document-bound typed authoring
// ---------------------------------------------------------------------------

/** A document-absolute UTF-16 position in the one continuous text. */
export interface AnnotatedTextPosition {
  readonly positionToken: string;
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

/**
 * Name-only authoring context for browser bundles that cannot import the
 * server-side entity/field handles. The session builds the same minimal
 * stand-ins hosts previously hand-built and cast through `as never`.
 */
export interface AnnotatedTextNamedContext {
  readonly entityName: string;
  readonly fieldName: string;
  readonly documentId: string;
  /** Annotation family names declared on the field (e.g. `speech`). */
  readonly annotationFamilies?: readonly string[];
  /** Measurement names declared on the field (e.g. `words`). */
  readonly measurements?: readonly string[];
  /** Optional recipient override included in server authoring requests. */
  readonly viewAs?: string;
}

export interface AnnotatedTextHttpSessionConfig {
  readonly baseUrl: string;
  readonly context: AnnotatedTextAuthoringContext | AnnotatedTextNamedContext;
  /** Defaults to a generated per-session id when omitted. */
  readonly historySession?: string;
  /** Only used by `openAnnotatedTextHttpSession`: reject (and close) when `ready` does not settle within this many milliseconds. */
  readonly readyTimeoutMs?: number;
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
  insert(input: { readonly mutationId?: string; readonly at: AnnotatedTextEditPosition; readonly text: string }): Promise<LiveDeliveryDispatchResult>;
  delete(input: { readonly mutationId?: string; readonly from: AnnotatedTextEditPosition; readonly to: AnnotatedTextEditPosition }): Promise<LiveDeliveryDispatchResult>;
  /**
   * Annotation-aware paste: inserts `text` at `at` and anchors one fresh
   * server-minted annotation of `annotation.family` (with `fields`) over the
   * inserted run, in ONE operated event and ONE undo step. Protection edges
   * are never copied. The annotation id arrives on the confirmed echo.
   */
  paste(input: { readonly mutationId?: string; readonly at: AnnotatedTextEditPosition; readonly text: string; readonly annotation: { readonly family: string; readonly fields?: Readonly<Record<string, unknown>> } }): Promise<LiveDeliveryDispatchResult>;
  replace(input: { readonly mutationId?: string; readonly from: AnnotatedTextEditPosition; readonly to: AnnotatedTextEditPosition; readonly text: string }): Promise<LiveDeliveryDispatchResult | null>;
  applyAnnotation(input: { readonly mutationId: string; readonly annotation: { readonly id: string; readonly family: string; readonly fields: Readonly<Record<string, unknown>>; readonly protectedTargetIds?: readonly string[] }; readonly from: AnnotatedTextEditPosition; readonly to: AnnotatedTextEditPosition }): Promise<ScopeDispatchResult>;
  applyAnnotationAction<Action extends AnnotatedTextAnnotationEntityActionHandle>(actionHandle: Action, input: { readonly mutationId: string; readonly from: AnnotatedTextEditPosition; readonly to: AnnotatedTextEditPosition; readonly values: AnnotatedTextAnnotationActionValues<Action> }): Promise<ScopeDispatchResult>;
  /** Removes an annotation-owned related entity row and its anchor annotation in ONE settlement. `expected` is the declared stale column's opaque version token. */
  removeAnnotationEntity<Action extends AnnotatedTextAnnotationEntityRemoveActionHandle>(actionHandle: Action, input: { readonly mutationId: string; readonly annotationId: string; readonly relatedId: string; readonly expected: string }): Promise<ScopeDispatchResult>;
  removeAnnotation(input: { readonly mutationId: string; readonly annotationId: string }): Promise<ScopeDispatchResult>;
  publishCaret?(input: { readonly offset: number }): boolean;
  clearCaret?(): boolean;
  onCaret?(listener: OnCaret): () => void;
  reconnect(): Promise<void>;
  recoverFromUnresolvableRange(): void;
  /** Each accepted projection publication supplies a fresh immutable document identity; duplicate delivery produces no publication; family and document are installed atomically. */
  subscribe(listener: (document: AnnotatedTextDocument | null) => void): () => void;
  close(): void;
}

export function createAnnotatedTextHttpSession(config: AnnotatedTextHttpSessionConfig): AnnotatedTextHttpSession;

/**
 * Create a session and await its first snapshot, optionally bounded by
 * `readyTimeoutMs` (on timeout the session is closed and the promise
 * rejects). Hosts previously hand-rolled this race at every call site.
 */
export function openAnnotatedTextHttpSession(config: AnnotatedTextHttpSessionConfig): Promise<AnnotatedTextHttpSession>;

/**
 * Project ranges in a recipient document to document-absolute UTF-16
 * offsets with their sliced text, in document order: one annotation
 * family's ranges, or every range when `annotationFamily` is omitted.
 * Numeric endpoints pass through; endpoint endpoints resolve through
 * `projectEndpointToOffset` against the session family.
 */
export function projectDocumentRanges(
  document: AnnotatedTextDocument | null,
  family: unknown,
  annotationFamily?: string,
): ReadonlyArray<{ readonly annotationId: string; readonly start: number; readonly end: number; readonly text: string }>;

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

export function bindAnnotatedTextEditor(config: {
  readonly element: HTMLElement;
  readonly session: AnnotatedTextHttpSession;
  readonly onError?: (error: unknown) => void;
}): AnnotatedTextEditorBinding;

import type { AnnotatedTextRange, AnnotatedTextRedactionMarker } from './annotated-text-coords.js';

import type {
  AnnotatedTextActionContext,
  AnnotatedTextActionDescriptor,
  AnnotatedTextActionRequest,
  AnnotatedTextAnnotationDescriptor,
  AnnotatedTextAnnotationEntityActionDescriptor,
  AnnotatedTextAnnotationEntityRemoveActionDescriptor,
  AnnotatedTextAnnotationEntityRemoveContext,
  AnnotatedTextCreateInput,
  AnnotatedTextDeclaredActionDescriptor,
  AnnotatedTextDomainActionHandle,
  AnnotatedTextMeasurementDescriptor,
  AnnotatedTextOperationCommand,
  AnnotatedTextOperationHandle,
  AnnotatedTextOperationPayload,
  AnnotatedTextOptions,
  AnnotatedTextProtectingAnnotationDescriptor,
  AnnotatedTextShowThrough,
  Capability,
  FieldDescriptor,
  FieldMode,
  WorkbenchEntity,
  AnnotatedTextAnnotationActionValues,
  AnnotatedTextAnnotationEntityActionHandle,
  AnnotatedTextAnnotationEntityRemoveActionHandle,
  AnnotatedTextFieldHandle,
  AnnotatedTextMeasurement,
  AnnotatedTextOrphan,
  AnyWorkbenchEntity,
  WorkbenchApp,
  Principal,
  AnnotatedTextExpectedOwningScope,
  AnnotatedTextRecipientReadResult,
  AnnotatedTextCanonicalDocument,
  AnnotatedTextStructuralExtensionSpec,
  AnnotatedTextRegionEditDescriptor,
} from './index.js';
import type {
  LiveDeliveryDispatchResult,
  LiveDeliveryHistorySession,
  LiveDeliverySession,
  LiveRetryReason,
  OnCaret,
  ScopeDispatchResult,
} from './client.js';


// Field-builder declarations live here (definitions in core field.mjs /
// annotated-text-field.mjs); core staged types no longer promise them.
export interface AnnotatedTextClientEntityHandle {
  readonly name: string;
  readonly fields: Readonly<Record<string, { readonly kind: string }>>;
}

export function annotatedText<
  Annotations extends readonly (AnnotatedTextAnnotationDescriptor | AnnotatedTextProtectingAnnotationDescriptor)[] = readonly (AnnotatedTextAnnotationDescriptor | AnnotatedTextProtectingAnnotationDescriptor)[],
>(options: AnnotatedTextOptions & { readonly annotations?: Annotations }): FieldDescriptor<AnnotatedTextFieldHandle<Annotations>>;

export function annotation<
  Name extends string,
  Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>> = Readonly<Record<string, never>>,
>(name: Name, options?: {
  appliesTo?: AnnotatedTextAnchorKind | readonly AnnotatedTextAnchorKind[];
  cardinality?: 'many' | 'one';
  fields?: Record<string, FieldDescriptor<unknown, FieldMode>>;
  actions?: Actions;
  empty?: 'delete' | 'orphan';
  editOverlap?: 'remove' | { readonly fields: Readonly<Record<string, unknown>> };
  /** Fully-hidden show-through disclosure; defaults to the fail-safe `'hideFields'`. */
  showThrough?: AnnotatedTextShowThrough;
}): AnnotatedTextAnnotationDescriptor<Name, Actions>;

export function protectingAnnotation<
  Name extends string,
  Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>> = Readonly<Record<string, never>>,
>(name: Name, options?: {
  fields?: Record<string, FieldDescriptor<unknown, FieldMode>>;
  protects?: string | null;
  placeholder?: string;
  access?: (context: { readonly is: Record<string, () => Promise<boolean>>; readonly entity: unknown; readonly annotation: unknown }) => unknown;
  actions?: Actions;
  empty?: 'delete' | 'orphan';
}): AnnotatedTextProtectingAnnotationDescriptor<Name, Actions>;

export function measurement(name: string, options?: {
  extension?: string | null;
  formatVersion?: number;
  queries?: readonly string[];
}): AnnotatedTextMeasurementDescriptor;

export function annotationAction<Input extends Readonly<Record<string, FieldDescriptor>>>(options: {
  readonly input?: Input;
  readonly authorize?: ((context: Readonly<AnnotatedTextActionContext<Input>>) => boolean) | null;
  readonly change: AnnotatedTextActionDescriptor<Input>['change'];
}): AnnotatedTextActionDescriptor<Input>;

export function annotationEntityAction<
  Input extends Readonly<Record<string, string>>,
>(options: {
  readonly relation: string;
  readonly project: string;
  readonly author: string;
  readonly capability: Capability<'write'>;
  readonly input: Input;
}): AnnotatedTextAnnotationEntityActionDescriptor<Input>;

export function annotationEntityRemoveAction(options: {
  readonly relation: string;
  readonly project: string;
  readonly author: string;
  readonly stale: string;
  readonly capability?: Capability<'write'>;
  readonly invariant?: (context: Readonly<AnnotatedTextAnnotationEntityRemoveContext>) => void;
}): AnnotatedTextAnnotationEntityRemoveActionDescriptor;

export function annotatedTextClientHandle<E extends WorkbenchEntity>(
  entity: E,
  field: AnnotatedTextFieldHandle,
): AnnotatedTextClientEntityHandle & Readonly<Record<string, unknown>>;

export function annotatedTextPosition(position: AnnotatedTextPosition): AnnotatedTextPosition;

export function annotatedTextOperation(entity: AnyWorkbenchEntity, field: AnnotatedTextFieldHandle): AnnotatedTextOperationHandle;

export function annotatedTextAction(
  /** Runtime-loose slot: any compiled entity fits; variance-safe by construction. */
  entity: AnyWorkbenchEntity,
  field: AnnotatedTextFieldHandle,
  command: AnnotatedTextOperationCommand,
): AnnotatedTextActionRequest<AnnotatedTextOperationPayload>;

export function annotatedTextAnnotationAction<
  Action extends AnnotatedTextAnnotationEntityActionHandle | AnnotatedTextDomainActionHandle,
>(
  /** Runtime-loose slot: any compiled entity fits; variance-safe by construction. */
  entity: AnyWorkbenchEntity,
  field: AnnotatedTextFieldHandle,
  actionHandle: Action,
  input: {
    readonly id: string;
    readonly basis: string;
    readonly mutationId: string;
    readonly from: number;
    readonly to: number;
    readonly values: AnnotatedTextAnnotationActionValues<Action>;
  },
): AnnotatedTextActionRequest;

export function annotatedTextCreateAction(
  /** Runtime-loose slot: any compiled entity fits; variance-safe by construction. */
  entity: AnyWorkbenchEntity,
  field: AnnotatedTextFieldHandle,
  input: AnnotatedTextCreateInput,
): AnnotatedTextActionRequest;

export function annotatedTextRetireAction(entity: AnyWorkbenchEntity, documentId: string): AnnotatedTextActionRequest<{ readonly id: string }>;

/** One block of an imported annotated-text document. */
export interface AnnotatedTextReplaceBlock {
  readonly text: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly measurements?: readonly { readonly family: string; readonly payload: unknown }[];
}

/** Imported content: blocks of text, then optional annotation ranges over the blocks joined by LF. */
export interface AnnotatedTextReplaceContent {
  readonly version: 1;
  readonly blocks: readonly AnnotatedTextReplaceBlock[];
  readonly ranges?: readonly {
    readonly annotationId: string;
    readonly family: string;
    readonly start: number;
    readonly end: number;
    readonly fields?: Readonly<Record<string, unknown>>;
  }[];
}

/**
 * Replace one document's text, annotations, ranges and measurements in one commit.
 * The document keeps its id. Annotation ids may be reused from the old content.
 * `expected` names plain row fields that must still hold these values, or the
 * replacement is refused (409). `fields` writes plain row fields in the same commit.
 */
export interface AnnotatedTextReplaceInput {
  readonly id: string;
  readonly expected?: Readonly<Record<string, unknown>>;
  readonly annotatedText: AnnotatedTextReplaceContent;
  readonly fields?: Readonly<Record<string, unknown>>;
}

export function annotatedTextReplaceAction(
  /** Runtime-loose slot: any compiled entity fits; variance-safe by construction. */
  entity: AnyWorkbenchEntity,
  field: AnnotatedTextFieldHandle,
  input: AnnotatedTextReplaceInput,
): AnnotatedTextActionRequest<AnnotatedTextReplaceInput>;

// ---------------------------------------------------------------------------
// materializeAnnotatedTextSnapshot — browser snapshot materialization
// ---------------------------------------------------------------------------

/** An annotation on the continuous document (issue #33). Its character extent
 * lives in `AnnotatedTextDocument.ranges`; `owner` is disclosed only to the
 * owning recipient. */
/** The kinds of anchor an annotation family may hold. `text-range` is the default. */
export type AnnotatedTextAnchorKind = 'text-range' | 'time-range' | 'time-moment' | 'page-region';

/**
 * A geometry anchor for a non-text annotation. Stored in its own table, never
 * in the text stream. Times are integer milliseconds; a time range has
 * `startMs < endMs`. A page region has one rectangle in normalized page
 * coordinates (0 to 1, origin at the top left): `x + width <= 1` and
 * `y + height <= 1`, with `width > 0` and `height > 0`.
 */
export type AnnotatedTextGeometryAnchor =
  | { readonly kind: 'time-range'; readonly startMs: number; readonly endMs: number }
  | { readonly kind: 'time-moment'; readonly atMs: number }
  | {
      readonly kind: 'page-region';
      readonly pageNo: number;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };

export interface AnnotatedTextAnnotation {
  readonly id: string;
  readonly family: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly owner?: string;
  /** Present only for a geometry anchor. Text-range annotations never carry it. */
  readonly anchor?: AnnotatedTextGeometryAnchor;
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
  readonly restricted?: boolean;
  readonly redactions?: readonly AnnotatedTextRedactionMarker[];
}

export function materializeAnnotatedTextSnapshot(
  snapshot: Record<string, unknown>,
  declaration: AnnotatedTextFieldHandle,
  options?: { readonly binding?: unknown; readonly family?: unknown; readonly consume?: boolean },
): AnnotatedTextDocument;

/** Project a historical-basis endpoint to an absolute UTF-16 offset. */
export function projectEndpointToOffset(family: unknown, endpoint: unknown): number;
