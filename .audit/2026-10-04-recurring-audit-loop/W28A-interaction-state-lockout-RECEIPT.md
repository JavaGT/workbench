# W28-A receipt — interaction-state · lockout lifecycle (1 test-coverage filing)

- Date: 2026-10-05 12:1x–12:4x local (cycle W28-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `src/auth/lockout.ts` + login/TOTP consumers + focused tests
  (clean at baseline; no auth UI exists in the authored surface).

## Claims → verdicts → dispositions

- **C1 active login-lock response untested → CONFIRMED, FILED as #260.** No test executes the
  active-lock login branch ("account locked" zero matches in test/); the TOTP twin IS asserted
  (`totp.test.mjs:961` asserts `retryAfterMs`) — asymmetric coverage on an auth contract. Checker
  `ses_ef760b170ffeY0hrLev4W9h1Sp` (identity-verified).
- **C2 no countdown surface → CONFIRMED, receipt-only.** `retryAfterMs` is API-only with zero
  public/projects consumers — not a defect while no login UI exists in-repo.

## Non-findings held

Expired locks recover (new series + successful login, `auth-routes.test.mjs:161,168`); TOTP
threshold/retry-hint/expiry-relock states all covered (`totp.test.mjs:899,949`).

## Tickets

- **#260** — login-lock response coverage asymmetry. Mirrors the TOTP assertion; also covers the
  unasserted counter-reset (`routes.ts:252`).

## Re-audit trigger

When a first-party login UI lands (then C2's countdown communication becomes a real surface), or
when the lockout response contract changes.

## Coverage gaps

No live interface exercised (none exists in-repo); downstream applications out of scope.
