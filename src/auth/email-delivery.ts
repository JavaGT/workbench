// Auth product email delivery.
//
// Auth emails (password reset, direct invitation) are out-of-band: delivery is
// detached from the request so a slow/failing mail server never changes the
// route's answer or leaks whether an account exists. Every configured path
// (injected callback, app email seam, or the default @javagt/mailer transport)
// receives the same built message; failures are logged without tokens.

import type { EmailMessage } from '../email-seam.ts';
import { mailerTransport, type MailerLike, type MailerTransportOptions } from '../mailer-transport.ts';
import { getLog } from '../log.ts';

export interface AuthEmailSeamLike {
  send?: (app: any, payload: EmailMessage) => void;
  transport?: (payload: EmailMessage) => unknown;
}

export interface PasswordResetEmailContext {
  user: { id: string; username: string | null; email: string | null };
  to: string;
  token: string;
  expiresAt: number;
}

export interface InvitationEmailContext {
  invitation: {
    id: string;
    token: string;
    targetEntity: string;
    targetId: string;
    role: string;
    targetUser: string | null;
    expiresAt: number | null;
    createdBy: string;
  };
  user: { id: string; username: string | null; email: string | null };
  to: string;
}

export interface AuthEmailDeliveryOptions {
  /** Optional app email seam used to deliver auth emails. */
  emailSeam?: AuthEmailSeamLike;
  /** Optional app handle passed to `emailSeam.send(app, ...)` when jobs are configured. */
  app?: any;
  /** Optional @javagt/mailer instance or options; defaults to createMailer(). */
  mailer?: MailerLike | MailerTransportOptions;
  /** Optional callback invoked to deliver password-reset tokens. */
  sendPasswordResetEmail?: (ctx: PasswordResetEmailContext) => unknown | Promise<unknown>;
  /** Optional callback invoked to deliver direct invitations. */
  sendInvitationEmail?: (ctx: InvitationEmailContext) => unknown | Promise<unknown>;
}

export interface AuthEmailDelivery {
  sendPasswordReset(ctx: PasswordResetEmailContext): void;
  sendInvitation(ctx: InvitationEmailContext): void;
}

function expiryLine(expiresAt: number | null): string {
  return expiresAt === null ? '' : `\n\nThis expires at ${new Date(expiresAt).toISOString()}.`;
}

function passwordResetMessage(ctx: PasswordResetEmailContext): EmailMessage {
  return {
    to: ctx.to,
    subject: 'Password reset',
    body: `Use this single-use token to reset your password: ${ctx.token}${expiryLine(ctx.expiresAt)}`,
  };
}

function invitationMessage(ctx: InvitationEmailContext): EmailMessage {
  return {
    to: ctx.to,
    subject: `Invitation to join ${ctx.invitation.targetEntity}`,
    body: `You have been invited to join ${ctx.invitation.targetEntity} ${ctx.invitation.targetId} as ${ctx.invitation.role}.\n\nUse this single-use token to accept: ${ctx.invitation.token}${expiryLine(ctx.invitation.expiresAt)}`,
  };
}

export function createAuthEmailDelivery(options: AuthEmailDeliveryOptions = {}): AuthEmailDelivery {
  const fallbackTransport = mailerTransport(options.mailer ?? {});

  function reportFailure(operation: string, err: unknown): void {
    getLog().warn('auth', `${operation} email delivery failed`, { err });
  }

  function detached(operation: string, run: () => Promise<void> | void): void {
    try {
      const pending = run();
      if (pending && typeof (pending as Promise<void>).catch === 'function') {
        void (pending as Promise<void>).catch((err) => reportFailure(operation, err));
      }
    } catch (err) {
      reportFailure(operation, err);
    }
  }

  function hasUsableEmailSeam(): boolean {
    if (!options.emailSeam) return false;
    if (typeof options.emailSeam.transport === 'function') return true;
    return options.app?.jobs != null && typeof options.emailSeam.send === 'function';
  }

  function deliverMessage(
    message: EmailMessage,
    operation: 'password-reset' | 'invitation',
    callback?: () => unknown | Promise<unknown>,
  ): void {
    const seamUsable = hasUsableEmailSeam();
    const hasCallback = typeof callback === 'function';
    if (!seamUsable && !hasCallback) {
      detached(`${operation} mailer`, async () => { await fallbackTransport(message); });
      return;
    }
    if (seamUsable && options.emailSeam) {
      detached(`${operation} email seam`, async () => {
        if (options.app?.jobs != null && typeof options.emailSeam?.send === 'function') {
          options.emailSeam.send(options.app, message);
        } else if (typeof options.emailSeam?.transport === 'function') {
          await options.emailSeam.transport(message);
        }
      });
    }
    if (hasCallback && callback) {
      detached(`${operation} callback`, async () => { await callback(); });
    }
  }

  return {
    sendPasswordReset(ctx) {
      const message = passwordResetMessage(ctx);
      deliverMessage(message, 'password-reset', options.sendPasswordResetEmail
        ? () => options.sendPasswordResetEmail!(ctx)
        : undefined);
    },
    sendInvitation(ctx) {
      const message = invitationMessage(ctx);
      deliverMessage(message, 'invitation', options.sendInvitationEmail
        ? () => options.sendInvitationEmail!(ctx)
        : undefined);
    },
  };
}

/** Best-effort direct-invitation email to the targeted user's address. */
export function notifyInvitationEmail(
  delivery: AuthEmailDelivery,
  User: { findById(id: unknown): any },
  invitation: {
    targetUser?: unknown;
    id?: unknown;
    token?: unknown;
    targetEntity?: unknown;
    targetId?: unknown;
    role?: unknown;
    expiresAt?: unknown;
    createdBy?: unknown;
  },
  invitedBy: string,
): void {
  if (invitation.targetUser == null) return;
  try {
    const invited = User.findById(String(invitation.targetUser));
    const to = typeof invited?.email === 'string' ? invited.email.trim() : '';
    if (!to) return;
    delivery.sendInvitation({
      invitation: {
        id: String(invitation.id),
        token: String(invitation.token),
        targetEntity: String(invitation.targetEntity),
        targetId: String(invitation.targetId),
        role: String(invitation.role),
        targetUser: String(invitation.targetUser),
        expiresAt: invitation.expiresAt == null ? null : Number(invitation.expiresAt),
        createdBy: String(invitation.createdBy ?? invitedBy),
      },
      user: {
        id: String(invited.id),
        username: invited.username ?? null,
        email: invited.email ?? null,
      },
      to,
    });
  } catch { /* best-effort; invitation already committed */ }
}
