// How an invitation is found and checked from the reference a caller sends.
//
// A caller can send one of two references:
//   - the one-time code. This finds any invitation, link or direct. Only its
//     SHA-256 digest is stored, so the lookup hashes the code first.
//   - the invitation id. This works only for a direct invitation addressed to
//     the caller. An id is not a secret, so the target-user check does the work.

import { sha256hex } from './session.ts';

export function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

interface RefFacade<Row> {
  tokenHash: { is(value: unknown): unknown };
  findOne(predicate: unknown): Row | null;
  findById(id: unknown): Row | null;
}

interface RefRow {
  id: unknown;
  targetUser: unknown;
}

export function findInvitationForUser<Row extends RefRow>(
  facade: RefFacade<Row>,
  ref: string,
  user: { id: unknown },
): Row | null {
  const byCode = facade.findOne(facade.tokenHash.is(sha256hex(ref)));
  if (byCode) return byCode;
  const direct = facade.findById(ref);
  if (direct && direct.targetUser != null && String(direct.targetUser) === String(user.id)) return direct;
  return null;
}

// Emails are stored trimmed and lowercased, so binding compares plain strings.
export function normalizeEmail(value: unknown): string | null {
  if (value == null) return null;
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw httpError(400, 'email must be a valid email address');
  return email;
}

// An invitation with an email can be redeemed only by a user whose own email
// matches it. The user's email is read from the User row, not from the caller.
export function assertInvitationEmail(
  db: { prepare(sql: string): { get(params: object): unknown } },
  invitation: { email?: unknown },
  userId: unknown,
): void {
  if (invitation.email == null) return;
  const row = db.prepare('SELECT email FROM User WHERE id = :id').get({ id: userId }) as { email?: unknown } | undefined;
  const actual = typeof row?.email === 'string' ? row.email.trim().toLowerCase() : '';
  if (actual !== String(invitation.email)) {
    throw httpError(403, 'this invitation is bound to a different email address');
  }
}
