// Auth rate limits: how many sign-in, sign-up and reset attempts one caller may
// make in a window. Three windows apply:
//   - client address: the caller's IP
//   - identity: the username or email typed, lowercased and hashed before use
//   - account: the user id, once the account is known
//
// An attempt is counted only when every window it touches has room. If one is
// full, nothing is counted and the caller gets a 429 with a retry time. A
// successful sign-in gives its count back, so only failed attempts add up.
//
// Trusted proxy hops: `trustedProxyHops` says how many proxies sit between the
// internet and this app. The client address is then the X-Forwarded-For entry that
// many hops in from the right. With 0 hops the header is ignored, so a caller
// cannot pick its own address. A header with too few entries also falls back to
// the socket address.

import { createKeyedRateLimiter, type KeyedRateLimiter } from '../rate-limit.ts';
import { sha256hex } from './session.ts';

export interface AuthRateLimitOptions {
  /** Window length in milliseconds. Defaults to 60 000. */
  windowMs?: number;
  /** Attempts allowed per client address in a window. Defaults to 30. */
  maxPerIp?: number;
  /** Attempts allowed per identity (username or email) in a window. Defaults to 10. */
  maxPerIdentity?: number;
  /** Attempts allowed per account in a window. Defaults to 120. */
  maxPerAccount?: number;
  /** Proxies in front of the app whose X-Forwarded-For entries are trusted. Defaults to 0. */
  trustedProxyHops?: number;
  now?: () => number;
}

// The parts of a route request the limits read. `raw` is the Node request, which
// holds the socket address.
export interface AuthRateRequest {
  raw?: { socket?: { remoteAddress?: string } };
  headers?: Record<string, string | string[] | undefined>;
}

export interface AuthRateRefusal {
  status: 429;
  message: string;
}

export interface AuthRateLimiter {
  /** Counts one attempt for the caller and identity. Returns a refusal, or null to go on. */
  admit(req: AuthRateRequest, identity: unknown): AuthRateRefusal | null;
  /** Counts one attempt against an account. Returns a refusal, or null to go on. */
  admitAccount(accountId: string): AuthRateRefusal | null;
  /** Gives back the attempts counted for a successful sign-in. */
  forgive(req: AuthRateRequest, identity: unknown, accountId: string): void;
}

// The client address the limits key on. See the module note for hops.
function clientAddress(req: AuthRateRequest, trustedProxyHops: number): string | undefined {
  const socketAddress = req.raw?.socket?.remoteAddress;
  if (trustedProxyHops === 0) return socketAddress;
  const raw = req.headers?.['x-forwarded-for'];
  const header = Array.isArray(raw) ? raw.join(',') : raw;
  if (typeof header !== 'string') return socketAddress;
  const entries = header.split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  const index = entries.length - trustedProxyHops;
  return index >= 0 ? entries[index] : socketAddress;
}

export function createAuthRateLimiter(options: AuthRateLimitOptions = {}): AuthRateLimiter {
  const {
    windowMs = 60_000,
    maxPerIp = 30,
    maxPerIdentity = 10,
    maxPerAccount = 120,
    trustedProxyHops = 0,
    now = Date.now,
  } = options;
  if (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 0) {
    throw new Error('rateLimit.trustedProxyHops must be a whole number, 0 or more');
  }
  const windows = {
    ip: createKeyedRateLimiter({ windowMs, max: maxPerIp, now }),
    identity: createKeyedRateLimiter({ windowMs, max: maxPerIdentity, now }),
    account: createKeyedRateLimiter({ windowMs, max: maxPerAccount, now }),
  };

  // The (window, key) pairs one attempt touches. Identities are hashed so raw
  // emails never sit in memory as bucket keys.
  function targets(ip: string | undefined, identity: unknown, accountId?: string): Array<[KeyedRateLimiter, string]> {
    const pairs: Array<[KeyedRateLimiter, string]> = [];
    if (ip !== undefined) pairs.push([windows.ip, ip]);
    if (typeof identity === 'string' && identity.trim().length > 0) {
      pairs.push([windows.identity, sha256hex(identity.trim().toLowerCase())]);
    }
    if (accountId !== undefined) pairs.push([windows.account, accountId]);
    return pairs;
  }

  // All-or-nothing: read every window first, then count only when all have room.
  function admitTargets(pairs: Array<[KeyedRateLimiter, string]>): AuthRateRefusal | null {
    let retryAfterMs = 0;
    for (const [limiter, key] of pairs) {
      const verdict = limiter.peek(key);
      if (!verdict.allowed) retryAfterMs = Math.max(retryAfterMs, verdict.retryAfterMs);
    }
    if (retryAfterMs > 0) {
      const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
      return { status: 429, message: `too many attempts; try again in ${seconds} seconds` };
    }
    for (const [limiter, key] of pairs) limiter.check(key);
    return null;
  }

  return Object.freeze({
    admit(req: AuthRateRequest, identity: unknown) {
      return admitTargets(targets(clientAddress(req, trustedProxyHops), identity));
    },
    admitAccount(accountId: string) {
      return admitTargets(targets(undefined, undefined, accountId));
    },
    forgive(req: AuthRateRequest, identity: unknown, accountId: string) {
      for (const [limiter, key] of targets(clientAddress(req, trustedProxyHops), identity, accountId)) {
        limiter.refund(key);
      }
    },
  });
}
