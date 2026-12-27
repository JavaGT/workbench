import { hashPasswordAsync, verifyHashAsync } from '../field-strategy.ts';
import { txn } from '../driver.ts';
import { writeQueueForDatabase } from '../pipeline.ts';
import { sessionPrincipalFromRow, sessionRowResolver, sessionStatusColumnAvailable, sessionTimestampMs, type SessionLookupRow } from './session.ts';
import type { Principal } from '../principal.ts';

type Statement = { get(...args: unknown[]): any; all(...args: unknown[]): any[]; run(...args: unknown[]): { changes: number | bigint } };
type Database = { prepare(sql: string): Statement; writeCoordinator?: { run<T>(fn: () => T | Promise<T>): Promise<T> } };
type Account = { id: string; username: string; email: string | null; displayName: string | null; name: string | null; image: string | null; phone: string | null; bio: string | null; profile: string | null };
type Session = SessionLookupRow;

export type SessionResolution =
  | { status: 'unknown' }
  | { status: 'expired'; sessionId: string }
  | { status: 'active'; sessionId: string; principal: Principal };

export interface AuthIdentityApi {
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
  return {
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
        db.prepare('UPDATE User SET password = ? WHERE id = ?').run(nextHash, id);
        db.prepare("DELETE FROM Session WHERE principalType = 'user' AND principalId = ?").run(id);
        return true;
      });
    },
    deleteAccount(id) {
      return transact(() => {
        const found = db.prepare('SELECT id FROM User WHERE id = ? LIMIT 1').get(id);
        if (!found) return false;
        db.prepare("DELETE FROM Session WHERE principalType = 'user' AND principalId = ?").run(id);
        return Number(db.prepare('DELETE FROM User WHERE id = ?').run(id).changes) > 0;
      });
    },
    resolveSession(token, now = Date.now()) {
      const row = resolver(token);
      if (!row) return { status: 'unknown' };
      const expiresAt = sessionTimestampMs(row.expiresAt);
      if (expiresAt === null || !Number.isFinite(now) || now >= expiresAt) return { status: 'expired', sessionId: row.id };
      const resolvedPrincipal = sessionPrincipalFromRow(row);
      if (resolvedPrincipal.type === 'anonymous' || resolvedPrincipal.status !== 'active') return { status: 'unknown' };
      return { status: 'active', sessionId: row.id, principal: resolvedPrincipal };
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
