// Authored public contract vocabulary consumed by the client and root entries.
//
// Moved verbatim from the formerly hand-written root `index.d.ts` so the client
// declaration can be generated from authored TypeScript. A later B1 slice
// re-points these at the implementation modules they mirror.

import type { Principal } from './core-contracts.ts';
import type { Capability, FieldDescriptor, FieldMode } from './entity-contracts.ts';

export interface AnnotatedTextAnnotationDescriptor<
  Name extends string = string,
  Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>> = Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>>,
> {
  readonly kind: 'annotation';
  readonly annotationName: Name;
  readonly appliesTo: 'text-range';
  readonly cardinality: 'many' | 'one';
  readonly fields: Readonly<Record<string, FieldDescriptor<unknown, FieldMode>>>;
  readonly actions: Actions;
  readonly empty: 'delete' | 'orphan';
}

export interface AnnotatedTextProtectingAnnotationDescriptor<
  Name extends string = string,
  Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>> = Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>>,
> {
  readonly kind: 'protectingAnnotation';
  readonly annotationName: Name;
  readonly fields: Readonly<Record<string, FieldDescriptor<unknown, FieldMode>>>;
  readonly protects: string | null;
  readonly placeholder: string;
  readonly access: ((context: { readonly is: Record<string, () => Promise<boolean>>; readonly entity: unknown; readonly annotation: unknown }) => unknown) | null;
  readonly actions: Actions;
  readonly empty: 'delete' | 'orphan';
}

export interface AnnotatedTextActionContribution {
  readonly fields: Readonly<Record<string, unknown>>;
}

export interface AnnotatedTextActionCurrent {
  readonly id: string;
  readonly family: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly ranges: readonly Readonly<{ start: number | null; end: number | null }>[];
}

export interface AnnotatedTextActionContext<Input extends Readonly<Record<string, FieldDescriptor>>> {
  readonly input: AnnotatedTextInputValues<Input>;
  readonly annotationId: string;
  readonly document: Readonly<Record<string, unknown>>;
  readonly selection: Readonly<{ from: number; to: number }>;
  readonly principal: Principal;
  readonly current: AnnotatedTextActionCurrent | null;
}

export interface AnnotatedTextActionDescriptor<Input extends Readonly<Record<string, FieldDescriptor>> = Readonly<Record<string, FieldDescriptor>>> {
  readonly kind: 'annotationAction';
  readonly input: Input;
  readonly authorize: ((context: Readonly<AnnotatedTextActionContext<Input>>) => boolean) | null;
  readonly change: (context: Readonly<AnnotatedTextActionContext<Input>>) => AnnotatedTextActionContribution;
}

export interface AnnotatedTextAnnotationEntityActionDescriptor<
  Input extends Readonly<Record<string, string>> = Readonly<Record<string, string>>,
> {
  readonly kind: 'annotationEntityAction';
  readonly relation: string;
  readonly project: string;
  readonly author: string;
  readonly capability: Capability<'write'>;
  readonly input: Input;
}

/** Server-side context handed to an `annotationEntityRemoveAction` invariant. The db handle is the caller's driver handle; it stays server-side and is never serialized. */
export interface AnnotatedTextAnnotationEntityRemoveContext {
  readonly db: unknown;
  readonly relatedRow: Readonly<Record<string, unknown>>;
  readonly annotationId: string;
  readonly relatedId: string;
  readonly principal: Principal | null;
}

export interface AnnotatedTextAnnotationEntityRemoveActionDescriptor {
  readonly kind: 'annotationEntityRemoveAction';
  readonly relation: string;
  readonly project: string;
  readonly author: string;
  /** The related entity's compare-and-set column (a text field; its stored cell is the compared version token). */
  readonly stale: string;
  /** Optional; when declared it must be the imported `write` capability handle. */
  readonly capability?: Capability<'write'>;
  /** Synchronous server-side policy checked atomically inside the removal transaction. Rejects by throwing; never serialized into compiled handles. */
  readonly invariant?: (context: Readonly<AnnotatedTextAnnotationEntityRemoveContext>) => void;
}

export type AnnotatedTextDeclaredActionDescriptor =
  | AnnotatedTextActionDescriptor
  | AnnotatedTextAnnotationEntityActionDescriptor
  | AnnotatedTextAnnotationEntityRemoveActionDescriptor;

export type AnnotatedTextFieldValue<Descriptor> = Descriptor extends FieldDescriptor<infer Value> ? Value : unknown;

export type AnnotatedTextInputValues<Input extends Readonly<Record<string, FieldDescriptor>>> = { readonly [Name in keyof Input]: AnnotatedTextFieldValue<Input[Name]> };

export type AnnotatedTextAnnotationEntityActionHandle<
  Descriptor extends AnnotatedTextAnnotationEntityActionDescriptor = AnnotatedTextAnnotationEntityActionDescriptor,
> = Readonly<{
  readonly kind: 'annotationEntityAction';
  readonly family: string;
  readonly actionName: string;
  readonly entityName: string;
  readonly fieldName: string;
  readonly relation: string;
  readonly project: string;
  readonly author: string;
  readonly capability: Capability<'write'>;
  readonly input: Descriptor['input'];
}>;

export type AnnotatedTextAnnotationEntityRemoveActionHandle<
  Descriptor extends AnnotatedTextAnnotationEntityRemoveActionDescriptor = AnnotatedTextAnnotationEntityRemoveActionDescriptor,
> = Readonly<{
  readonly kind: 'annotationEntityRemoveAction';
  readonly family: string;
  readonly actionName: string;
  readonly entityName: string;
  readonly fieldName: string;
  readonly relation: string;
  readonly project: string;
  readonly author: string;
  readonly stale: Descriptor['stale'];
  readonly capability?: Capability<'write'>;
}>;

export type AnnotatedTextDomainActionHandle<
  Descriptor extends AnnotatedTextActionDescriptor = AnnotatedTextActionDescriptor,
> = Readonly<{
  readonly kind: 'annotationAction';
  readonly family: string;
  readonly actionName: string;
  readonly entityName: string;
  readonly fieldName: string;
  readonly inputNames: readonly (keyof Descriptor['input'] & string)[];
}>;

export type AnnotatedTextCompiledActionHandle<
  Descriptor extends AnnotatedTextDeclaredActionDescriptor = AnnotatedTextDeclaredActionDescriptor,
> = Descriptor extends AnnotatedTextAnnotationEntityActionDescriptor
  ? AnnotatedTextAnnotationEntityActionHandle<Descriptor>
  : Descriptor extends AnnotatedTextAnnotationEntityRemoveActionDescriptor
    ? AnnotatedTextAnnotationEntityRemoveActionHandle<Descriptor>
    : Descriptor extends AnnotatedTextActionDescriptor ? AnnotatedTextDomainActionHandle<Descriptor> : never;

export type AnnotatedTextActionHandles<
  Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>>,
> = {
  readonly [ActionName in keyof Actions]: AnnotatedTextCompiledActionHandle<Actions[ActionName]>;
};

export interface AnnotatedTextAnnotationHandle<
  Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>> = Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>>,
> {
  readonly family: string;
  readonly annotationName: string;
  readonly appliesTo: 'text-range';
  readonly cardinality: 'many' | 'one';
  readonly actions: AnnotatedTextActionHandles<Actions>;
  readonly empty: 'delete' | 'orphan';
}

export interface AnnotatedTextMeasurementHandle {
  readonly family: string;
  readonly measurementName: string;
  readonly [queryName: string]: string | (() => never);
}

export interface AnnotatedTextCapabilityHandle {
  readonly name: string;
}

export type AnnotatedTextAnnotationHandles<
  Annotations extends readonly (AnnotatedTextAnnotationDescriptor | AnnotatedTextProtectingAnnotationDescriptor)[],
> = {
  readonly [Annotation in Annotations[number] as Annotation['annotationName']]:
    Annotation extends { readonly actions: infer Actions extends Readonly<Record<string, AnnotatedTextDeclaredActionDescriptor>> }
      ? AnnotatedTextAnnotationHandle<Actions>
      : AnnotatedTextAnnotationHandle;
};

export interface AnnotatedTextFieldHandle<
  Annotations extends readonly (AnnotatedTextAnnotationDescriptor | AnnotatedTextProtectingAnnotationDescriptor)[] = readonly (AnnotatedTextAnnotationDescriptor | AnnotatedTextProtectingAnnotationDescriptor)[],
> {
  readonly fieldName: string;
  readonly annotations: AnnotatedTextAnnotationHandles<Annotations> & Readonly<Record<string, AnnotatedTextAnnotationHandle>>;
  readonly measurements: Readonly<Record<string, AnnotatedTextMeasurementHandle>>;
  readonly capabilities: Readonly<Record<string, AnnotatedTextCapabilityHandle>> | null;
}

export type AnnotatedTextAnnotationActionValues<
  Action extends AnnotatedTextAnnotationEntityActionHandle | AnnotatedTextDomainActionHandle,
> = Action extends AnnotatedTextAnnotationEntityActionHandle
  ? { readonly [Name in keyof Action['input']]: unknown }
  : Action extends AnnotatedTextDomainActionHandle<infer Descriptor>
    ? AnnotatedTextInputValues<Descriptor['input']>
    : never;
