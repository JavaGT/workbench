import { type Principal } from '../principal.js';
interface InvitationAcceptanceDetails extends Record<string, unknown> {
    targetEntity: string;
    fieldName: string;
    mapOperation: string;
    targetId: string;
    memberId: string;
    role: string;
    invitationId: string;
    invitationOperation: 'update' | 'remove';
    useCount: unknown;
}
interface InvitationAcceptanceEvent {
    handle?: {
        entity?: string;
        field?: string;
        kind?: string;
        nativeName?: string;
    };
    data?: Record<string, unknown> | null;
}
export declare function isDeclaredInvitationRole(role: unknown, declaredRoles: readonly unknown[] | null | undefined): role is string;
export declare function mintInvitationUserAuthority(user: Principal | null | undefined): Principal | null;
export declare function invitationAcceptancePrincipal(user: Principal | null | undefined): Principal | null;
export declare function authorizeInvitationAcceptance(authority: object, details: InvitationAcceptanceDetails, declaredRoles: readonly string[]): boolean;
export declare function admitInvitationAcceptance({ event, principal }: {
    event: InvitationAcceptanceEvent | null | undefined;
    principal: object;
}): boolean;
export declare function admitsInvitationRemoval(principal: object, invitationId: unknown): boolean;
export {};
