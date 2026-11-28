import { rowCapabilities } from '../row-grant.js';
import type { StatementLike } from '../http-crud-dispatch.js';
import type { FieldDescriptor } from '../field-strategy.js';
import type { WorkbenchFailure } from '../outcome.js';
import type { Principal } from '../principal.js';
export { admitInvitationAcceptance } from './invitation-acceptance-authority.js';
interface InvitationDb {
    prepare(sql: string): StatementLike;
}
interface InvitationTargetEntity {
    name: string;
    fields: Record<string, InvitationFieldDescriptor>;
    findById(id: unknown): unknown;
    deserializeRow(row: unknown): Record<string, unknown>;
    scopeFilter(principal: Principal): {
        sql: string;
        params: Record<string, unknown>;
    };
    [key: string]: unknown;
}
interface InvitationFieldDescriptor extends FieldDescriptor {
    of?: {
        type?: string;
        target?: unknown;
    };
    roles?: string[];
    access?: unknown;
}
interface InvitationRuntime {
    db?: InvitationDb;
    entityOf(target: unknown): InvitationTargetEntity;
    batch<T>(thunk: () => T, options?: {
        principal?: object;
    }): Promise<InvitationBatchResult>;
}
interface InvitationBatchResult {
    ok: boolean;
    failure?: WorkbenchFailure;
    events: Array<{
        type: string;
        data?: Record<string, unknown> | null;
    }>;
}
interface InvitationRow {
    id: string;
    token: string;
    targetEntity: string;
    targetId: string;
    role: string;
    targetUser: string | null;
    maxUses: number | null;
    useCount: number;
    expiresAt: number | null;
    createdAt: unknown;
    [key: string]: unknown;
}
interface InvitationFacade {
    name: string;
    runtime?: InvitationRuntime;
    token: {
        is(value: unknown): unknown;
    };
    findOne(predicate: unknown): InvitationRow | null;
    findById(id: unknown): InvitationRow | null;
    hydrate(row: Record<string, unknown>): InvitationRow;
}
interface CreateInvitationParams {
    targetEntity: unknown;
    targetId: unknown;
    role: unknown;
    targetUser?: unknown;
    maxUses?: unknown;
    expiresAt?: unknown;
    principal: Principal;
}
interface CreateInvitationApiOptions {
    Invitation?: InvitationFacade | null;
    db?: unknown;
}
export interface InvitationApi {
    createInvitation(params: CreateInvitationParams): Promise<InvitationRow>;
    acceptInvitation(token: string, user: Principal): Promise<{
        targetEntity: string;
        targetId: string;
        role: string;
    }>;
    rejectInvitation(token: string, user: Principal): Promise<void>;
    listInvitationsForUser(user: Principal): InvitationRow[];
}
export declare function isInvitationCreationAuthority(principal: object | null | undefined): boolean;
export declare function rowAdminAuthority(entity: Parameters<typeof rowCapabilities>[0], row: Record<string, unknown>, principal: Principal): Promise<{
    admin: boolean;
    capabilities: Set<string>;
}>;
export declare function admitInvitationCreation({ Invitation, event, principal }: {
    Invitation?: InvitationFacade | null;
    event?: {
        data?: Record<string, unknown> | null;
    } | null;
    principal: Principal;
}): Promise<boolean>;
export declare function createInvitationApi({ Invitation, db: suppliedDb }?: CreateInvitationApiOptions): InvitationApi;
