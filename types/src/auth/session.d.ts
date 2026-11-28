import { type Principal } from '../principal.js';
interface RequestLike {
    headers?: {
        cookie?: string;
        authorization?: string;
    };
}
interface SqlStatement {
    run(...params: unknown[]): {
        changes: number | bigint;
    };
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
}
interface SqlDb {
    prepare(sql: string): SqlStatement;
}
export interface SessionLookupRow {
    id: string;
    principalType: string;
    principalId: string;
    createdAt: unknown;
    status?: unknown;
}
export type SessionRowResolver = (plainToken: string) => SessionLookupRow | null;
export declare function sessionRowResolver(db: SqlDb): SessionRowResolver;
export declare function sha256hex(s: string): string;
export declare const DEFAULT_SESSION_DURATION_MS: number;
export declare function hashSessionToken(token: string): string;
export declare const SESSION_COOKIE = "sid";
export declare function parseCookies(header: string | null | undefined): Record<string, string>;
export interface SessionCookieOptions {
    secure?: boolean;
    env?: string;
    /** Cookie lifetime in seconds (emits `Max-Age=<seconds>`). */
    maxAge?: number;
    /** Cookie lifetime in milliseconds (converted to `Max-Age=<seconds>` when `maxAge` is absent). */
    ttlMs?: number;
}
export declare function sessionCookie(token: string, { secure, env, maxAge, ttlMs }?: SessionCookieOptions): string;
export declare function sessionTokenOf(req: RequestLike): string | undefined;
export declare function sessionCreatedAtMs(value: unknown): number | null;
export declare function sessionPrincipalOf(db: SqlDb, { durationMs, now }?: {
    durationMs?: number;
    now?: () => number;
}): (req: RequestLike) => Principal;
export declare function isValidApiKeyEntityName(value: unknown): value is string;
export declare function isReservedApiKeyEntityName(entityName: string): boolean;
export declare function isValidApiKeyRole(value: unknown): value is string;
export declare function apiKeyPrincipalOf(db: SqlDb): (req: RequestLike) => Principal;
export {};
