# Auth email delivery

Account authentication emails use `@javagt/mailer`, which DKIM-signs each
message and delivers it either directly to the recipient domain's MX host
(STARTTLS required) or through an SMTP relay.

## What sends email

With `.auth()` engaged, the framework sends:

- **Password reset** on `POST /auth/password-reset/request`.
- **Direct invitations** on `POST /auth/invitation/create` when `targetUser`
  names a user with an email address. Open link invitations have no recipient,
  so no email is sent; share the returned link yourself.

Auth email delivery is detached from the HTTP request (best-effort, logged on
failure, never rolls back the account/invitation write). The repository has no
email-address verification flow; verification is password reset confirmation
plus the existing passkey/TOTP verification routes.

## Dependency (local until npm publish)

`package.json` pins the local package:

```json
{
  "dependencies": {
    "@javagt/mailer": "file:../mailer"
  }
}
```

Keep `~/Development/mailer` beside this checkout, or run `bun link` inside
that package and `bun link @javagt/mailer` here. Replace the specifier with the
published version once npm publish completes.

## Default configuration

`@javagt/mailer` resolves its runtime configuration in this order:
built-in defaults → JSON config file → `MAILER_*` environment variables →
per-app `createMailer()` / `.auth({ mailer })` options.

Local-only storage (never commit it):

- Config file: `~/.config/blood-alert/config.json` (override with
  `MAILER_CONFIG`).
- DKIM private key: `~/.config/blood-alert/dkim_private.pem`, mode `600`
  (override with `MAILER_DKIM_KEY_PATH` or `dkimPrivateKeyPath`).

Environment variables (all optional; credentials belong in the environment
or local config, never in the repo):

| Variable | Purpose |
| --- | --- |
| `MAILER_CONFIG` | Path to the JSON config file |
| `MAILER_SMTP_URL` | Relay URL, e.g. `smtps://user:pass@smtp.example.com:465` or `smtp://user:pass@smtp.example.com:587`; omit for direct-to-MX |
| `MAILER_FROM` | Envelope/From address, default `blood-alert@mail.javagrant.ac.nz` |
| `MAILER_FROM_NAME` | From display name |
| `MAILER_EHLO_NAME` | EHLO/HELO name, default `mail.javagrant.ac.nz` |
| `MAILER_DKIM_DOMAIN` | DKIM `d=` domain, default `mail.javagrant.ac.nz` |
| `MAILER_DKIM_SELECTOR` | DKIM selector, default `blood` |
| `MAILER_DKIM_KEY_PATH` | DKIM private key path |
| `MAILER_TO` | Optional default recipient (auth emails always set `to`) |

DNS for `mail.javagrant.ac.nz` already has SPF, DKIM, MX, and DMARC records.

## Per-app use and overrides

Default auth delivery needs no wiring:

```js
const app = workbench({ db: 'app.db' }).auth({ identifyBy: ['email', 'username'] });
```

Override mailer settings per app (anything accepted by `createMailer`):

```js
const app = workbench({ db: 'app.db' }).auth({
  identifyBy: ['email', 'username'],
  mailer: {
    fromAddr: 'auth@mail.javagrant.ac.nz',
    fromName: 'My App',
    smtpUrl: process.env.MAILER_SMTP_URL,
  },
});
```

Explicit seams/callbacks still take precedence for custom delivery:

- `.auth({ emailSeam })` — send through `emailSeam({ transport })` (for example
  `emailSeam({ transport: mailerTransport() })`).
- `.auth({ sendPasswordResetEmail })` / `.auth({ sendInvitationEmail })` —
  receive the structured context instead of using `@javagt/mailer`.

`mailerTransport(mailerOrOptions)` is also exported from `workbench` and
`workbench/server` for apps that want `@javagt/mailer` behind the general
email seam:

```js
import { emailSeam, mailerTransport } from 'workbench';

const mail = emailSeam({ transport: mailerTransport() });
mail.install(app); // before listen()
```
