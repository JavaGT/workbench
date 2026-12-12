import type { Capability } from './grant.ts';
import type { FieldDescriptor as WorkbenchFieldDescriptor, FieldMode } from './field.ts';

// -- Declaration and compiled-handle contracts --
// These shapes mirror the runtime producers below and their consumers in the
// annotated-text modules (the same shapes the hand-maintained root
// declarations publish), so the implementation and the public surface cannot
// drift apart behind `any`.

export type AnnotatedTextContractKind = 'measurement' | 'measurement-query' | 'event';

export interface AnnotatedTextContract {
  readonly kind: AnnotatedTextContractKind;
  readonly [key: string]: unknown;
}

export interface AnnotatedTextMeasurementValidationInput {
  readonly version: 1;
  readonly formatVersion: number;
  /** Historical name retained; whole-document text (issue #33). */
  readonly blockText: string;
  readonly payload: unknown;
}

export interface AnnotatedTextMeasurementPartitionInput extends AnnotatedTextMeasurementValidationInput {
  readonly utf16Offset: number;
}

export interface AnnotatedTextMeasurementPartitionResult {
  readonly version: 1;
  readonly leftPayload: unknown;
  readonly rightPayload: unknown;
}

/** Reserved until Workbench supports structural edit orchestration. */
export type AnnotatedTextMeasurementEditInput = unknown;
/** Reserved until Workbench supports structural edit orchestration. */
export type AnnotatedTextMeasurementEditResult = unknown;

export interface AnnotatedTextMeasurementCombineSide {
  /** Historical name retained; whole-document text (issue #33). */
  readonly blockText: string;
  readonly payload: unknown;
}

export interface AnnotatedTextMeasurementCombineInput {
  readonly version: 1;
  readonly formatVersion: number;
  /** Historical name retained; whole-document text (issue #33). */
  readonly blockText: string;
  readonly left: AnnotatedTextMeasurementCombineSide | null;
  readonly right: AnnotatedTextMeasurementCombineSide | null;
}

export interface AnnotatedTextMeasurementCombineResult {
  readonly version: 1;
  readonly payload: unknown;
}

/** One redacted interval as a measurement recipient hook may see it: the
 * recipient-visible marker position and placeholder only. Canonical offsets
 * are deliberately absent, so a hook cannot derive hidden lengths. */
export interface AnnotatedTextMeasurementRecipientRedaction {
  readonly visibleStart: number;
  readonly placeholder: string;
}

/** One canonical measurement handed to a `projectForRecipient` hook. The
 * hook receives canonical payloads (which can embed hidden text or
 * lengths): extension code is a trusted disclosure boundary running
 * server-side, and the hook — not the framework — decides what recipient
 * records to disclose in its place. */
export interface AnnotatedTextMeasurementRecipientSource {
  readonly id: string;
  readonly formatVersion: number;
  readonly payload: unknown;
}

/** One complete recipient measurement record explicitly returned by a
 * `projectForRecipient` hook. The hook chooses the IDs and the record
 * count; canonical IDs and counts never carry into a redacted projection. */
export interface AnnotatedTextMeasurementRecipientRecord {
  readonly id: string;
  readonly family: string;
  readonly formatVersion: number;
  readonly payload: unknown;
}

/** Input to an optional collection-level measurement `projectForRecipient`
 * hook, invoked once per measurement family when a recipient projection
 * contains a redaction. `text` is the recipient-visible projected text and
 * `measurements` are that family's canonical measurements. The hook must
 * return the complete recipient record list (safe IDs, count, and payloads
 * it chooses to disclose), or `undefined` to withhold the family's whole
 * collection. Without a hook the collection is withheld (fail closed);
 * fully-visible recipients receive canonical records unchanged and never
 * invoke the hook. */
export interface AnnotatedTextMeasurementRecipientInput {
  readonly version: 1;
  readonly family: string;
  readonly measurements: readonly AnnotatedTextMeasurementRecipientSource[];
  readonly text: string;
  readonly redactions: readonly AnnotatedTextMeasurementRecipientRedaction[];
}

export interface AnnotatedTextStructuralExtensionSpec {
  readonly version: 1;
  readonly validate: (input: AnnotatedTextMeasurementValidationInput) => undefined;
  /** Reserved: not invoked by the runtime. Optional; validate-only extensions are legal. */
  readonly edit?: (input: AnnotatedTextMeasurementEditInput) => AnnotatedTextMeasurementEditResult;
  /** Reserved: not invoked by the runtime. Optional; validate-only extensions are legal. */
  readonly partition?: (input: AnnotatedTextMeasurementPartitionInput) => AnnotatedTextMeasurementPartitionResult;
  /** Reserved: not invoked by the runtime. Optional; validate-only extensions are legal. */
  readonly combine?: (input: AnnotatedTextMeasurementCombineInput) => AnnotatedTextMeasurementCombineResult;
  readonly projectForRecipient?: (input: AnnotatedTextMeasurementRecipientInput) => readonly AnnotatedTextMeasurementRecipientRecord[] | undefined;
}

/** The structural-extension surface measurement runtimes invoke — the shape
 * `annotated-text-action` already consumes this resolver's result as. */
export interface AnnotatedTextMeasurementExtension {
  readonly version: 1;
  readonly validate: (input: unknown) => unknown;
  readonly edit?: (input: unknown) => unknown;
  readonly partition?: (input: unknown) => unknown;
  readonly combine?: (input: unknown) => unknown;
  readonly projectForRecipient?: (input: AnnotatedTextMeasurementRecipientInput) => readonly AnnotatedTextMeasurementRecipientRecord[] | undefined;
}

export type AnnotatedTextEditOverlapBehavior =
  | { readonly kind: 'remove' }
  | { readonly kind: 'fields'; readonly fields: Readonly<Record<string, unknown>> }
  | null;

export interface AnnotatedTextActionContribution {
  readonly fields: Readonly<Record<string, unknown>>;
}

export interface AnnotatedTextActionContext {
  readonly input: Readonly<Record<string, unknown>>;
  readonly annotationId: string;
  readonly document: Readonly<Record<string, unknown>>;
  readonly selection: Readonly<{ readonly from: number; readonly to: number }>;
  readonly principal: unknown;
  readonly current: Readonly<{
    readonly id: string;
    readonly family: string;
    readonly fields: Readonly<Record<string, unknown>>;
    readonly ranges: readonly Readonly<{ readonly start: number | null; readonly end: number | null }>[];
  }> | null;
}

export interface AnnotatedTextActionDescriptor {
  readonly kind: 'annotationAction';
  readonly input: Readonly<Record<string, WorkbenchFieldDescriptor<unknown, FieldMode>>>;
  readonly authorize: ((context: Readonly<AnnotatedTextActionContext>) => boolean) | null;
  readonly change: (context: Readonly<AnnotatedTextActionContext>) => AnnotatedTextActionContribution;
}

export interface AnnotatedTextAnnotationEntityActionDescriptor {
  readonly kind: 'annotationEntityAction';
  readonly relation: string;
  readonly project: string;
  readonly author: string;
  readonly capability: Capability;
  readonly input: Readonly<Record<string, string>>;
}

/** Server-side context handed to an `annotationEntityRemoveAction` invariant. */
export interface AnnotatedTextAnnotationEntityRemoveContext {
  readonly db: unknown;
  readonly relatedRow: Readonly<Record<string, unknown>>;
  readonly annotationId: string;
  readonly relatedId: string;
  readonly principal: unknown;
}

export interface AnnotatedTextAnnotationEntityRemoveActionDescriptor {
  readonly kind: 'annotationEntityRemoveAction';
  readonly relation: string;
  readonly project: string;
  readonly author: string;
  /** The related entity's compare-and-set column (a text field). */
  readonly stale: string;
  /** Optional; when declared it must be the imported `write` capability handle. */
  readonly capability?: Capability;
  /** Synchronous server-side policy checked inside the removal transaction. */
  readonly invariant?: (context: Readonly<AnnotatedTextAnnotationEntityRemoveContext>) => void;
}

export type AnnotatedTextDeclaredActionDescriptor =
  | AnnotatedTextActionDescriptor
  | AnnotatedTextAnnotationEntityActionDescriptor
  | AnnotatedTextAnnotationEntityRemoveActionDescriptor;

/** What a recipient projection does with an annotation whose ranges are all fully inside a redaction. `'hideFields'` (the fail-safe default) retains the zero-width marker range and the annotation record with empty fields; `'marker'` retains fields too (legacy behaviour — fields can quote hidden text); `'hide'` drops the range and record entirely. */
export type AnnotatedTextShowThrough = 'marker' | 'hideFields' | 'hide';

export interface AnnotatedTextAnnotationDescriptor {
  readonly kind: 'annotation';
  readonly annotationName: string;
  readonly appliesTo: 'text-range';
  readonly cardinality: 'many' | 'one';
  readonly fields: Readonly<Record<string, WorkbenchFieldDescriptor<unknown, FieldMode>>>;
  readonly actions: Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>>;
  readonly empty: 'delete' | 'orphan';
  readonly editOverlap: AnnotatedTextEditOverlapBehavior;
  readonly showThrough: AnnotatedTextShowThrough;
}

export type AnnotatedTextProtectingAccess = (context: {
  readonly is: Readonly<Record<string, () => Promise<boolean>>>;
  readonly entity: unknown;
  readonly annotation: unknown;
}) => unknown;

export interface AnnotatedTextProtectingAnnotationDescriptor {
  readonly kind: 'protectingAnnotation';
  readonly annotationName: string;
  readonly fields: Readonly<Record<string, WorkbenchFieldDescriptor<unknown, FieldMode>>>;
  readonly protects: string | null;
  readonly placeholder: string;
  readonly access: AnnotatedTextProtectingAccess | null;
  readonly actions: Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>>;
  readonly empty: 'delete' | 'orphan';
}

export interface AnnotatedTextMeasurementDescriptor {
  readonly kind: 'measurement';
  readonly measurementName: string;
  readonly extension: string | null;
  readonly formatVersion: number;
  readonly queries: readonly string[];
}

export type AnnotatedTextAnnotationOrProtectingDescriptor =
  | AnnotatedTextAnnotationDescriptor
  | AnnotatedTextProtectingAnnotationDescriptor;

export interface AnnotatedTextAnnotationActionHandle {
  readonly family: string;
  readonly actionName: string;
  readonly kind: string;
  readonly entityName: string;
  readonly fieldName: string;
  readonly inputNames?: readonly string[];
  readonly input?: Readonly<Record<string, string>>;
  readonly relation?: string;
  readonly project?: string;
  readonly author?: string;
  readonly capability?: Capability;
  readonly stale?: string;
}

export interface AnnotatedTextAnnotationHandle {
  readonly family: string;
  readonly annotationName: string;
  readonly appliesTo: 'text-range';
  readonly cardinality: 'many' | 'one';
  readonly actions: Readonly<Record<string, AnnotatedTextAnnotationActionHandle>>;
  readonly empty: 'delete' | 'orphan';
  readonly editOverlap: AnnotatedTextEditOverlapBehavior;
}

export interface AnnotatedTextMeasurementHandle {
  readonly family: string;
  readonly measurementName: string;
  readonly [queryName: string]: unknown;
}

export interface AnnotatedTextCapabilityHandle {
  readonly name: string;
}

/** The frozen metadata `validateAnnotatedTextDeclaration` compiles per descriptor. */
export interface AnnotatedTextCompiledMetadata {
  readonly blockFields: readonly never[];
  readonly families: readonly string[];
  readonly annotationFields: Readonly<Record<string, {
    readonly fields: readonly string[];
    readonly descriptor: AnnotatedTextAnnotationOrProtectingDescriptor;
  }>>;
  readonly measurementConfigs: Readonly<Record<string, AnnotatedTextMeasurementDescriptor>>;
  readonly measurementFamilyList: readonly string[];
  readonly capabilities: Readonly<Record<string, unknown>> | null;
  readonly protectingFamilies: Readonly<Record<string, {
    readonly placeholder: string;
    readonly access: AnnotatedTextProtectingAccess | null;
  }>>;
  readonly restrictedPlaceholder: string | null;
  readonly projectField: string;
  readonly projectTarget: string | undefined;
  readonly annotationHandles: Readonly<Record<string, AnnotatedTextAnnotationHandle>>;
  readonly measurementHandles: Readonly<Record<string, AnnotatedTextMeasurementHandle>>;
  readonly capabilityHandles: Readonly<Record<string, AnnotatedTextCapabilityHandle>> | null;
  readonly caret: Readonly<{ readonly field: string; readonly cell: string }> | null;
}

export interface AnnotatedTextDeclarationResult {
  readonly blockFields: readonly never[];
  readonly families: readonly string[];
  readonly measurements: readonly string[];
}

/** The declaration shape `validateAnnotatedTextDeclaration` reads off a descriptor. */
export interface AnnotatedTextFieldDeclaration {
  readonly kind?: string;
  readonly type?: string;
  readonly project: string;
  readonly owner: string;
  readonly annotations: readonly AnnotatedTextAnnotationOrProtectingDescriptor[];
  readonly measurements: readonly AnnotatedTextMeasurementDescriptor[];
  readonly capabilities?: Readonly<Record<string, unknown>>;
  readonly carets?: Readonly<{ readonly field: string; readonly cell: string }>;
  readonly access?: unknown;
  readonly can?: unknown;
}

export interface AnnotatedTextClientEntityHandle {
  readonly name: string;
  readonly fields: Readonly<Record<string, { readonly kind: string }>>;
  readonly [fieldName: string]: unknown;
}

/** The compiled field handle `annotatedTextClientHandle` reads browser metadata from. */
export interface AnnotatedTextCompiledFieldHandle {
  readonly fieldName: string;
  readonly annotations: Readonly<Record<string, AnnotatedTextAnnotationHandle>>;
  readonly measurements: Readonly<Record<string, AnnotatedTextMeasurementHandle>>;
  readonly capabilities: Readonly<Record<string, AnnotatedTextCapabilityHandle>> | null;
}

// The common view validation reads from either annotation descriptor member.
export type AnnotatedTextDeclarationEntry = {
  readonly kind: string;
  readonly annotationName: string;
  readonly fields: Readonly<Record<string, WorkbenchFieldDescriptor<unknown, FieldMode>>>;
  readonly actions: Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>>;
  readonly empty: string;
  readonly appliesTo?: string;
  readonly cardinality?: 'many' | 'one';
  readonly protects?: string | null;
  readonly placeholder?: string;
  readonly access?: unknown;
  readonly editOverlap?: AnnotatedTextEditOverlapBehavior;
  readonly showThrough?: AnnotatedTextShowThrough;
};
