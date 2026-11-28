export type PrincipalType = 'user' | 'link' | 'system' | 'anonymous' | 'apiKey';
export type PrincipalStatus = 'active' | 'disabled' | 'expired' | 'revoked';
export interface PrincipalBase {
    readonly type: PrincipalType;
    readonly id: string | null;
    readonly attributes: Readonly<Record<string, unknown>>;
    readonly status: PrincipalStatus;
}
export interface AnonymousPrincipal extends PrincipalBase {
    readonly type: 'anonymous';
    readonly id: null;
}
export interface AttributedPrincipal extends PrincipalBase {
    readonly type: Exclude<PrincipalType, 'anonymous'>;
    readonly id: string;
}
export type Principal = AnonymousPrincipal | AttributedPrincipal;
export declare class UnknownPrincipalTypeError extends Error {
    constructor(message: string);
}
export declare class UnknownPrincipalStatusError extends Error {
    constructor(message: string);
}
export declare const PRINCIPAL_STATUSES: readonly ["active", "disabled", "expired", "revoked"];
export declare function isPrincipalStatus(value: unknown): value is PrincipalStatus;
export declare function principalKeyOf(value: unknown): string | null;
export interface PrincipalOptions {
    type: Exclude<PrincipalType, 'anonymous' | 'user'>;
    id?: string | null;
    attributes?: Record<string, unknown>;
    status?: PrincipalStatus;
}
export declare function principal(options?: {
    type: 'user';
    id: string;
    attributes?: Record<string, unknown>;
    status?: PrincipalStatus;
}): AttributedPrincipal;
export declare function principal(options: {
    type: 'anonymous';
    id?: null;
    attributes?: Record<string, unknown>;
    status?: PrincipalStatus;
}): AnonymousPrincipal;
export declare function principal(options?: {
    type?: PrincipalType;
    id?: string | null;
    attributes?: Record<string, unknown>;
    status?: PrincipalStatus;
}): Principal;
export declare const anonymous: Principal;
export declare function statusOf(principal: Principal): PrincipalStatus;
export declare function collapseForAdmission(principal: Principal): Principal;
export declare function effectSource(source: string): (ctx: {
    principal?: Principal | null;
}) => boolean;
