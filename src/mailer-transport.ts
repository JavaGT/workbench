// @javagt/mailer transport for the email seam.
//
// The dependency sits behind the existing EmailTransport contract: Workbench
// still owns the delivery seam and calls this transport out-of-band. The
// package is imported lazily so apps that never send email do not load
// nodemailer at startup.

import type { EmailMessage, EmailTransport } from './email-seam.ts';

/** Options forwarded to `@javagt/mailer`'s `createMailer()` (same field names). */
export interface MailerTransportOptions {
  configPath?: string;
  to?: string;
  fromAddr?: string;
  fromName?: string;
  ehloName?: string;
  dkimDomain?: string;
  dkimSelector?: string;
  dkimPrivateKeyPath?: string;
  dkimPrivateKey?: string;
  smtpUrl?: string;
}

export interface MailerLike {
  send(message: { to: string; subject: string; text: string }): Promise<unknown>;
}

type CreateMailer = (options: MailerTransportOptions) => MailerLike;

let createMailerPromise: Promise<CreateMailer> | undefined;

function loadCreateMailer(): Promise<CreateMailer> {
  createMailerPromise ??= import('@javagt/mailer').then((mod) => mod.createMailer as CreateMailer);
  return createMailerPromise;
}

function isMailer(value: MailerLike | MailerTransportOptions): value is MailerLike {
  return typeof (value as MailerLike)?.send === 'function';
}

/**
 * Build an email seam transport that sends through `@javagt/mailer`
 * (DKIM-signed direct-to-MX, or SMTP relay when `smtpUrl` / `MAILER_SMTP_URL`
 * is configured). Pass a Mailer instance to reuse one (tests / shared app
 * mailer), or options to override config per app. Credentials and the DKIM key
 * stay outside the repo: let the package resolve its local config/env vars or
 * inject them in code.
 */
export function mailerTransport(
  mailerOrOptions: MailerLike | MailerTransportOptions = {},
): EmailTransport {
  const injected: MailerLike | null = isMailer(mailerOrOptions) ? mailerOrOptions : null;
  const options: MailerTransportOptions = isMailer(mailerOrOptions) ? {} : mailerOrOptions;
  let mailerPromise: Promise<MailerLike> | undefined;

  function mailer(): Promise<MailerLike> {
    if (injected) return Promise.resolve(injected);
    mailerPromise ??= loadCreateMailer().then((createMailer) => createMailer(options));
    return mailerPromise;
  }

  return async (message: EmailMessage): Promise<void> => {
    const client = await mailer();
    await client.send({
      to: message.to,
      subject: message.subject,
      text: message.body,
    });
  };
}
