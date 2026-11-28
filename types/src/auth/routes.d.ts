import { SESSION_COOKIE } from './session.js';
import { type LoginChallengeStore } from './login-challenge.js';
import { type DbHandle } from '../driver.js';
import type { Principal } from '../principal.js';
export interface AuthEmailSeamLike {
    send?: (app: any, payload: {
        to: string;
        subject: string;
        body: string;
    }) => void;
    transport?: (payload: {
        to: string;
        subject: string;
        body: string;
    }) => unknown;
}
export interface PasswordResetEmailContext {
    user: {
        id: string;
        username: string | null;
        email: string | null;
    };
    to: string;
    token: string;
    expiresAt: number;
}
export interface AuthRoutesOptions {
    secure?: boolean;
    identifyBy?: string[];
    /** Reject a registration, password change, or password reset shorter than this many characters. Defaults to 8. */
    minimumPasswordLength?: number;
    /** Session lifetime in milliseconds, also emitted as cookie `Max-Age`. */
    sessionDurationMs?: number;
    /** TOTP issuer embedded in `otpauth://` enrollment URIs. Defaults to `'workbench'`. */
    totpIssuer?: string;
    /** Require WebAuthn User Verification (UV, bit 0x04) on passkey login. Defaults to `true`. */
    requireUserVerification?: boolean;
    /** Optional custom pending-login challenge store. */
    loginChallengeStore?: LoginChallengeStore;
    /** Optional email seam used to deliver password-reset tokens. */
    emailSeam?: AuthEmailSeamLike;
    /** Optional app handle passed to `emailSeam.send(app, ...)` when jobs are configured. */
    app?: any;
    /** Optional callback invoked to deliver password-reset tokens. */
    sendPasswordResetEmail?: (ctx: PasswordResetEmailContext) => unknown | Promise<unknown>;
    /** Password-reset token lifetime in milliseconds. Defaults to 1 hour. */
    passwordResetTtlMs?: number;
    /** Optional server-configured policy authorizing scoped/role-bearing API keys. */
    authorizeApiKey?: (ctx: {
        principal: Principal;
        entityName: string | null;
        role: string | null;
    }) => boolean | Promise<boolean>;
    entities?: Record<string, any> | null;
    db?: DbHandle | null;
}
export declare function authRoutes({ secure, identifyBy, minimumPasswordLength, sessionDurationMs, totpIssuer, requireUserVerification, loginChallengeStore: suppliedLoginStore, emailSeam, app: emailApp, sendPasswordResetEmail, passwordResetTtlMs, authorizeApiKey, entities, db: maybeDb, }?: AuthRoutesOptions): import("../router.js").Mountable;
export { SESSION_COOKIE };
