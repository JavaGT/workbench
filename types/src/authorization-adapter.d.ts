import type { Capability } from './grant.js';
import { type OperationCategory } from './operation.js';
import { type Principal } from './principal.js';
import type { Gate } from './route-gate.js';
import { type EntityRecord } from './row-grant.js';
import { type AstNode, type ReadScopeTemplate } from './scope-sql.js';
import type { DecisionTraceEntry } from './decision-trace.js';
export type ResourceCategory = 'entity' | 'blob' | 'search' | 'action' | 'subscription' | 'principal' | 'policy';
export type PluginResourceCategory = Exclude<ResourceCategory, 'entity' | 'principal' | 'action'>;
export type AdmissionReasonCode = 'anonymous' | 'principal-status' | 'no-row-scope' | 'no-capability' | 'no-field-access' | 'no-resource' | 'unknown-category' | 'unknown-operation' | 'policy-error';
export interface AdmissionDecision {
    readonly admitted: boolean;
    readonly operation: OperationCategory | null;
    readonly resourceCategory: ResourceCategory;
    readonly resourceId: string | null;
    readonly reasonCode: AdmissionReasonCode | null;
    readonly capabilities: readonly Capability[];
    readonly trace: readonly DecisionTraceEntry[] | null;
}
export type AdmissionOperation = OperationCategory | string;
export interface EntityAdmitInput {
    readonly category: 'entity';
    readonly verb: string;
    readonly principal: Principal;
    readonly entity: EntityRecord;
    readonly row: unknown;
    readonly operation?: AdmissionOperation;
    readonly fieldName?: string;
    readonly capability?: Capability;
    readonly resourceId?: string | null;
}
export interface PrincipalAdmitInput {
    readonly category: 'principal';
    readonly principal: Principal;
    readonly operation?: AdmissionOperation;
    readonly gate?: Gate;
    readonly resourceId?: string | null;
}
export interface RowRequirement {
    readonly entity: EntityRecord;
    readonly verb: string;
    readonly row: unknown;
    readonly capability?: Capability;
}
export interface ActionAdmitInput {
    readonly category: 'action';
    readonly principal: Principal;
    readonly requirements: readonly RowRequirement[];
    readonly operation?: AdmissionOperation;
    readonly resourceId?: string | null;
}
export type AuthorizationDb = {
    prepare(sql: string): {
        run(...params: unknown[]): {
            changes: number | bigint;
        };
        get(...params: unknown[]): unknown;
        all(...params: unknown[]): unknown[];
    };
};
export interface ResourceEntityLike {
    readonly name: string;
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly registry?: Readonly<Record<string, unknown>>;
    readonly readScope?: ReadScopeTemplate | {
        readonly sql: string;
        readonly params: Record<string, unknown>;
        readonly nearest?: ReadScopeTemplate['nearest'];
    };
    readonly scopeAst?: AstNode;
    readonly scopeFilter?: (principal: unknown) => {
        sql: string;
        params: Record<string, unknown>;
    };
    readonly runtime?: {
        readonly db?: AuthorizationDb;
    } | unknown;
}
export interface ResourceAdmitInput {
    readonly category: PluginResourceCategory;
    readonly principal: Principal;
    readonly operation?: AdmissionOperation;
    readonly resourceName: string;
    readonly row?: unknown;
    readonly resourceId?: string | null;
    readonly entity?: ResourceEntityLike;
    readonly db?: AuthorizationDb;
}
export type AdmitInput = EntityAdmitInput | PrincipalAdmitInput | ActionAdmitInput | ResourceAdmitInput;
export interface ResourceRegistration {
    readonly category: PluginResourceCategory;
    readonly name: string;
    readonly scope?: ((ctx: {
        is: unknown;
        fields: unknown;
    }) => unknown) | {
        readonly inherit: unknown;
        readonly via?: unknown;
    };
    readonly fields?: Readonly<Record<string, unknown>>;
    readonly checks?: Readonly<Record<string, (ctx: unknown) => boolean>>;
    readonly registry?: Readonly<Record<string, unknown>>;
    readonly entity?: ResourceEntityLike;
    readonly entityName?: string;
    readonly table?: string;
    readonly db?: AuthorizationDb;
    readonly allowRowScopeFallback?: boolean;
}
export type MayRowFn = (entity: EntityRecord, verb: string, row: unknown, principal: unknown) => Promise<boolean>;
export type MayVerbFn = (entity: EntityRecord, verb: string, row: unknown, principal: unknown) => Promise<boolean>;
export interface AuthorizationAdapterOptions {
    trace?: boolean;
    db?: AuthorizationDb;
    mayRow?: MayRowFn;
    mayVerb?: MayVerbFn;
    fieldCapabilities?: (entity: EntityRecord, fieldName: string, row: unknown, principal: Principal) => Promise<{
        granted: boolean;
        capabilities: readonly Capability[];
    }>;
}
export interface AuthorizationAdapter {
    admit(input: AdmitInput): Promise<AdmissionDecision>;
    registerResource(input: ResourceRegistration): void;
}
export declare function createAuthorizationAdapter(options?: AuthorizationAdapterOptions): AuthorizationAdapter;
