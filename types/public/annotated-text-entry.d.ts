import type { AnyWorkbenchEntity, Principal, WorkbenchDatabase } from './core-contracts.js';
import type { Capability, FieldDescriptor, FieldMode } from './entity-contracts.js';
import type { AnnotatedTextActionContext, AnnotatedTextActionDescriptor, AnnotatedTextAnnotationActionValues, AnnotatedTextAnnotationDescriptor, AnnotatedTextAnnotationEntityActionDescriptor, AnnotatedTextAnnotationEntityActionHandle, AnnotatedTextAnnotationEntityRemoveContext, AnnotatedTextDeclaredActionDescriptor, AnnotatedTextDomainActionHandle, AnnotatedTextFieldHandle, AnnotatedTextProtectingAnnotationDescriptor } from './annotated-text-field-contracts.js';
export type { AnnotatedTextActionDescriptor, AnnotatedTextActionHandles, AnnotatedTextAnnotationActionValues, AnnotatedTextAnnotationDescriptor, AnnotatedTextAnnotationEntityActionDescriptor, AnnotatedTextAnnotationEntityActionHandle, AnnotatedTextAnnotationEntityRemoveActionDescriptor, AnnotatedTextAnnotationEntityRemoveActionHandle, AnnotatedTextAnnotationEntityRemoveContext, AnnotatedTextAnnotationHandle, AnnotatedTextCapabilityHandle, AnnotatedTextCompiledActionHandle, AnnotatedTextFieldHandle, AnnotatedTextMeasurementHandle, AnnotatedTextProtectingAnnotationDescriptor, } from './annotated-text-field-contracts.js';
export type { AnnotatedTextOperationHandle, AnnotatedTextOperationRegion, AnnotatedTextRegionBuildInput, AnnotatedTextRegionEditDescriptor, AnnotatedTextRegionEditTransition, AnnotatedTextRegionRelativeRange, } from './annotated-text-contracts.js';
interface WorkbenchApp {
    db?: WorkbenchDatabase;
}
export interface AnnotatedTextMeasurementDescriptor {
    readonly kind: 'measurement';
    readonly measurementName: string;
    readonly extension: string | null;
    readonly formatVersion: number;
    readonly queries: readonly string[];
}
export interface AnnotatedTextOptions {
    project: string;
    owner: string;
    annotations?: readonly (AnnotatedTextAnnotationDescriptor | AnnotatedTextProtectingAnnotationDescriptor)[];
    measurements?: readonly AnnotatedTextMeasurementDescriptor[];
    capabilities?: Readonly<Record<string, unknown>>;
    /** Names an enclosing ephemeral field/cell that owns presence carets for this document. */
    carets?: Readonly<{
        field: string;
        cell: string;
    }>;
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
export interface AnnotatedTextStructuralExtensionSpec {
    readonly version: 1;
    readonly validate: (input: AnnotatedTextMeasurementValidationInput) => undefined;
    readonly edit: (input: AnnotatedTextMeasurementEditInput) => AnnotatedTextMeasurementEditResult;
    readonly partition: (input: AnnotatedTextMeasurementPartitionInput) => AnnotatedTextMeasurementPartitionResult;
    readonly combine: (input: AnnotatedTextMeasurementCombineInput) => AnnotatedTextMeasurementCombineResult;
}
export interface AnnotatedTextAuthoringBinding {
    readonly version: 1;
    readonly stream: string;
    readonly lease: string;
    readonly mutationId: string;
}
export interface AnnotatedTextActionAnnotation {
    readonly id: string;
    readonly family: string;
    readonly fields: Readonly<Record<string, unknown>>;
    /** Annotation ids a protecting annotation restricts; admission resolves and persists them. */
    readonly protectedTargetIds?: readonly string[];
}
interface AnnotatedTextCommandBase {
    readonly id: string;
    readonly authoring: AnnotatedTextAuthoringBinding;
}
interface AnnotatedTextPosition {
    readonly positionToken: string;
    readonly offset: number;
    readonly affinity: 'left' | 'right';
}
interface AnnotatedTextInsertCommand extends AnnotatedTextCommandBase {
    readonly kind: 'text.insert';
    readonly at: AnnotatedTextPosition;
    readonly text: string;
}
interface AnnotatedTextDeleteCommand extends AnnotatedTextCommandBase {
    readonly kind: 'text.delete';
    readonly from: AnnotatedTextPosition;
    readonly to: AnnotatedTextPosition;
}
interface AnnotatedTextReplaceCommand extends AnnotatedTextCommandBase {
    readonly kind: 'text.replace';
    readonly from: AnnotatedTextPosition;
    readonly to: AnnotatedTextPosition;
    readonly text: string;
}
interface AnnotatedTextApplyAnnotationCommand extends AnnotatedTextCommandBase {
    readonly kind: 'annotation.apply';
    readonly annotation: AnnotatedTextActionAnnotation;
    readonly from: AnnotatedTextPosition;
    readonly to: AnnotatedTextPosition;
}
interface AnnotatedTextRemoveAnnotationCommand extends AnnotatedTextCommandBase {
    readonly kind: 'annotation.remove';
    readonly annotationId: string;
}
export type AnnotatedTextOperationCommand = AnnotatedTextInsertCommand | AnnotatedTextDeleteCommand | AnnotatedTextReplaceCommand | AnnotatedTextApplyAnnotationCommand | AnnotatedTextRemoveAnnotationCommand;
/** The `edit` half of a v9 operation payload (command minus id/authoring). */
export type AnnotatedTextOperationEdit = Omit<AnnotatedTextInsertCommand, 'id' | 'authoring'> | Omit<AnnotatedTextDeleteCommand, 'id' | 'authoring'> | Omit<AnnotatedTextReplaceCommand, 'id' | 'authoring'> | Omit<AnnotatedTextApplyAnnotationCommand, 'id' | 'authoring'> | Omit<AnnotatedTextRemoveAnnotationCommand, 'id' | 'authoring'>;
/** The v9 operation action payload emitted by `annotatedTextAction`. */
export interface AnnotatedTextOperationPayload {
    readonly version: 9;
    readonly id: string;
    readonly authoring: AnnotatedTextAuthoringBinding;
    readonly edit: AnnotatedTextOperationEdit;
}
export interface AnnotatedTextActionRequest<Payload = unknown> {
    readonly type: string;
    readonly payload: Payload;
}
export interface AnnotatedTextCreateSourceMeasurement {
    readonly family: string;
    readonly payload: unknown;
}
export interface AnnotatedTextCreateInput {
    readonly id: string;
    readonly projectId: string;
    readonly ownerId: string;
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly source?: {
        readonly text: string;
        readonly ranges?: readonly {
            readonly annotationId: string;
            readonly family: string;
            readonly start: number;
            readonly end: number;
            readonly fields?: Readonly<Record<string, unknown>>;
        }[];
        readonly measurements?: readonly AnnotatedTextCreateSourceMeasurement[];
    };
}
/** Document-scoped measurement. Blockless model: measurements belong to the
 * whole document — there is no blockId (issue #33). */
export interface AnnotatedTextMeasurement {
    readonly id: string;
    readonly family: string;
    readonly formatVersion: number;
    readonly payload: unknown;
}
interface AnnotatedTextAnnotation {
    readonly id: string;
    readonly family: string;
    readonly fields: Readonly<Record<string, unknown>>;
    /** Principal id of the user who applied this annotation; absent on legacy/interop snapshots that predate attribution. */
    readonly owner?: string;
}
/** An annotation orphaned by a text edit (empty policy 'orphan'): its quote survives. */
export interface AnnotatedTextOrphan {
    readonly id: string;
    readonly family: string;
    readonly fields: Readonly<Record<string, unknown>>;
    readonly savedQuote: string;
    readonly savedRange: readonly [number, number];
    readonly owner?: string;
}
/** A stored structural endpoint: RGA point plus the historical basis frontier. */
export interface AnnotatedTextStructuralEndpoint {
    readonly point: readonly ['point', readonly ['root'] | readonly ['element', readonly [readonly [string, number], number]], 'left' | 'right'];
    readonly basisFrontier: readonly (readonly [string, number])[];
}
/** One character range in the document text. Half-open absolute UTF-16 offsets. */
export interface AnnotatedTextDocumentRange {
    readonly annotationId: string;
    readonly start: number;
    readonly end: number;
}
export type AnnotatedTextRecipientRange = {
    readonly annotationId: string;
    readonly start: number;
    readonly end: number;
} | {
    readonly annotationId: string;
    readonly start: AnnotatedTextStructuralEndpoint;
    readonly end: AnnotatedTextStructuralEndpoint;
};
export interface AnnotatedTextCanonicalDocument {
    readonly kind: 'workbench.annotatedText.canonical';
    readonly version: 1;
    readonly text: string;
    readonly annotations: readonly (AnnotatedTextAnnotation & {
        readonly protectedTargetIds?: readonly string[];
    })[];
    readonly ranges: readonly {
        readonly annotationId: string;
        readonly start: number;
        readonly end: number;
    }[];
    readonly orphans: readonly {
        readonly id: string;
        readonly family: string;
        readonly fields: Readonly<Record<string, unknown>>;
        readonly savedQuote: string;
        readonly savedRange: readonly [number, number];
        readonly owner?: string;
    }[];
    readonly measurements: readonly AnnotatedTextMeasurement[];
    readonly capabilityHints: readonly string[];
}
/** An inline redaction inserted into a recipient projection. */
export interface AnnotatedTextRecipientRedaction {
    readonly start: number;
    readonly end: number;
    readonly placeholder: string;
}
export interface AnnotatedTextRecipientDocument {
    readonly kind: 'workbench.annotatedText.recipient';
    readonly version: 1 | 2 | 3;
    readonly text: string;
    readonly ranges: readonly AnnotatedTextRecipientRange[];
    readonly annotations: readonly AnnotatedTextAnnotation[];
    readonly measurements?: readonly AnnotatedTextMeasurement[];
    readonly capabilities: readonly string[] | null;
    readonly capabilityHints?: readonly string[];
    readonly orphans?: readonly {
        readonly id: string;
        readonly family: string;
        readonly fields: Readonly<Record<string, unknown>>;
        readonly savedQuote: string;
        readonly owner?: string;
    }[];
    readonly redactions?: readonly {
        readonly start: number;
        readonly end: number;
        readonly placeholder: string;
    }[];
    readonly restricted?: boolean;
}
export interface AnnotatedTextExpectedOwningScope {
    readonly entity: AnyWorkbenchEntity;
    readonly id: string;
}
export type AnnotatedTextRecipientReadResult = {
    readonly kind: 'snapshot';
    readonly document: AnnotatedTextRecipientDocument;
    readonly owningScopeCursor: number;
} | {
    readonly kind: 'unavailable';
} | {
    readonly kind: 'retry';
};
export declare function annotation<Name extends string, Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>> = Readonly<Record<string, never>>>(name: Name, options?: {
    appliesTo?: 'text-range';
    cardinality?: 'many' | 'one';
    fields?: Record<string, FieldDescriptor<unknown, FieldMode>>;
    actions?: Actions;
    empty?: 'delete' | 'orphan';
    editOverlap?: 'remove' | {
        readonly fields: Readonly<Record<string, unknown>>;
    };
}): AnnotatedTextAnnotationDescriptor<Name, Actions>;
export declare function protectingAnnotation<Name extends string, Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>> = Readonly<Record<string, never>>>(name: Name, options?: {
    fields?: Record<string, FieldDescriptor<unknown, FieldMode>>;
    protects?: string | null;
    placeholder?: string;
    access?: (context: {
        readonly is: Record<string, () => Promise<boolean>>;
        readonly entity: unknown;
        readonly annotation: unknown;
    }) => unknown;
    actions?: Actions;
    empty?: 'delete' | 'orphan';
}): AnnotatedTextProtectingAnnotationDescriptor<Name, Actions>;
export declare function measurement(name: string, options?: {
    extension?: string | null;
    formatVersion?: number;
    queries?: readonly string[];
}): AnnotatedTextMeasurementDescriptor;
export declare function annotationAction<Input extends Readonly<Record<string, FieldDescriptor>>>(options: {
    readonly input?: Input;
    readonly authorize?: ((context: Readonly<AnnotatedTextActionContext<Input>>) => boolean) | null;
    readonly change: AnnotatedTextActionDescriptor<Input>['change'];
}): AnnotatedTextActionDescriptor<Input>;
export declare function annotationEntityAction<Input extends Readonly<Record<string, string>>>(options: {
    readonly relation: string;
    readonly project: string;
    readonly author: string;
    readonly capability: Capability<'write'>;
    readonly input: Input;
}): AnnotatedTextAnnotationEntityActionDescriptor<Input>;
export declare function annotationEntityRemoveAction(options: {
    readonly relation: string;
    readonly project: string;
    readonly author: string;
    readonly stale: string;
    readonly capability?: Capability<'write'>;
    readonly invariant?: (context: Readonly<AnnotatedTextAnnotationEntityRemoveContext>) => void;
}): import('./annotated-text-field-contracts.js').AnnotatedTextAnnotationEntityRemoveActionDescriptor;
export declare function annotatedText<Annotations extends readonly (AnnotatedTextAnnotationDescriptor | AnnotatedTextProtectingAnnotationDescriptor)[] = readonly (AnnotatedTextAnnotationDescriptor | AnnotatedTextProtectingAnnotationDescriptor)[]>(options: AnnotatedTextOptions & {
    readonly annotations?: Annotations;
}): FieldDescriptor<AnnotatedTextFieldHandle<Annotations>>;
export declare function registerAnnotatedTextContract(contractName: string, contract: {
    readonly kind: 'measurement' | 'measurement-query' | 'event';
    readonly [key: string]: unknown;
}): void;
export declare function registerAnnotatedTextStructuralExtension(extensionName: string, spec: AnnotatedTextStructuralExtensionSpec): void;
export declare function parseRegionEditDescriptor(raw: unknown): import('./annotated-text-contracts.js').AnnotatedTextRegionEditDescriptor;
export declare function isRegionEditDescriptor(value: unknown): value is import('./annotated-text-contracts.js').AnnotatedTextRegionEditDescriptor;
export declare function annotatedTextOperation(entity: AnyWorkbenchEntity, field: AnnotatedTextFieldHandle): import('./annotated-text-contracts.js').AnnotatedTextOperationHandle;
export declare function annotatedTextAction(
/** Runtime-loose slot: any compiled entity fits; variance-safe by construction. */
entity: AnyWorkbenchEntity, field: AnnotatedTextFieldHandle, command: AnnotatedTextOperationCommand): AnnotatedTextActionRequest<AnnotatedTextOperationPayload>;
export declare function annotatedTextAnnotationAction<Action extends AnnotatedTextAnnotationEntityActionHandle | AnnotatedTextDomainActionHandle>(
/** Runtime-loose slot: any compiled entity fits; variance-safe by construction. */
entity: AnyWorkbenchEntity, field: AnnotatedTextFieldHandle, actionHandle: Action, input: {
    readonly id: string;
    readonly basis: string;
    readonly mutationId: string;
    readonly from: number;
    readonly to: number;
    readonly values: AnnotatedTextAnnotationActionValues<Action>;
}): AnnotatedTextActionRequest;
export declare function annotatedTextCreateAction(
/** Runtime-loose slot: any compiled entity fits; variance-safe by construction. */
entity: AnyWorkbenchEntity, field: AnnotatedTextFieldHandle, input: AnnotatedTextCreateInput): AnnotatedTextActionRequest;
export declare function annotatedTextRetireAction(entity: AnyWorkbenchEntity, documentId: string): AnnotatedTextActionRequest<{
    readonly id: string;
}>;
export declare function readAnnotatedTextForRecipient(input: {
    readonly app: WorkbenchApp;
    readonly entity: AnyWorkbenchEntity;
    readonly field: AnnotatedTextFieldHandle;
    readonly documentId: string;
    readonly expectedOwningScope: AnnotatedTextExpectedOwningScope;
    readonly principal: Principal;
}): Promise<AnnotatedTextRecipientReadResult>;
export declare function exportAnnotatedText(input: {
    readonly app: WorkbenchApp;
    readonly entity: AnyWorkbenchEntity;
    readonly field: AnnotatedTextFieldHandle;
    readonly documentId: string;
    readonly expectedOwningScope: AnnotatedTextExpectedOwningScope;
    readonly principal: Principal;
}): Promise<AnnotatedTextCanonicalDocument>;
