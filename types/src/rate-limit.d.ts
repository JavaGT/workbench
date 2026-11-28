export type RateLimitScope = 'ip' | 'session';
export type RateLimitResult = {
    allowed: boolean;
    retryAfterMs: number;
    limit: number;
    scope: RateLimitScope;
};
export type RateLimitOptions = {
    ip: {
        windowMs: number;
        max: number;
    };
    session?: {
        windowMs: number;
        max: number;
    } | null;
    local?: {
        windowMs: number;
        max: number;
    } | null;
    now?: () => number;
};
export type KeyedRateLimitResult = {
    allowed: boolean;
    retryAfterMs: number;
    limit: number;
};
export interface KeyedRateLimiter {
    check(key: string): KeyedRateLimitResult;
}
export type KeyedRateLimitOptions = {
    windowMs: number;
    max: number;
    now?: () => number;
};
export declare function createRateLimiter({ ip: { windowMs: ipWindowMs, max: ipMax }, session, local, now }?: RateLimitOptions): {
    check(input: {
        ip: string;
        sessionId?: string;
    }): RateLimitResult;
};
/**
 * Classify a peer IP as "trusted local" — loopback or private-network address.
 * Covers the address forms Node's HTTP server reports for a local peer:
 * `127.0.0.1`, `::1`, the IPv4-mapped `::ffff:127.0.0.1`, RFC1918 private
 * ranges (`10/8`, `172.16/12`, `192.168/16`), and the IPv6 unique-local
 * (`fc00::/7`) and link-local (`fe80::/10`) ranges. Public / remote addresses
 * return false, so the production edge budget is never weakened for them.
 */
export declare function isTrustedLocalPeer(ip: string): boolean;
export declare function createKeyedRateLimiter({ windowMs, max, now }?: KeyedRateLimitOptions): KeyedRateLimiter;
