import '../annotated-text-field.ts';
import { ANNOTATED_COMPENSATION_INPUT, assertV9AnnotatedTextOffsetEditPayload, createdAnnotationFromMarker } from '../annotated-text-crud.js';
export declare const CRUD_CURSOR_POLICY: unique symbol;
export { ANNOTATED_COMPENSATION_INPUT, assertV9AnnotatedTextOffsetEditPayload, createdAnnotationFromMarker, };
/** Prefer the dispatch scope when it is the inherited parent shell for this row. */
export declare function resolveGeneratedEventScope(record: any, { id, row, payload, scope }: any): string;
export declare function materializeCreateDefaults(record: any, payload: any): any;
export declare function createCrudHandlers({ record, sideTableStrategyEntries, conditionalHistory, conditionalCreateHistory }: {
    record: any;
    sideTableStrategyEntries: any[];
    conditionalHistory?: boolean;
    conditionalCreateHistory?: boolean;
}): any;
