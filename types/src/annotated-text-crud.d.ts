/**
 * History-move compensation input discriminator. The retired
 * `ANNOTATED_COMPENSATION_INPUT` Symbol (#145 S5 census) is replaced by this
 * plain-string kind between the kernel's generated `.compensate` translator and
 * this field-owned emitter. It is opaque to applications (history-authored
 * only); the decision to dispatch compensation is the contribution policy's,
 * never an action-name test.
 */
export declare const ANNOTATED_COMPENSATION_INPUT = "workbench.annotated-text-compensation";
/**
 * Build a paste-created annotation effect image directly from the planner's
 * postimage marker. Exported for unit testing; not part of the handler contract.
 */
export declare function createdAnnotationFromMarker(marker: any, descriptor: any): Record<string, unknown>;
export declare function assertV9AnnotatedTextOffsetEditPayload(name: string, fieldName: string, payload: any): any;
export declare function assertAnnotatedTextImportPayload(name: string, fieldName: string, descriptor: any, value: any): Readonly<{
    version: number;
    actor: string;
    blocks: readonly Readonly<{
        id: `${string}-${string}-${string}-${string}-${string}`;
        text: any;
        fields: Readonly<Record<string, any>>;
        measurements: readonly Readonly<{
            id: `${string}-${string}-${string}-${string}-${string}`;
            family: any;
            formatVersion: any;
            payload: any;
        }>[];
    }>[];
}>;
/** Extract and validate annotatedText import fields from a create payload. */
export declare function extractAnnotatedTextCreateImports(name: string, fields: Record<string, any>, fieldsPayload: Record<string, any>): Record<string, any>;
/** Attach initial annotatedText metadata onto a materialized create event data object. */
export declare function attachAnnotatedTextCreateMetadata(fields: Record<string, any>, annotatedImports: Record<string, any>, data: Record<string, any>): void;
/**
 * Register all annotatedText CRUD handlers (retirement, v9 authoring operations,
 * history compensations, and declaration-derived annotation actions) on an
 * entity's generated handler map and cursor policy.
 */
export declare function registerAnnotatedTextCrudHandlers({ record, handlers, cursorPolicy, }: {
    record: any;
    handlers: Record<string, any>;
    cursorPolicy: Record<string, any>;
}): void;
