# W15-A receipt — flow-consistency · login → session → logout (zero-finding wave)

- Date: 2026-10-05 01:2x–01:4x local (cycle W15-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `src/auth/session.ts` + `src/auth/routes.ts` (login/logout/me) +
  `public/workbench-client.mjs` auth wrappers. TOTP internals excluded (W10-TOTP).

## Auditor outcome

Zero findings. Two refuted non-findings + one honest coverage boundary:
- Expired sessions denied immediately (not merely at cleanup): `sessionPrincipalOf` checks the
  timestamp (`session.ts:165-178`); 401-before-cleanup test (`auth-routes.test.mjs:296-308`).
- Logout deletes the Session row AND expires the cookie (`routes.ts:275-284`; test `:203-219`).
- Speculative stale in-memory signed-in indicator: no such auth-state store exists in the inspected
  client surface — coverage boundary, not a defect.

## Checker gate

- `ses_ef79e5261ffeJ3wxJ52yLEOchp` ("login→session→logout non-finding verification"); identity
  verified (opencode-go / space-bunny-free, succeeded, cost 0).
- Verdicts: **N1 NONFINDING-SUPPORTED · N2 NONFINDING-SUPPORTED** (no authed route bypasses
  `sessionPrincipalOf`; no logout path misses the row deletion).

## Tickets

None.

## Re-audit trigger

If a browser auth-state store/bootstrap is added, or when browser-level tests cover
login → expiry → logout → re-login.

## Coverage gaps

No end-to-end browser journey (Node fetch tests simulate cookie transfer manually); the client
wrapper exposes request wrappers only.
