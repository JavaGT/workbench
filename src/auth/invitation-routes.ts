// The invitation HTTP routes: create, accept, reject, and list for the signed-in user.
// The rules live in invitation.ts. These routes only read requests and send responses.

import type { router } from '../router-factory.ts';
import { requireUser } from '../route-gate.ts';
import type { InvitationApi } from './invitation.ts';
import type { AuthRequest, AuthResponse, AuthNext } from './route-types.ts';

// Invitation response builder — shared by create and list routes.
// The stored row never carries the code. Create adds `token` once; lists omit it.
const INVITATION_FIELDS = ['id', 'email', 'targetEntity', 'targetId', 'role', 'targetUser', 'maxUses', 'useCount', 'expiresAt', 'createdBy', 'createdAt'];
function invitationResponse(inv: { [key: string]: unknown }) {
  return Object.fromEntries(INVITATION_FIELDS.map(f => [f, inv[f]]));
}

export function invitationRoutes(s: ReturnType<typeof router>, api: InvitationApi): void {
  const { createInvitation, acceptInvitation, rejectInvitation, listInvitationsForUser } = api;
  // ---- Invitation routes ---------------------------------------------------

  // POST /auth/invitation/create — create an invitation.
  // requireUser: only an authenticated user may invite. The creator is the
  // requesting principal. Body: { targetEntity, targetId, role, targetUser?,
  // maxUses?, expiresAt?, email? }. Returns the invitation plus its one-time `token`.
  s.post('/invitation/create', requireUser(), async (req: AuthRequest, res: AuthResponse, next: AuthNext) => {
    const { targetEntity, targetId, role, targetUser, maxUses, expiresAt, email } = req.body ?? {};
    if (!targetEntity || !targetId || !role) {
      return next({ status: 400, message: 'targetEntity, targetId, and role are required' });
    }
    try {
      const invitation = await createInvitation({
        targetEntity,
        targetId,
        role,
        targetUser,
        maxUses,
        expiresAt,
        email,
        principal: req.principal,
      });
      res.status(201).json({ ...invitationResponse(invitation), token: invitation.token });
    } catch (err) {
      const e = err as { status?: unknown; message?: string };
      return next({ status: e.status ?? 500, message: e.message });
    }
  });

  // POST /auth/invitation/:invitation/accept — accept by one-time code, or by id
  // for a direct invitation addressed to the caller. requireUser: an anonymous
  // caller cannot accept. Grants membership on the target entity.
  // Returns { targetEntity, targetId, role }.
  s.post('/invitation/:invitation/accept', requireUser(), async (req: AuthRequest, res: AuthResponse, next: AuthNext) => {
    const { invitation } = req.params;
    try {
      const result = await acceptInvitation(invitation, req.principal);
      res.json(result);
    } catch (err) {
      const e = err as { status?: unknown; message?: string };
      return next({ status: e.status ?? 500, message: e.message });
    }
  });

  // POST /auth/invitation/:invitation/reject — reject a direct invitation, by id
  // or code. requireUser: an anonymous caller cannot reject. Removes the direct
  // invitation row if the rejecting user matches the target.
  s.post('/invitation/:invitation/reject', requireUser(), async (req: AuthRequest, res: AuthResponse, next: AuthNext) => {
    const { invitation } = req.params;
    try {
      await rejectInvitation(invitation, req.principal);
      res.sendStatus(204);
    } catch (err) {
      const e = err as { status?: unknown; message?: string };
      return next({ status: e.status ?? 500, message: e.message });
    }
  });

  // GET /auth/invitation — list pending invitations for the current user.
  // Codes are bearer secrets and are never listed. Direct invitations are
  // accepted by their id from this list.
  s.get('/invitation', requireUser(), (req: AuthRequest, res: AuthResponse, next: AuthNext) => {
    try {
      const invitations = listInvitationsForUser(req.principal);
      res.json(invitations.map((inv) => invitationResponse(inv)));
    } catch (err) {
      const e = err as { status?: unknown; message?: string };
      return next({ status: e.status ?? 500, message: e.message });
    }
  });
}
