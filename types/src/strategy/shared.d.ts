import type { AuthorizationAdapter } from '../authorization-adapter.js';
export declare function authorizeFieldOp(record: unknown, fieldName: string, capability: string, row: unknown, principal: unknown, authorization?: AuthorizationAdapter | null): Promise<void>;
export declare function requireFieldDispatch(entityName: string, fieldName: string, dispatch: unknown): void;
interface DispatchInput {
    actionId: string;
    type: string;
    payload: unknown;
    principal?: unknown;
}
interface DispatchResult {
    ok: boolean;
    failure?: unknown;
}
export declare function dispatchFieldMutation({ entityName, fieldName, dispatch, type, payload, principal }: {
    entityName: string;
    fieldName: string;
    dispatch: (input: DispatchInput) => Promise<DispatchResult>;
    type: string;
    payload: unknown;
    principal?: unknown;
}): Promise<DispatchResult>;
export interface MapMutationPayload {
    owner: string;
    member: string;
    role?: unknown;
}
export declare function mapMutationAction({ entityName, fieldName, operation, owner, member, role }: {
    entityName: string;
    fieldName: string;
    operation: string;
    owner: unknown;
    member: unknown;
    role?: unknown;
}): Readonly<{
    type: string;
    payload: Readonly<MapMutationPayload>;
}>;
export {};
