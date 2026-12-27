import { randomBytes, randomUUID } from 'node:crypto';
import { hashPasswordAsync, verifyHashAsync } from '../field-strategy.ts';
import { isRecognizedPasswordHash } from '../password-hash.ts';
import { exclusiveTxn, txn } from '../driver.ts';
import { mintToken } from '../entity/schedule-compile.ts';
import { writeQueueForDatabase } from '../pipeline.ts';
import { hashSessionToken, sessionPrincipalFromRow, sessionRowResolver, sessionStatusColumnAvailable, sessionTimestampMs, type SessionLookupRow } from './session.ts';
import type { Principal } from '../principal.ts';

type Statement = { get(...args: unknown[]): any; all(...args: unknown[]): any[]; run(...args: unknown[]): { changes: number | bigint } };
type Database = { prepare(sql: string): Statement; writeCoordinator?: { run<T>(fn: () => T | Promise<T>): Promise<T> } };
type Account = { id: string; username: string; email: string | null; displayName: string | null; name: string | null; image: string | null; phone: string | null; bio: string | null; profile: string | null };
type Session = SessionLookupRow;

export type SessionResolution =
  | { status: 'unknown' }
  | { status: 'expired'; sessionId: string }
  | { status: 'active'; sessionId: string; principal: Principal; expiresAt: number };

export interface NewAccount {
  id: string;
  username: string;
  passwordHash: string;
}

export interface NewSession {
  id: string;
  token: string;
  createdAt: number;
  expiresAt: number;
}

/**
 * Synchronous writes that join the caller's open transaction, so an app commits
 * them together with its own rows. Each is atomic on its own when no
 * transaction is open. An app that runs async transactions on this database
 * calls these while it holds the write queue.
 */
export interface AuthIdentityWrites {
  createAccount(account: NewAccount): Account;
  setPasswordHash(id: string, passwordHash: string): boolean;
  deleteAccount(id: string): boolean;
  createSession(userId: string, session: { expiresAt: number }): NewSession;
  /** Move a live session's expiry later. It never revives or shortens a session. */
  extendSession(sessionId: string, expiresAt: number, now?: number): boolean;
  endSession(token: string): boolean;
  revokeSessions(userId: string, keep?: { exceptSessionId?: string }): number;
}

export interface AuthIdentityApi {
  writes: AuthIdentityWrites;
  /** Pass null for an unknown login name: the check costs the same and fails. */
  verifyPassword(id: string | null, password: string): Promise<boolean>;
  findAccount(id: string): Account | null;
  updateProfile(id: string, profile: Partial<Pick<Account, 'email' | 'displayName' | 'name' | 'image' | 'phone' | 'bio' | 'profile'>>): Promise<Account | null>;
  changePassword(id: string, currentPassword: string, newPassword: string): Promise<boolean>;
  deleteAccount(id: string): Promise<boolean>;
  resolveSession(token: string, now?: number): SessionResolution;
  listSessions(userId: string, now?: number): Array<Pick<Session, 'id' | 'createdAt' | 'expiresAt'>>;
  revokeSession(userId: string, sessionId: string): Promise<boolean>;
}

const ACCOUNT_COLUMNS = 'id, username, email, displayName, name, image, phone, bio, profile';
const PROFILE_COLUMNS = ['email', 'displayName', 'name', 'image', 'phone', 'bio', 'profile'] as const;

// Verified when no account matches, so a miss costs the same as a wrong password.
let decoyHash: Promise<string> | null = null;

function requirePasswordHash(passwordHash: string): void {
  if (!isRecognizedPasswordHash(passwordHash)) throw new TypeError('passwordHash is not a format Workbench can verify');
}

export function createAuthIdentityApi(db: Database): AuthIdentityApi {
  const resolver = sessionRowResolver(db);
  const hasStatusColumn = sessionStatusColumnAvailable(db);
  const transact = <T>(fn: () => T | Promise<T>): Promise<T> => {
    const coordinator = db.writeCoordinator ?? writeQueueForDatabase(db as never);
    const operation = () => txn(db as never, fn) as Promise<T>;
    return coordinator ? coordinator.run(operation) : operation();
  };
  const findAccount = (id: string): Account | null => {
    if (typeof id !== 'string' || !id) return null;
    return (db.prepare(`SELECT ${ACCOUNT_COLUMNS} FROM User WHERE id = ? LIMIT 1`).get(id) as Account | undefined) ?? null;
  };
  const joined = <T>(fn: () => T): T => exclusiveTxn(db as never, fn) as T;
  const userExists = (id: string): boolean => db.prepare('SELECT 1 FROM User WHERE id = ? LIMIT 1').get(id) != null;
  const revokeSessions = (userId: string, exceptSessionId?: string): number =>
    Number(db.prepare("DELETE FROM Session WHERE principalType = 'user' AND principalId = ? AND id IS NOT ?").run(userId, exceptSessionId ?? null).changes);
  const writes: AuthIdentityWrites = {
    createAccount({ id, username, passwordHash }) {
      if (!id || !username) throw new TypeError('account id and username are required');
      requirePasswordHash(passwordHash);
      return joined(() => {
        if (db.prepare('SELECT 1 FROM User WHERE id = ? OR username = ? LIMIT 1').get(id, username) != null) {
          throw Object.assign(new Error('an account with this id or username already exists'), { status: 409 });
        }
        db.prepare('INSERT INTO User (id, username, password) VALUES (?, ?, ?)').run(id, username, passwordHash);
        return findAccount(id)!;
      });
    },
    setPasswordHash(id, passwordHash) {
      requirePasswordHash(passwordHash);
      return joined(() => Number(db.prepare('UPDATE User SET password = ? WHERE id = ?').run(passwordHash, id).changes) > 0);
    },
    deleteAccount(id) {
      return joined(() => {
        if (!userExists(id)) return false;
        revokeSessions(id);
        return Number(db.prepare('DELETE FROM User WHERE id = ?').run(id).changes) > 0;
      });
    },
    createSession(userId, { expiresAt }) {
      const createdAt = Date.now();
      if (!Number.isFinite(expiresAt) || expiresAt <= createdAt) throw new TypeError('expiresAt must be a future epoch-ms number');
      return joined(() => {
        if (!userExists(userId)) throw new Error('cannot create a session for an unknown account');
        const id = randomUUID();
        const token = mintToken();
        db.prepare("INSERT INTO Session (id, token, principalType, principalId, createdAt, expiresAt) VALUES (?, ?, 'user', ?, ?, ?)")
          .run(id, hashSessionToken(token), userId, createdAt, expiresAt);
        return { id, token, createdAt, expiresAt };
      });
    },
    extendSession(sessionId, expiresAt, now = Date.now()) {
      if (!Number.isFinite(expiresAt) || !Number.isFinite(now)) return false;
      return joined(() => Number(db.prepare("UPDATE Session SET expiresAt = ? WHERE id = ? AND principalType = 'user' AND expiresAt > ? AND expiresAt < ?")
        .run(expiresAt, sessionId, now, expiresAt).changes) > 0);
    },
    endSession(token) {
      const row = resolver(token);
      if (!row) return false;
      return joined(() => Number(db.prepare('DELETE FROM Session WHERE id = ?').run(row.id).changes) > 0);
    },
    revokeSessions(userId, keep) {
      if (!userId) return 0;
      return joined(() => revokeSessions(userId, keep?.exceptSessionId));
    },
  };
  return {
    writes,
    async verifyPassword(id, password) {
      if (typeof password !== 'string') return false;
      const row = id ? db.prepare('SELECT password FROM User WHERE id = ? LIMIT 1').get(id) as { password?: string } | undefined : undefined;
      if (row?.password) return verifyHashAsync(password, row.password);
      decoyHash ??= hashPasswordAsync(randomBytes(32).toString('hex'));
      await verifyHashAsync(password, await decoyHash);
      return false;
    },
    findAccount,
    async updateProfile(id, profile) {
      if (!profile || Object.keys(profile).some((key) => !PROFILE_COLUMNS.includes(key as typeof PROFILE_COLUMNS[number]))) {
        throw new TypeError('profile contains unsupported fields');
      }
      const keys = PROFILE_COLUMNS.filter((key) => Object.hasOwn(profile, key));
      if (!keys.length) return findAccount(id);
      if (keys.some((key) => profile[key] !== null && typeof profile[key] !== 'string')) throw new TypeError('profile values must be strings or null');
      await transact(() => {
        db.prepare(`UPDATE User SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((key) => profile[key] ?? null), id);
      });
      return findAccount(id);
    },
    async changePassword(id, currentPassword, newPassword) {
      if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) return false;
      const row = db.prepare('SELECT password FROM User WHERE id = ? LIMIT 1').get(id) as { password?: string } | undefined;
      if (!row || !(await verifyHashAsync(currentPassword, row.password ?? null))) return false;
      const nextHash = await hashPasswordAsync(newPassword);
      return transact(() => {
        const fresh = db.prepare('SELECT password FROM User WHERE id = ? LIMIT 1').get(id) as { password?: string } | undefined;
        if (!fresh || fresh.password !== row.password) return false;
        writes.setPasswordHash(id, nextHash);
        revokeSessions(id);
        return true;
      });
    },
    deleteAccount(id) {
      return transact(() => writes.deleteAccount(id));
    },
    resolveSession(token, now = Date.now()) {
      const row = resolver(token);
      if (!row) return { status: 'unknown' };
      const expiresAt = sessionTimestampMs(row.expiresAt);
      if (expiresAt === null || !Number.isFinite(now) || now >= expiresAt) return { status: 'expired', sessionId: row.id };
      const resolvedPrincipal = sessionPrincipalFromRow(row);
      if (resolvedPrincipal.type === 'anonymous' || resolvedPrincipal.status !== 'active') return { status: 'unknown' };
      return { status: 'active', sessionId: row.id, principal: resolvedPrincipal, expiresAt };
    },
    listSessions(userId, now = Date.now()) {
      if (!userId || !Number.isFinite(now)) return [];
      const statusSelection = hasStatusColumn ? ', status' : '';
      const rows = db.prepare(`SELECT id, principalType, principalId, createdAt, expiresAt${statusSelection} FROM Session WHERE principalType = 'user' AND principalId = ? ORDER BY createdAt DESC`).all(userId) as Session[];
      return rows.filter((row) => {
        const expiresAt = sessionTimestampMs(row.expiresAt);
        const resolvedPrincipal = sessionPrincipalFromRow(row);
        return expiresAt !== null && expiresAt > now && resolvedPrincipal.type === 'user' && resolvedPrincipal.status === 'active';
      });
    },
    revokeSession(userId, sessionId) {
      if (!userId || !sessionId) return Promise.resolve(false);
      return transact(() => Number(db.prepare("DELETE FROM Session WHERE id = ? AND principalType = 'user' AND principalId = ?").run(sessionId, userId).changes) > 0);
    },
  };
}
