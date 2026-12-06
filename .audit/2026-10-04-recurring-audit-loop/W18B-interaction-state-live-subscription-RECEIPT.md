# W18-B receipt — interaction-state · live subscription lifecycle

- Date: 2026-10-05 01:1x–01:3x local (cycle W18-B)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w18B` → interaction-state. Target: live subscription interaction
  lifecycle — `src/live-admission.ts`, `src/live-connection.ts`, `src/live-fanout.ts` (admission/
  denial, caps, unsubscribe, replacement, teardown). Disjoint from W6/W9/W14-A lifecycles.

## Claims → verdicts → dispositions

- **F1 (minor) — collection replacement rejected at cap → CONFIRMED → FILED as #253.** Admission's
  collection cap (`:199-202`) lacks the same-scope exemption its entity path has (`:196`); admission
  precedes the connection layer's replace/detach (`live-connection.ts:356-397`); fan-out replaces in
  place and exempts replacement (`live-fanout.ts:373`). Reachable by direct WS clients only;
  untested at the cap. Checker `ses_ef7a1c919ffeCvwXWtclh1x02w` (identity-verified).

## Non-findings held (checker did not contest)

Pending-subscribe supersession via generation fences (`:344`, `:465`); per-scope unsubscribe stays
non-terminal; connection close cleans all registrations (`:558`).

## Tickets

- **#253** — collection same-scope replacement at cap. Dedup clean.

## Re-audit trigger

After #253's fix: the bounded cap-replacement case (32 rules → resubscribe one scope → replaced in
place, one rule).

## Coverage gaps

No runtime/socket probes; tests import derived `build/` (dirty at baseline — inspected, not
executed).
