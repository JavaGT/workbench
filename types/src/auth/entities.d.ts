import { type RuntimeGrantClause } from '../scope.js';
import type { Principal } from '../principal.js';
export declare const User: import("../entity/compile.js").CompiledEntity<import("../entity/compile.js").EntityRowOf<{
    readonly username: import("../field.js").FieldDescriptor<string, "required">;
    readonly password: import("../field.js").FieldDescriptor<unknown, "required">;
    readonly email: import("../field.js").FieldDescriptor<string, "optional">;
    readonly displayName: import("../field.js").FieldDescriptor<string, "optional">;
    readonly name: import("../field.js").FieldDescriptor<string, "optional">;
    readonly image: import("../field.js").FieldDescriptor<string, "optional">;
    readonly phone: import("../field.js").FieldDescriptor<string, "optional">;
    readonly bio: import("../field.js").FieldDescriptor<string, "optional">;
    readonly failedLoginAttempts: import("../field.js").FieldDescriptor<number, "optional">;
    readonly lockedUntil: import("../field.js").FieldDescriptor<number, "optional">;
    readonly grant: () => RuntimeGrantClause[];
}>>;
interface SessionMintContext {
    insert(payload: Record<string, unknown>): unknown;
    mintToken(): string;
}
interface SessionPayload {
    userId?: unknown;
    kind?: string;
    token?: unknown;
}
declare function mintSession(payload: SessionPayload | null | undefined, { insert, mintToken }: SessionMintContext): unknown;
export declare const Session: import("../entity/compile.js").CompiledEntity<import("../entity/compile.js").EntityRowOf<{
    readonly token: import("../field.js").FieldDescriptor<string, "required">;
    readonly principalType: import("../field.js").FieldDescriptor<string, "required">;
    readonly principalId: import("../field.js").FieldDescriptor<string, "required">;
    readonly createdAt: import("../field.js").FieldDescriptor<string, "required">;
    readonly checks: {
        expiryReaper: ({ principal }: {
            principal?: Principal | null;
        }) => boolean;
    };
    readonly grant: () => RuntimeGrantClause[];
    readonly create: typeof mintSession;
    readonly schedule: {
        remove: import("../schedule.js").ScheduleAfterDescriptor;
    };
}>>;
export declare const Inbox: import("../entity/compile.js").CompiledEntity<import("../entity/compile.js").EntityRowOf<{
    readonly recipient: import("../field.js").FieldDescriptor<string, "required">;
    readonly doc: import("../field.js").FieldDescriptor<string, "required">;
    readonly kind: import("../field.js").FieldDescriptor<string, "required">;
    readonly checks: {
        effectMutation: ({ principal }: {
            principal?: Principal | null;
        }) => boolean;
    };
    readonly grant: () => RuntimeGrantClause[];
    readonly admitsEffects: () => true;
}>>;
interface InsertContext {
    insert(payload: Record<string, unknown>): unknown;
}
interface InvitationPayload {
    token?: string;
    targetEntity: string;
    targetId: string;
    role: string;
    targetUser?: unknown;
    maxUses?: unknown;
    expiresAt?: unknown;
    createdBy: unknown;
}
declare function mintInvitation(payload: InvitationPayload, { insert }: InsertContext): unknown;
export declare const Invitation: import("../entity/compile.js").CompiledEntity<import("../entity/compile.js").EntityRowOf<{
    readonly token: import("../field.js").FieldDescriptor<string, "required">;
    readonly targetEntity: import("../field.js").FieldDescriptor<string, "required">;
    readonly targetId: import("../field.js").FieldDescriptor<string, "required">;
    readonly role: import("../field.js").FieldDescriptor<string, "required">;
    readonly targetUser: import("../field.js").FieldDescriptor<string, "required">;
    readonly maxUses: import("../field.js").FieldDescriptor<number, "required">;
    readonly useCount: import("../field.js").FieldDescriptor<number, "required">;
    readonly expiresAt: import("../field.js").FieldDescriptor<number, "required">;
    readonly createdBy: import("../field.js").FieldDescriptor<string, "required">;
    readonly createdAt: import("../field.js").FieldDescriptor<string, "required">;
    readonly grant: () => RuntimeGrantClause[];
    readonly create: typeof mintInvitation;
}>>;
export declare const Credential: import("../entity/compile.js").CompiledEntity<import("../entity/compile.js").EntityRowOf<{
    readonly credentialId: import("../field.js").FieldDescriptor<string, "required">;
    readonly publicKey: import("../field.js").FieldDescriptor<string, "required">;
    readonly userId: import("../field.js").FieldDescriptor<string, "required">;
    readonly signCount: import("../field.js").FieldDescriptor<number, "required">;
    readonly name: import("../field.js").FieldDescriptor<string, "required">;
    readonly transports: import("../field.js").FieldDescriptor<string, "required">;
    readonly backedUp: import("../field.js").FieldDescriptor<number, "required">;
    readonly createdAt: import("../field.js").FieldDescriptor<string, "required">;
    readonly grant: () => RuntimeGrantClause[];
}>>;
interface ApiKeyPayload {
    name: string;
    entityName?: unknown;
    role?: unknown;
    createdBy: unknown;
    expiresAt?: unknown;
}
declare function mintApiKey(payload: ApiKeyPayload, { insert }: InsertContext): unknown;
export declare const ApiKey: import("../entity/compile.js").CompiledEntity<import("../entity/compile.js").EntityRowOf<{
    readonly tokenHash: import("../field.js").FieldDescriptor<string, "required">;
    readonly prefix: import("../field.js").FieldDescriptor<string, "required">;
    readonly name: import("../field.js").FieldDescriptor<string, "required">;
    readonly entityName: import("../field.js").FieldDescriptor<string, "required">;
    readonly role: import("../field.js").FieldDescriptor<string, "required">;
    readonly createdBy: import("../field.js").FieldDescriptor<string, "required">;
    readonly expiresAt: import("../field.js").FieldDescriptor<number, "required">;
    readonly createdAt: import("../field.js").FieldDescriptor<string, "required">;
    readonly grant: () => RuntimeGrantClause[];
    readonly create: typeof mintApiKey;
}>>;
interface TotpPayload {
    username: string;
    userId: unknown;
    issuer?: string;
}
declare function enrollTotp(payload: TotpPayload, { insert }: InsertContext): unknown;
export declare const TwoFactor: import("../entity/compile.js").CompiledEntity<import("../entity/compile.js").EntityRowOf<{
    readonly userId: import("../field.js").FieldDescriptor<string, "required">;
    readonly secret: import("../field.js").FieldDescriptor<string, "required">;
    readonly backupCodes: import("../field.js").FieldDescriptor<string, "required">;
    readonly enabled: import("../field.js").FieldDescriptor<number, "required">;
    readonly verifiedAt: import("../field.js").FieldDescriptor<string, "required">;
    readonly totpFailedAttempts: import("../field.js").FieldDescriptor<number, "optional">;
    readonly totpLockedUntil: import("../field.js").FieldDescriptor<number, "optional">;
    readonly lastTotpCounter: import("../field.js").FieldDescriptor<number, "optional">;
    readonly grant: () => RuntimeGrantClause[];
    readonly create: typeof enrollTotp;
}>>;
export {};
