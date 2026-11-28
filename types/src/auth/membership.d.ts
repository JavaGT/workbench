import type { AstNode, ReadScopeTemplate } from '../scope-sql.js';
import type { RuntimeGrantClause } from '../scope.js';
import type { Capability, GrantDecision } from '../grant.js';
import type { FieldDescriptor } from '../field-strategy.js';
export declare const OWNER_CAPABILITIES: readonly Capability[];
interface MembershipRoleConfig {
    field?: {
        name?: string;
        role?: string | string[];
    };
    can: Capability[];
}
type MembershipConfig = Record<string, MembershipRoleConfig>;
interface MembershipFieldMapping {
    fieldName: string;
    dbRoles: string[];
    capabilities: Capability[];
}
interface MembershipCheckEntry {
    harvest: () => AstNode;
    run: (ctx: {
        entity: {
            id: unknown;
        };
        principal: {
            id: unknown;
        };
        runtime: MembershipRunRuntime;
    }) => boolean;
}
interface MembershipRunRuntime {
    db: {
        prepare(sql: string): {
            get(params: Record<string, unknown>): unknown;
        };
    };
}
interface MembershipEntityRecord {
    name: string;
    fields: Record<string, FieldDescriptor>;
    grant?: unknown;
    registry?: Record<string, {
        harvest?: unknown;
    }>;
    readScope?: {
        sql: string;
        params: Record<string, unknown>;
        nearest?: ReadScopeTemplate['nearest'];
    };
    scopeAst?: unknown;
    scopeFilter?: (principal: unknown) => {
        sql: string;
        params: Record<string, unknown>;
    };
}
export declare function compileMembershipAuthz(entityName: string, fields: Record<string, FieldDescriptor>, config: MembershipConfig): {
    grant: () => RuntimeGrantClause[];
    checks: Record<string, MembershipCheckEntry>;
    fieldMappings: Map<string, MembershipFieldMapping>;
    scopePredicate: ({ is }: {
        is: unknown;
    }) => AstNode;
    canBody: ({ is }: {
        is: unknown;
    }) => Promise<GrantDecision>;
    hasOwner: boolean;
};
export declare function membership(entityRecord: MembershipEntityRecord, config: MembershipConfig): MembershipEntityRecord;
export {};
