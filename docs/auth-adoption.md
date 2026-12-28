# Auth adoption

How an app moves its own accounts, live sign-ins, invitations and memberships into
Workbench, and how Workbench's auth rules work once it is the only writer.

Code: `src/auth/adoption.ts` (adoption), `src/auth/registration.ts` (sign-up),
`src/auth/invitation.ts` and `src/auth/invitation-ref.ts` (invitations),
`src/auth/auth-rate-limit.ts` (attempt limits), `src/password-hash.ts` (hash formats).

## Adoption: `adoptAuthData(app, data)`

Call it once per app, before traffic arrives. It is safe to call again.

```js
import { adoptAuthData } from 'workbench';

await adoptAuthData(app, {
  users: [{ id, username, password, email, displayName, profile: { avatar, colour, blocks, locale } }],
  sessions: [{ tokenHash, userId, createdAt, expiresAt }],
  invitations: [{ id, tokenHash, email, targetEntity, targetId, role, targetUser, maxUses, useCount, expiresAt, createdBy, createdAt }],
  memberships: [{ entity, field, owner, userId, role }],
});
```

- **Ids are kept.** A user keeps its id, so existing foreign keys still work.
- **Hashes are kept.** `password` is stored exactly as given. Accepted formats are
  argon2id (`$argon2id$…`), native scrypt (`scrypt:salt:digest`) and the legacy hex
  form. Anything else is refused. Adoption never sees a plaintext password.
- **Sessions keep working.** `tokenHash` is the SHA-256 hex digest of the cookie or
  Bearer token. The live cookie and the Bearer token both resolve, until `expiresAt`.
- **Invitation codes keep working.** `tokenHash` is the digest of the old code. The
  old code still redeems, and it is never stored in plain text.
- **Memberships use app roles.** `field` must be a `map(...)` field whose `role` list
  includes `role`.
- **Profile is app metadata.** `profile` is stored as JSON in `User.profile`. Workbench
  never reads its keys.

### Idempotent and all-or-nothing

Every record is checked before anything is written. The writes then run in one
exclusive transaction on the write queue.

| Case | Result |
| --- | --- |
| Record already stored, same data | Skipped and counted in `unchanged` |
| Same id or key, different data | Conflict: status 409, nothing written |
| Unknown user, entity or role, or unreadable hash | Invalid: status 400, nothing written |

The result is `{ added: { users, sessions, invitations, memberships }, unchanged }`.
A rerun of the same data returns zero in `added`.

Access request history also keeps its source status. `pending`, `approved`, and
`declined` are preserved with their decision metadata. `resolved` means the
request is no longer actionable, such as when the user already has membership;
it carries no resolver or decision time because the source may not record them.
Replaying the same resolved row is unchanged, and a later request uses a new id.

Access request decisions require `id`, `targetEntity`, and `targetId`. The
server matches all three before it checks the request status or administrator
authority. Listing requests is read-only. A new membership grant through the
map storage path resolves matching pending requests in the same write, so
removing that membership later cannot make an old request actionable again.

## Sign-up

Sign-up needs an invitation code by default. An app opts out with
`app.auth({ openRegistration: true })`.

- With no code and `openRegistration` off: status 403, and no account is created.
- With a code: the account is written first, then the invitation is accepted for
  that account. If the code is refused (unknown, expired, used up, or email
  mismatch), the account is removed again. No session is made.
- `email` on sign-up is stored with the account, and an email-bound code checks it.
- `onBeforeRegister` (optional) is a policy hook. It runs after the name and password
  checks and before the User row is written. Its input is `{ username, email, invitation }`.
  `email` is the trimmed, lower-cased value that would be stored (or `null`).
  `invitation` is the raw code the caller sent (or `undefined`).
  - Throw to refuse. A numeric `status` from 400 to 599 is sent. Any other error gives 403.
    The error `message` is sent to the client. Stack traces are never sent.
  - A refusal writes nothing: no User, no Session, and the invitation is not redeemed.
  - Use it for an operator-only email block, for example:
    `app.auth({ onBeforeRegister: ({ email }) => { if (operators.has(email)) throw Object.assign(new Error('use the console'), { status: 403 }); } })`.

## Invitations

- A code is 32 random bytes. Only its SHA-256 digest is stored (`Invitation.tokenHash`).
- `POST /auth/invitation/create` returns the code once, as `token`. Lists never show it.
- A code can bind an `email`. Redemption needs the signed-in user's email to match,
  ignoring case and surrounding spaces.
- `POST /auth/invitation/:invitation/accept` (and `/reject`) take either:
  - the code, for any invitation, or
  - the invitation **id**, but only for a direct invitation whose `targetUser` is the
    caller. Ids are not secrets; the target-user check does the work.
- An open link invitation (no `targetUser`) can be accepted by anyone who has the code.
  It can't be rejected.

## Writes that join an app's transaction

`createAuthAccessApi(db, entity, field)` gives an app synchronous memberships,
invitations and access requests for one role map, the way `createAuthIdentityApi`
does for accounts. Every write joins the open transaction, so an account, its
membership and its invitation use commit or roll back together.

- `prepare()` creates the invitation, request and membership tables when missing.
  Use it when the app needs them before `prepareSchema()`, for example to move
  its old rows at start.
- `membership` names the table and columns for the app's own read joins.
- The app authorizes the actor first. `keepAtLeast` is still enforced; only
  `removeTarget` and `removeUser` skip it.

## Roles and the last-holder guard

A map field declares its roles: `map(ref('User'), { role: ['owner', 'member'] })`.

Add `keepAtLeast` to block the change that would leave a role empty:

```js
map(ref('User'), { role: ['owner', 'member'], keepAtLeast: { owner: 1 } })
```

- `setRole` (a demotion) or `remove` that would leave fewer than the minimum holders is
  refused with status 409, before any event is written.
- The check runs inside the dispatch transaction. Without a database it fails closed
  (status 500).
- Each `keepAtLeast` key must be one of the field's roles, and the value a positive
  integer. Otherwise the field declaration throws.

## Attempt limits

`app.auth({ rateLimit: { … } })` limits sign-in, sign-up and password-reset requests.
Three windows apply:

| Window | Key | Default per window |
| --- | --- | --- |
| `maxPerIp` | Client address | 30 |
| `maxPerIdentity` | Username or email typed (lowercased, hashed) | 10 |
| `maxPerAccount` | Account id, once the account is known | 120 |

`windowMs` defaults to 60 000.

- An attempt counts only if every window it touches has room. Otherwise nothing is
  counted, and the reply is status 429 with a retry time.
- A successful sign-in gives its attempts back. Failed ones add up.
- `trustedProxyHops` (default 0) says how many proxies sit in front of the app. The
  client address is then the `X-Forwarded-For` entry that many hops from the right.
  At 0, the header is ignored, so a caller cannot choose its address. If the header has
  fewer entries than the hop count, the socket address is used.

## Sessions

- Each session row stores its own `expiresAt`. Request checks and the reaper both read it.
- Cookie (`sid`) and `Authorization: Bearer` are checked the same way, against the
  digest of the token.
- `app.auth({ cookieName })` renames the session cookie. The default is `sid`.
  Register, login, logout, `/auth/me`, and resume all use the new name. The old `sid`
  cookie is then ignored. The name must be a plain cookie token: letters, digits, and
  ``!#$%&'*+-.^_`|~``. An empty name, a space, `;`, `=`, or any other character throws
  when `app.auth()` is called.
- `app.auth({ includeTokenInResponse: true })` also returns the raw token in the login
  and register JSON as `token`, next to the cookie. Use it for clients that send
  `Authorization: Bearer`. The default is `false`, so the token is only in the cookie.
  The token is a secret. Store it like a password.

## Migrations

| Version | Name | Change |
| --- | --- | --- |
| 10 | `auth-session-expiry` | `Session.expiresAt`, backfilled from `createdAt` plus the default duration |
| 11 | `auth-invitation-token-hash` | `Invitation.tokenHash` and `email`. Legacy plain codes are digested and cleared |
| 12 | `auth-user-profile` | `User.profile` (JSON text) |

## Behaviour changes

- New password writes are argon2id. Existing scrypt and legacy hashes still verify.
- Sign-up needs an invitation by default.
- Invitation codes are stored as digests. Direct invitations are accepted by id.
- Session expiry is per row. `sessionPrincipalOf` no longer takes `durationMs`.
- Sign-in, sign-up and reset requests are rate limited.
