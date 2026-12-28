// The synchronous half of memberships, invitations and access requests, for one
// app entity's role map. Every write joins the caller's open transaction, so an
// app commits it together with its own rows. The app authorizes the actor before
// it writes; the map's `keepAtLeast` guard still applies here.

import { randomUUID } from 'node:crypto';
import { generateDDL, generateSideTableDDL } from '../ddl.ts';
import { exclusiveTxn, type DbHandle } from '../driver.ts';
import { MEMBER_COLUMN, membershipOwnerCol, membershipTable } from '../scope-sql.ts';
import { assertKeepsFloors } from '../strategy/map-floors.ts';
import { AccessRequest, Invitation } from './entities.ts';

export interface AccessMember {
  userId: string;
  role: string;
}

export interface AccessTarget {
  targetId: string;
  role: string;
}

export interface AccessInvitation {
  id: string;
  tokenHash: string;
  email: string | null;
  targetId: string;
  role: string;
  maxUses: number | null;
  useCount: number;
  expiresAt: number | null;
  createdBy: string;
  createdAt: string;
}

export interface NewAccessInvitation {
  id: string;
  tokenHash: string;
  targetId: string;
  role: string;
  createdBy: string;
  createdAt: string;
  email?: string | null;
  maxUses?: number | null;
  useCount?: number;
  expiresAt?: number | null;
}

export type AccessRequestStatus = 'pending' | 'approved' | 'declined' | 'resolved';

export interface AccessRequestRow {
  id: string;
  targetId: string;
  userId: string;
  role: string;
  status: AccessRequestStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface NewAccessRequest {
  id?: string;
  targetId: string;
  userId: string;
  role: string;
  createdAt: string;
  status?: AccessRequestStatus;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
}

export interface AccessWrites {
  /** Add the member or change their role. Pending requests for them are resolved. */
  grant(targetId: string, userId: string, role: string): void;
  revoke(targetId: string, userId: string): boolean;
  createInvitation(invitation: NewAccessInvitation): void;
  /** Take one use. False when the invitation is gone, spent or expired. */
  useInvitation(id: string, now: number): boolean;
  removeInvitation(id: string): boolean;
  createRequest(request: NewAccessRequest): AccessRequestRow;
  /** Decide a pending request. False when it is not pending. */
  settleRequest(id: string, decision: { status: Exclude<AccessRequestStatus, 'pending'>; resolvedBy?: string | null; resolvedAt?: string | null }): boolean;
  /** Drop every membership, invitation and request of one target. */
  removeTarget(targetId: string): void;
  /** Drop every membership, invitation and request that names one user. */
  removeUser(userId: string): void;
}

export interface AuthAccessApi {
  /** The membership table, for the app's own scoping joins. Read only. */
  membership: { table: string; targetColumn: string; userColumn: string; roleColumn: 'role' };
  /** Create the invitation, request and membership tables when missing. */
  prepare(): void;
  roleOf(targetId: string, userId: string): string | null;
  members(targetId: string): AccessMember[];
  targetsOf(userId: string): AccessTarget[];
  findInvitation(tokenHash: string): AccessInvitation | null;
  invitations(targetId: string): AccessInvitation[];
  findRequest(id: string): AccessRequestRow | null;
  requests(targetId: string): AccessRequestRow[];
  writes: AccessWrites;
}

interface AccessEntity {
  name: string;
  fields: Record<string, { kind?: string; type?: string; roles?: readonly string[]; keepAtLeast?: unknown }>;
}

const INVITATION_COLUMNS = 'id, tokenHash, email, targetId, role, maxUses, useCount, expiresAt, createdBy, createdAt';
const REQUEST_COLUMNS = 'id, targetId, userId, role, status, createdAt, resolvedAt, resolvedBy';

export function createAuthAccessApi(db: DbHandle, entity: AccessEntity, field: string): AuthAccessApi {
  const descriptor = entity.fields[field];
  if (descriptor?.kind !== 'store' || descriptor.type !== 'map' || !descriptor.roles?.length) {
    throw new Error(`createAuthAccessApi: ${entity.name}.${field} is not a map with roles`);
  }
  const roles = descriptor.roles;
  const floors = descriptor.keepAtLeast as Record<string, number> | undefined;
  const table = membershipTable(entity.name, field);
  const targetColumn = membershipOwnerCol(entity.name);
  const joined = <T>(fn: () => T): T => exclusiveTxn(db, fn) as T;
  const requireRole = (role: string): void => {
    if (!roles.includes(role)) {
      throw Object.assign(new Error(`role '${role}' is not declared on ${entity.name}.${field}`), { status: 400 });
    }
  };
  const roleOf = (targetId: string, userId: string): string | null => {
    const row = db.prepare(`SELECT role FROM ${table} WHERE ${targetColumn} = ? AND ${MEMBER_COLUMN} = ?`)
      .get(targetId, userId) as { role: string } | null | undefined;
    return row?.role ?? null;
  };
  const findRequest = (id: string): AccessRequestRow | null =>
    (db.prepare(`SELECT ${REQUEST_COLUMNS} FROM AccessRequest WHERE id = ? AND targetEntity = ?`)
      .get(id, entity.name) as AccessRequestRow | null | undefined) ?? null;

  const writes: AccessWrites = {
    grant(targetId, userId, role) {
      requireRole(role);
      joined(() => {
        if (floors) assertKeepsFloors(db, entity.name, field, floors, targetId, userId, role);
        db.prepare(`INSERT INTO ${table} (${targetColumn}, ${MEMBER_COLUMN}, role) VALUES (?, ?, ?)
          ON CONFLICT(${targetColumn}, ${MEMBER_COLUMN}) DO UPDATE SET role = excluded.role`).run(targetId, userId, role);
        db.prepare("UPDATE AccessRequest SET status = 'resolved' WHERE targetEntity = ? AND targetId = ? AND userId = ? AND status = 'pending'")
          .run(entity.name, targetId, userId);
      });
    },
    revoke(targetId, userId) {
      return joined(() => {
        if (floors) assertKeepsFloors(db, entity.name, field, floors, targetId, userId, null);
        return Number(db.prepare(`DELETE FROM ${table} WHERE ${targetColumn} = ? AND ${MEMBER_COLUMN} = ?`)
          .run(targetId, userId).changes) > 0;
      });
    },
    createInvitation(invitation) {
      requireRole(invitation.role);
      joined(() => {
        db.prepare(`INSERT INTO Invitation (targetEntity, ${INVITATION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          entity.name,
          invitation.id,
          invitation.tokenHash,
          invitation.email ?? null,
          invitation.targetId,
          invitation.role,
          invitation.maxUses ?? null,
          invitation.useCount ?? 0,
          invitation.expiresAt ?? null,
          invitation.createdBy,
          invitation.createdAt,
        );
      });
    },
    useInvitation(id, now) {
      return joined(() => Number(db.prepare(`UPDATE Invitation SET useCount = useCount + 1
        WHERE id = ? AND targetEntity = ? AND (maxUses IS NULL OR useCount < maxUses) AND (expiresAt IS NULL OR expiresAt > ?)`)
        .run(id, entity.name, now).changes) > 0);
    },
    removeInvitation(id) {
      return joined(() => Number(db.prepare('DELETE FROM Invitation WHERE id = ? AND targetEntity = ?').run(id, entity.name).changes) > 0);
    },
    createRequest(request) {
      requireRole(request.role);
      const row: AccessRequestRow = {
        id: request.id ?? randomUUID(),
        targetId: request.targetId,
        userId: request.userId,
        role: request.role,
        status: request.status ?? 'pending',
        createdAt: request.createdAt,
        resolvedAt: request.resolvedAt ?? null,
        resolvedBy: request.resolvedBy ?? null,
      };
      return joined(() => {
        if (row.status === 'pending') {
          const pending = db.prepare(`SELECT ${REQUEST_COLUMNS} FROM AccessRequest
            WHERE targetEntity = ? AND targetId = ? AND userId = ? AND status = 'pending'`)
            .get(entity.name, row.targetId, row.userId) as AccessRequestRow | null | undefined;
          if (pending) return pending;
        }
        db.prepare(`INSERT INTO AccessRequest (targetEntity, ${REQUEST_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(entity.name, row.id, row.targetId, row.userId, row.role, row.status, row.createdAt, row.resolvedAt, row.resolvedBy);
        return row;
      });
    },
    settleRequest(id, decision) {
      return joined(() => Number(db.prepare(`UPDATE AccessRequest SET status = ?, resolvedBy = ?, resolvedAt = ?
        WHERE id = ? AND targetEntity = ? AND status = 'pending'`)
        .run(decision.status, decision.resolvedBy ?? null, decision.resolvedAt ?? null, id, entity.name).changes) > 0);
    },
    removeTarget(targetId) {
      joined(() => {
        db.prepare(`DELETE FROM ${table} WHERE ${targetColumn} = ?`).run(targetId);
        db.prepare('DELETE FROM Invitation WHERE targetEntity = ? AND targetId = ?').run(entity.name, targetId);
        db.prepare('DELETE FROM AccessRequest WHERE targetEntity = ? AND targetId = ?').run(entity.name, targetId);
      });
    },
    removeUser(userId) {
      joined(() => {
        db.prepare(`DELETE FROM ${table} WHERE ${MEMBER_COLUMN} = ?`).run(userId);
        db.prepare('DELETE FROM Invitation WHERE targetEntity = ? AND (createdBy = ? OR targetUser = ?)').run(entity.name, userId, userId);
        db.prepare('DELETE FROM AccessRequest WHERE targetEntity = ? AND userId = ?').run(entity.name, userId);
        db.prepare('UPDATE AccessRequest SET resolvedBy = NULL WHERE targetEntity = ? AND resolvedBy = ?').run(entity.name, userId);
      });
    },
  };

  return {
    membership: { table, targetColumn, userColumn: MEMBER_COLUMN, roleColumn: 'role' },
    prepare() {
      const statements = [
        ...generateDDL(Invitation as never),
        ...generateDDL(AccessRequest as never),
        ...generateSideTableDDL(entity as never),
      ];
      joined(() => {
        for (const sql of statements) db.exec(sql);
      });
    },
    roleOf,
    members(targetId) {
      return db.prepare(`SELECT ${MEMBER_COLUMN} AS userId, role FROM ${table} WHERE ${targetColumn} = ? ORDER BY ${MEMBER_COLUMN}`)
        .all(targetId) as unknown as AccessMember[];
    },
    targetsOf(userId) {
      return db.prepare(`SELECT ${targetColumn} AS targetId, role FROM ${table} WHERE ${MEMBER_COLUMN} = ? ORDER BY ${targetColumn}`)
        .all(userId) as unknown as AccessTarget[];
    },
    findInvitation(tokenHash) {
      return (db.prepare(`SELECT ${INVITATION_COLUMNS} FROM Invitation WHERE tokenHash = ? AND targetEntity = ?`)
        .get(tokenHash, entity.name) as AccessInvitation | null | undefined) ?? null;
    },
    invitations(targetId) {
      return db.prepare(`SELECT ${INVITATION_COLUMNS} FROM Invitation WHERE targetEntity = ? AND targetId = ? ORDER BY id`)
        .all(entity.name, targetId) as unknown as AccessInvitation[];
    },
    findRequest,
    requests(targetId) {
      return db.prepare(`SELECT ${REQUEST_COLUMNS} FROM AccessRequest WHERE targetEntity = ? AND targetId = ? ORDER BY createdAt, id`)
        .all(entity.name, targetId) as unknown as AccessRequestRow[];
    },
    writes,
  };
}
