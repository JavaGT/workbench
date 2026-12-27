// password-hash.ts — the one owner of stored password hash formats.
//
// A hash field writes its plaintext through hashPasswordSync or
// hashPasswordAsync, and a login compares a candidate through verifyHash or
// verifyHashAsync. Both sides read the same format rules from this module.
//
// New passwords are written as argon2id with Scope's parameters, so accounts
// moved to Workbench keep the same hashing policy. Stored forms accepted by
// verification:
//   - argon2id `$argon2id$...` PHC string (Scope's format, adopted accounts)
//   - native scrypt `scrypt:<saltHex>:<digestHex>` (written before argon2id)
//   - legacy better-auth `<saltHex>:<digestHex>` (hash-compat.ts bridge)
// Any other stored value fails closed: verification returns false.

import { scrypt, scryptSync, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { tryBetterAuthHash } from './hash-compat.ts';

// The slice of Bun's password API this module uses (Workbench runs on Bun).
// Declared here because the project does not install @types/bun.
declare const Bun: {
  password: {
    hash(plaintext: string, options: object): Promise<string>;
    hashSync(plaintext: string, options: object): string;
    verify(plaintext: string, hash: string): Promise<boolean>;
    verifySync(plaintext: string, hash: string): boolean;
  };
};

const ARGON2ID_PREFIX = '$argon2id$';
const ARGON2ID_OPTIONS = Object.freeze({ algorithm: 'argon2id' as const, memoryCost: 65536, timeCost: 2 });
const NATIVE_SCRYPT_PREFIX = 'scrypt:';
const LEGACY_HEX_HASH_RE = /^[0-9a-f]+:[0-9a-f]{128}$/i;

function scryptAsync(
  password: string,
  salt: Buffer | string,
  keylen: number,
  options?: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const callback = (err: Error | null, derivedKey: Buffer) => {
      if (err) reject(err);
      else resolve(derivedKey);
    };
    if (options) scrypt(password, salt, keylen, options, callback);
    else scrypt(password, salt, keylen, callback);
  });
}

function parsePrefixedNativeHash(stored: string): { salt: Buffer; expected: Buffer } | null {
  const body = stored.slice(NATIVE_SCRYPT_PREFIX.length);
  const sep = body.indexOf(':');
  if (sep <= 0) return null;
  const saltHex = body.slice(0, sep);
  const expectedHex = body.slice(sep + 1);
  if (saltHex.length === 0 || saltHex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(saltHex)) return null;
  if (expectedHex.length !== 128 || !/^[0-9a-f]+$/i.test(expectedHex)) return null;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (salt.length === 0 || expected.length !== 64) return null;
  return { salt, expected };
}

function parseLegacyHexHash(stored: string): { saltHex: string; salt: Buffer; expected: Buffer } | null {
  if (!LEGACY_HEX_HASH_RE.test(stored)) return null;
  const sep = stored.indexOf(':');
  const saltHex = stored.slice(0, sep);
  if (saltHex.length === 0 || saltHex.length % 2 !== 0) return null;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(stored.slice(sep + 1), 'hex');
  if (salt.length === 0 || expected.length !== 64) return null;
  return { saltHex, salt, expected };
}

// hashPasswordSync(plaintext) — the synchronous writer behind a hash() field's
// serialize. Writes argon2id (see the module header).
export function hashPasswordSync(plaintext: string): string {
  return Bun.password.hashSync(plaintext, ARGON2ID_OPTIONS);
}

// hashPasswordAsync(plaintext) — non-blocking writer for login/register routes.
// Writes argon2id without blocking the event loop.
export async function hashPasswordAsync(plaintext: string): Promise<string> {
  return Bun.password.hash(plaintext, ARGON2ID_OPTIONS);
}

// Argon2id verification. Bun throws on a malformed PHC string; that is a failed
// check, never an error on the login path.
function verifyArgon2idSync(candidate: string, stored: string): boolean {
  try {
    return Bun.password.verifySync(candidate, stored);
  } catch {
    return false;
  }
}

async function verifyArgon2id(candidate: string, stored: string): Promise<boolean> {
  try {
    return await Bun.password.verify(candidate, stored);
  } catch {
    return false;
  }
}

// verifyHash(candidate, stored) — the one-way check behind a hydrated hash
// field's `.verify(plaintext)`. Recomputes scrypt over the candidate with the
// stored salt and compares in constant time. Fail closed: a missing/malformed
// stored cell, or a non-string candidate, is `false` (never a thrown 500 on the
// login path, never a permissive default).
//
// Format gating: prefixed `scrypt:<saltHex>:<digestHex>` hashes execute exactly
// one native scrypt run and never fall back to better-auth's legacy profile.
// Only unprefixed legacy `hexSalt:hexDigest` cells are eligible for the
// better-auth fallback.
export function verifyHash(candidate: unknown, stored: unknown): boolean {
  if (typeof candidate !== 'string' || typeof stored !== 'string') return false;
  if (stored.startsWith(ARGON2ID_PREFIX)) return verifyArgon2idSync(candidate, stored);
  if (stored.startsWith(NATIVE_SCRYPT_PREFIX)) {
    const parsed = parsePrefixedNativeHash(stored);
    if (!parsed) return false;
    const actual = scryptSync(candidate, parsed.salt, parsed.expected.length);
    return timingSafeEqual(actual, parsed.expected);
  }
  const legacy = parseLegacyHexHash(stored);
  if (!legacy) return false;
  const actual = scryptSync(candidate, legacy.salt, legacy.expected.length);
  if (timingSafeEqual(actual, legacy.expected)) return true;

  return tryBetterAuthHash(candidate, stored, legacy.expected);
}

// verifyHashAsync(candidate, stored) — non-blocking counterpart to verifyHash
// using promisified crypto.scrypt so login routes do not block the event loop.
export async function verifyHashAsync(candidate: unknown, stored: unknown): Promise<boolean> {
  if (typeof candidate !== 'string' || typeof stored !== 'string') return false;
  if (stored.startsWith(ARGON2ID_PREFIX)) return verifyArgon2id(candidate, stored);
  if (stored.startsWith(NATIVE_SCRYPT_PREFIX)) {
    const parsed = parsePrefixedNativeHash(stored);
    if (!parsed) return false;
    const actual = await scryptAsync(candidate, parsed.salt, parsed.expected.length);
    return timingSafeEqual(actual, parsed.expected);
  }
  const legacy = parseLegacyHexHash(stored);
  if (!legacy) return false;
  const actual = await scryptAsync(candidate, legacy.salt, legacy.expected.length);
  if (timingSafeEqual(actual, legacy.expected)) return true;

  const legacyDigest = await scryptAsync(candidate.normalize('NFKC'), legacy.saltHex, legacy.expected.length,
    { N: 16384, r: 16, p: 1, maxmem: 128 * 16384 * 16 * 2 });
  return timingSafeEqual(legacyDigest, legacy.expected);
}

export const verifyAsync = verifyHashAsync;

// Format check only: true when verifyHash can read the stored value. It never
// checks a password. Adoption uses it to refuse unreadable hashes before writing.
const ARGON2ID_PHC_RE = /^\$argon2id\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/;
export function isRecognizedPasswordHash(stored: unknown): boolean {
  if (typeof stored !== 'string') return false;
  if (stored.startsWith(ARGON2ID_PREFIX)) return ARGON2ID_PHC_RE.test(stored);
  if (stored.startsWith(NATIVE_SCRYPT_PREFIX)) return parsePrefixedNativeHash(stored) !== null;
  return parseLegacyHexHash(stored) !== null;
}
