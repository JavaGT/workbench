import type { FieldKindContribution } from './strategy/index.js';
export declare function resolveAnnotatedTextOwningScope(descriptor: any, fields: Record<string, any>, row: Record<string, any>): {
    entity: string;
    id: string;
    key: string;
};
export declare function annotatedTextClientHandle(entity: any, field: any): any;
export declare function annotatedTextHistorySession(session: string, { entity, field, documentId }: {
    entity: string;
    field: string;
    documentId: string;
}): string;
export declare function getAnnotatedTextCompiledMetadata(descriptor: any): any;
export declare function registerAnnotatedTextContract(contractName: string, contract: any): void;
export declare function registerAnnotatedTextStructuralExtension(extensionName: string, spec: any): void;
export declare function resolveDeclarationMeasurementExtension(descriptor: any): any;
export declare function annotation(name: string, { appliesTo, cardinality, fields, actions, empty, editOverlap }?: any): any;
export declare function protectingAnnotation(name: string, { fields, protects, placeholder, access, actions, empty }?: any): any;
export declare function measurement(name: string, { extension, formatVersion, queries }?: any): any;
export declare function annotationAction({ input, authorize, change }?: any): any;
/** Declare the one Workbench-owned action which joins a related entity row to
 * an annotation.  The descriptor is deliberately data-only; the compiler
 * supplies the handler and all identities. */
export declare function annotationEntityAction(options?: any): any;
/** Declare the lifecycle inverse of `annotationEntityAction`: one generated
 * action removes an annotation-owned related entity row and its annotation in
 * ONE transaction (annotation event first — the related row's annotation FK is
 * ON DELETE RESTRICT). `capability` is optional; when declared it must be the
 * imported `write` handle. Like the compose descriptor this is data-only for
 * the compiler, except the optional `invariant` predicate: a server-side policy
 * check that runs inside the handler transaction and — exactly like
 * `authorize`/`change` on `annotationAction` — must never be serialized into
 * any compiled or browser-visible handle. */
export declare function annotationEntityRemoveAction(options?: any): any;
export declare function validateAnnotatedTextDeclaration(entity: string, field: string, descriptor: any, fields: any): any;
/** Validate the target-dependent half once the application entity registry exists. */
export declare function validateAnnotatedTextEntityActions(entities: Iterable<any>): void;
export declare function annotatedTextDDL(entity: string, field: string, descriptor: any, fields: any): string[];
export declare const ANNOTATED_TEXT_FIELD_KIND_CONTRIBUTION: FieldKindContribution;
export declare function annotatedTextAuthoringStreamDDL(entity: string, field: string): string[];
