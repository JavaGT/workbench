import type { Capability } from './grant.js';
import type { EntityRecord } from './row-grant.js';
import type { AuthorizationAdapter } from './authorization-adapter.js';
export declare function mayReadField(entity: EntityRecord, fieldName: string, row: unknown, principal: unknown, authorization?: AuthorizationAdapter | null): Promise<boolean>;
export declare function readableFieldNames(entity: EntityRecord, row: unknown, principal: unknown, authorization?: AuthorizationAdapter | null): Promise<Set<string>>;
export declare function annotatedTextDeniedPlaceholder(): Readonly<Record<string, unknown>>;
export interface RowTransitionRequest {
    entity: EntityRecord;
    principal: unknown;
    verb: string;
    before: unknown;
    after?: unknown | null;
    fieldName?: string;
    capability?: Capability;
    authorization?: AuthorizationAdapter | null;
}
export declare function admitRowTransition(request: RowTransitionRequest): Promise<boolean>;
export interface InferenceFieldRequest {
    sort?: Iterable<string>;
    filter?: Iterable<string>;
    count?: Iterable<string>;
}
export declare function admitInferenceFields(entity: EntityRecord, row: unknown, principal: unknown, request: InferenceFieldRequest | null | undefined, authorization?: AuthorizationAdapter | null): Promise<{
    admitted: boolean;
}>;
