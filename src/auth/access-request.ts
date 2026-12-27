import { randomUUID } from "node:crypto";
import { readSnapshotTxn, txn } from "../driver.ts";
import { writeQueueForDatabase } from "../pipeline.ts";
import { MEMBER_COLUMN } from "../scope-sql.ts";
import { rowCapabilities } from "../row-grant.ts";
import type { Principal } from "../principal.ts";
import {
  invitationTargetFor,
  rowAdminAuthority,
  type InvitationTargetEntity,
} from "./invitation.ts";
import { httpError } from "./invitation-ref.ts";

type Db = {
  prepare(sql: string): {
    get(...args: unknown[]): any;
    all(...args: unknown[]): any[];
    run(...args: unknown[]): unknown;
  };
  writeCoordinator?: { run<T>(fn: () => T | Promise<T>): Promise<T> };
};
type Runtime = { db?: Db; entityOf(name: string): InvitationTargetEntity };
type RequestRow = {
  id: string;
  targetEntity: string;
  targetId: string;
  userId: string;
  role: string;
  status: string;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
};

export interface AccessRequestApi {
  createAccessRequest(params: {
    targetEntity: string;
    targetId: string;
    role: string;
    principal: Principal;
  }): Promise<RequestRow>;
  listAccessRequests(params: {
    targetEntity: string;
    targetId: string;
    principal: Principal;
  }): Promise<RequestRow[]>;
  approveAccessRequest(params: {
    id: string;
    targetEntity: string;
    targetId: string;
    principal: Principal;
  }): Promise<void>;
  declineAccessRequest(params: {
    id: string;
    targetEntity: string;
    targetId: string;
    principal: Principal;
  }): Promise<void>;
}

export function createAccessRequestApi({
  AccessRequest,
}: {
  AccessRequest: { runtime?: Runtime };
}): AccessRequestApi {
  const configuredRuntime = AccessRequest?.runtime;
  if (!configuredRuntime?.db)
    throw new Error(
      "createAccessRequestApi requires an application-bound AccessRequest entity",
    );
  const runtime: Runtime = configuredRuntime;
  const db: Db = configuredRuntime.db;
  function transact<T>(fn: () => T | Promise<T>): Promise<T> {
    const coordinator =
      db.writeCoordinator ?? writeQueueForDatabase(db as never);
    const transaction = () => txn(db as never, fn) as Promise<T>;
    return coordinator ? coordinator.run(transaction) : transaction();
  }

  function targetFor(targetEntity: string, targetId: string, role: string) {
    const roleToResolve =
      role ||
      (() => {
        const entity = runtime.entityOf(targetEntity);
        const field = Object.values(entity.fields).find((descriptor) => {
          if (
            descriptor?.kind !== "store" ||
            descriptor.type !== "map" ||
            !descriptor.roles?.length
          )
            return false;
          try {
            return (
              runtime.entityOf(
                (descriptor as { of?: { target?: unknown } }).of
                  ?.target as string,
              ).name === "User"
            );
          } catch {
            return false;
          }
        });
        return field?.roles?.[0] ?? "";
      })();
    const target = invitationTargetFor(runtime, targetEntity, roleToResolve);
    const stored = target.entity.findById(targetId) as Record<
      string,
      unknown
    > | null;
    if (!stored)
      throw httpError(404, `${target.entity.name} ${targetId} not found`);
    return { ...target, stored: target.entity.deserializeRow(stored) };
  }
  async function requireAdmin(
    target: ReturnType<typeof targetFor>,
    principal: Principal,
  ) {
    if (
      principal.type !== "user" ||
      !principal.id ||
      !(await rowAdminAuthority(target.entity, target.stored, principal)).admin
    ) {
      throw httpError(403, "project administrator access is required");
    }
  }
  function requireUser(principal: Principal): string {
    if (principal.type !== "user" || !principal.id)
      throw httpError(403, "a user principal is required");
    return String(principal.id);
  }

  return {
    async createAccessRequest({ targetEntity, targetId, role, principal }) {
      const userId = requireUser(principal);
      if (!targetEntity || !targetId || !role)
        throw httpError(400, "targetEntity, targetId, and role are required");
      const result = await transact(() => {
        const target = targetFor(targetEntity, targetId, role);
        const existingMembership = db
          .prepare(
            `SELECT role FROM ${target.table} WHERE ${target.ownerColumn} = ? AND ${MEMBER_COLUMN} = ?`,
          )
          .get(targetId, userId);
        if (existingMembership) {
          db.prepare(
            "UPDATE AccessRequest SET status = 'resolved' WHERE targetEntity = ? AND targetId = ? AND userId = ? AND status = 'pending'",
          ).run(targetEntity, targetId, userId);
          return { existingMembership: true as const };
        }
        const pending = db
          .prepare(
            "SELECT * FROM AccessRequest WHERE targetEntity = ? AND targetId = ? AND userId = ? AND status = 'pending'",
          )
          .get(targetEntity, targetId, userId) as RequestRow | undefined;
        if (pending) {
          if (pending.role !== role)
            throw httpError(
              409,
              "a pending request already exists for a different role",
            );
          return { existingMembership: false as const, request: pending };
        }
        const row: RequestRow = {
          id: randomUUID(),
          targetEntity,
          targetId,
          userId,
          role,
          status: "pending",
          createdAt: new Date().toISOString(),
          resolvedAt: null,
          resolvedBy: null,
        };
        db.prepare(
          "INSERT INTO AccessRequest (id, targetEntity, targetId, userId, role, status, createdAt, resolvedAt, resolvedBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ).run(
          row.id,
          row.targetEntity,
          row.targetId,
          row.userId,
          row.role,
          row.status,
          row.createdAt,
          row.resolvedAt,
          row.resolvedBy,
        );
        return { existingMembership: false as const, request: row };
      });
      if (result.existingMembership)
        throw httpError(409, "user already has access to this target");
      return result.request;
    },
    async listAccessRequests({ targetEntity, targetId, principal }) {
      return (await readSnapshotTxn(db as never, async () => {
        const target = targetFor(targetEntity, targetId, "");
        await requireAdmin(target, principal);
        return db
          .prepare(
            `SELECT * FROM AccessRequest WHERE targetEntity = ? AND targetId = ? AND status = 'pending'
              AND NOT EXISTS (SELECT 1 FROM ${target.table} WHERE ${target.ownerColumn} = ? AND ${MEMBER_COLUMN} = AccessRequest.userId)
              ORDER BY createdAt, id`,
          )
          .all(targetEntity, targetId, targetId) as RequestRow[];
      })) as RequestRow[];
    },
    async approveAccessRequest({ id, targetEntity, targetId, principal }) {
      requireUser(principal);
      const result = await transact(async () => {
        const current = db
          .prepare(
            "SELECT * FROM AccessRequest WHERE id = ? AND targetEntity = ? AND targetId = ?",
          )
          .get(id, targetEntity, targetId) as RequestRow | undefined;
        if (!current) throw httpError(404, "access request not found");
        if (current.status !== "pending")
          throw httpError(409, `access request is already ${current.status}`);
        const target = targetFor(
          current.targetEntity,
          current.targetId,
          current.role,
        );
        await requireAdmin(target, principal);
        const membership = db
          .prepare(
            `SELECT role FROM ${target.table} WHERE ${target.ownerColumn} = ? AND ${MEMBER_COLUMN} = ?`,
          )
          .get(current.targetId, current.userId) as
          { role: string } | undefined;
        if (membership && membership.role !== current.role) {
          db.prepare(
            "UPDATE AccessRequest SET status = 'resolved' WHERE id = ? AND status = 'pending'",
          ).run(id);
          return { conflict: true as const };
        }
        if (!membership) {
          db.prepare(
            `INSERT INTO ${target.table} (${target.ownerColumn}, ${MEMBER_COLUMN}, role) VALUES (?, ?, ?)`,
          ).run(current.targetId, current.userId, current.role);
          const actor = await rowAdminAuthority(target.entity, target.stored, principal);
          const recipient = await rowCapabilities(target.entity, target.stored, {
            type: "user",
            id: current.userId,
          });
          if (
            recipient.capabilities.some(
              (capability) => !actor.capabilities.has(capability.capability),
            )
          )
            throw httpError(403, "cannot grant capabilities you do not hold");
        }
        db.prepare(
          "UPDATE AccessRequest SET status = 'approved', resolvedAt = ?, resolvedBy = ? WHERE id = ? AND status = 'pending'",
        ).run(new Date().toISOString(), String(principal.id), id);
        return { conflict: false as const };
      });
      if (result.conflict)
        throw httpError(409, "user already has a different role on this target");
    },
    async declineAccessRequest({ id, targetEntity, targetId, principal }) {
      requireUser(principal);
      return transact(async () => {
        const current = db
          .prepare(
            "SELECT * FROM AccessRequest WHERE id = ? AND targetEntity = ? AND targetId = ?",
          )
          .get(id, targetEntity, targetId) as RequestRow | undefined;
        if (!current) throw httpError(404, "access request not found");
        if (current.status !== "pending")
          throw httpError(409, `access request is already ${current.status}`);
        const target = targetFor(
          current.targetEntity,
          current.targetId,
          current.role,
        );
        await requireAdmin(target, principal);
        db.prepare(
          "UPDATE AccessRequest SET status = 'declined', resolvedAt = ?, resolvedBy = ? WHERE id = ? AND status = 'pending'",
        ).run(new Date().toISOString(), String(principal.id), id);
      });
    },
  };
}
