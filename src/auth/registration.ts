// Account registration. This module decides who may create an account.
//
// By default an account needs an invitation code. An app opts out with
// `.auth({ openRegistration: true })`. The gate runs before any other check, so
// an anonymous caller without a code learns nothing about existing usernames.
//
// The user row is written first, so the invitation can check the new user's
// email. Accepting an invitation is a dispatched action with its own
// transaction, so the two writes are not one unit. If the invitation is
// refused, the user row is deleted again. No session is made until both succeed.

import { randomUUID } from 'node:crypto';
import { hashPasswordAsync } from '../field-strategy.ts';
import { principal } from '../principal.ts';
import type { Principal } from '../principal.ts';
import { httpError, normalizeEmail } from './invitation-ref.ts';

const SAFE_SQL_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface RegistrationBody {
  username?: unknown;
  password?: unknown;
  email?: unknown;
  inviteCode?: unknown;
}

/** What a registration policy hook sees before any row is written. */
export interface RegistrationAttempt {
  username: string;
  /** Trimmed, lower-cased email as it would be stored, or null when none was sent. */
  email: string | null;
  /** The invitation code the caller sent, or undefined when none was sent. */
  invitation?: unknown;
}

/**
 * Registration policy hook (`app.auth({ onBeforeRegister })`). Throw to refuse.
 * The thrown `status` is used when it is an HTTP error code (400-599); anything
 * else becomes 403. The thrown `message` is sent to the client.
 */
export type BeforeRegisterHook = (attempt: RegistrationAttempt) => void | Promise<void>;

export interface RegistrationDeps {
  db: { prepare(sql: string): { run(...params: unknown[]): unknown } };
  // The User column that holds the login identity (the first `identifyBy` field).
  identityField: string;
  openRegistration: boolean;
  // Throws a 409 when the identity is already taken, or when it is ambiguous.
  isTaken(identity: string): boolean;
  // Returns { status, message } when the password is refused, otherwise null.
  checkPassword(password: unknown): { status: number; message: string } | null;
  invitations: { acceptInvitation(ref: string, user: Principal): Promise<unknown> };
  loadUser(id: string): { id: string; username: string };
  onBeforeRegister?: BeforeRegisterHook;
}

// Turn anything a policy hook threw into the HTTP error we send. Only the status
// and message are kept, never the stack.
function refusalOf(error: unknown): Error & { status: number } {
  const { status, message } = (error ?? {}) as { status?: unknown; message?: unknown };
  const httpStatus = typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599 ? status : 403;
  const text = typeof message === 'string' && message.length > 0 ? message : 'registration refused';
  return httpError(httpStatus, text);
}

export async function registerAccount(deps: RegistrationDeps, body: RegistrationBody): Promise<{ id: string; username: string }> {
  const { username, password, email, inviteCode } = body;
  const hasCode = inviteCode != null && inviteCode !== '';
  if (!deps.openRegistration && !hasCode) throw httpError(403, 'registration is by invitation only');
  if (!username || !password) throw httpError(400, 'username and password are required');
  const passwordProblem = deps.checkPassword(password);
  if (passwordProblem) throw passwordProblem;
  if (!SAFE_SQL_IDENT_RE.test(deps.identityField)) {
    throw httpError(500, `identifyBy references unknown User field '${deps.identityField}'`);
  }
  if (deps.isTaken(String(username))) throw httpError(409, 'account already exists');

  // The policy hook runs before any row is written. A refusal therefore leaves no
  // User and no Session behind, and the invitation below is never redeemed.
  const storedEmail = normalizeEmail(email);
  if (deps.onBeforeRegister) {
    try {
      await deps.onBeforeRegister({
        username: String(username),
        email: storedEmail,
        invitation: hasCode ? inviteCode : undefined,
      });
    } catch (error) {
      throw refusalOf(error);
    }
  }

  const id = randomUUID();
  const hashedPassword = await hashPasswordAsync(password as string);
  deps.db
    .prepare(`INSERT INTO User (id, ${deps.identityField}, password, email) VALUES (?, ?, ?, ?)`)
    .run(id, String(username), hashedPassword, storedEmail);

  if (hasCode) {
    try {
      await deps.invitations.acceptInvitation(
        String(inviteCode),
        principal({ type: 'user', id, attributes: {}, status: 'active' }),
      );
    } catch (error) {
      deps.db.prepare('DELETE FROM User WHERE id = ?').run(id);
      throw error;
    }
  }
  return deps.loadUser(id);
}
