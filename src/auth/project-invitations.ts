import { readScopedRow } from '../http-crud-dispatch.ts';
import type { CrudAppLike } from '../http-crud-dispatch.ts';
import type { InvitationBatchResult, InvitationFacade, InvitationRow, InvitationRuntime, InvitationTargetEntity } from './invitation.ts';
import type { Principal } from '../principal.ts';
import { httpError } from './invitation-ref.ts';
import { mintInvitationRemovalAuthority } from './invitation-acceptance-authority.ts';

export function createProjectInvitationOperations({
  db,
  appRuntime,
  boundInvitation,
  targetFor,
  resolveProjectTarget,
  hasAdmin,
  requireSuccess,
}: {
  db: NonNullable<InvitationRuntime['db']>;
  appRuntime: InvitationRuntime;
  boundInvitation: InvitationFacade;
  targetFor: (name: string, role: string) => { entity: InvitationTargetEntity; fieldName: string; roles: readonly string[] };
  resolveProjectTarget: (name: string) => { entity: InvitationTargetEntity; fieldName: string; roles: readonly string[] };
  hasAdmin: (entity: InvitationTargetEntity, row: Record<string, unknown>, principal: Principal) => Promise<boolean>;
  requireSuccess: (result: InvitationBatchResult | null | undefined, operation: string) => void;
}): {
  listInvitationsForUser(user: Principal): InvitationRow[];
  listProjectInvitations(params: { targetEntity: string; targetId: string; principal: Principal }): Promise<InvitationRow[]>;
  revokeProjectInvitation(params: { id: string; targetEntity: string; targetId: string; principal: Principal }): Promise<boolean>;
} {
  function listInvitationsForUser(user: Principal): InvitationRow[] {
    if (!user?.id) throw httpError(400, 'listInvitationsForUser requires a user with an id');
    if (user.type !== 'user') throw httpError(403, 'a user principal is required to list invitations');
    const rows = db.prepare(`
      SELECT * FROM Invitation AS t0
      WHERE t0.targetUser = :userId
        AND (t0.expiresAt IS NULL OR t0.expiresAt > :now)
      ORDER BY t0.createdAt DESC
    `).all({ userId: user.id, now: Date.now() }) as Record<string, unknown>[];
    return rows.map((row) => safeInvitationRow(boundInvitation.hydrate(row)));
  }

  async function listProjectInvitations({ targetEntity, targetId, principal }: { targetEntity: string; targetId: string; principal: Principal }): Promise<InvitationRow[]> {
    if (principal.type !== 'user' || !principal.id) throw httpError(403, 'a user principal is required');
    let target: ReturnType<typeof targetFor>;
    try {
      target = resolveProjectTarget(targetEntity);
    } catch { throw httpError(404, 'project not found'); }
    const stored = readScopedRow({ db } as CrudAppLike, target.entity, targetId, principal);
    if (!stored || !(await hasAdmin(target.entity, target.entity.deserializeRow({ ...stored }), principal))) {
      throw httpError(404, `${target.entity.name} ${targetId} not found`);
    }
    const rows = db.prepare('SELECT * FROM Invitation WHERE targetEntity = ? AND targetId = ? ORDER BY createdAt DESC').all(target.entity.name, targetId) as Record<string, unknown>[];
    return rows.map((row) => safeInvitationRow(boundInvitation.hydrate(row)));
  }

  async function revokeProjectInvitation({ id, targetEntity, targetId, principal }: { id: string; targetEntity: string; targetId: string; principal: Principal }): Promise<boolean> {
    if (principal.type !== 'user' || !principal.id) throw httpError(403, 'a user principal is required');
    const row = db.prepare('SELECT * FROM Invitation WHERE id = ? AND targetEntity = ? AND targetId = ? LIMIT 1').get(id, targetEntity, targetId) as InvitationRow | undefined;
    if (!row) return false;
    const target = targetFor(targetEntity, row.role);
    const stored = readScopedRow({ db } as CrudAppLike, target.entity, targetId, principal);
    if (!stored || !(await hasAdmin(target.entity, target.entity.deserializeRow({ ...stored }), principal))) {
      throw httpError(404, `${target.entity.name} ${targetId} not found`);
    }
    const authority = mintInvitationRemovalAuthority({
      targetEntity: target.entity.name,
      fieldName: target.fieldName,
      mapOperation: '',
      targetId: String(targetId),
      memberId: String(principal.id),
      role: row.role,
      invitationId: String(id),
      invitationOperation: 'remove',
      useCount: row.useCount,
    }, target.roles);
    if (!authority) throw httpError(403, 'invitation role is not declared');
    const result = await appRuntime.batch(() => [{ type: 'Invitation.remove', payload: { id } }], { principal: authority });
    requireSuccess(result, 'revocation');
    return true;
  }

  return { listInvitationsForUser, listProjectInvitations, revokeProjectInvitation };
}

function safeInvitationRow<T extends InvitationRow>(row: T): T {
  const safe = { ...row };
  delete safe.tokenHash;
  return safe;
}
