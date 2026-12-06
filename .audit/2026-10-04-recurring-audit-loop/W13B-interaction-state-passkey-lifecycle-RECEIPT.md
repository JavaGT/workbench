# RECEIPT — workbench recurring-audit loop, cycle W13-B (interaction-state / passkey lifecycle)

```text
WAVE_ID: workbench-recurring-audit-loop/W13B-interaction-state-passkey-lifecycle
OUTCOME: 2 findings — F1 REFUTED (challenge-race impossible: consume is synchronous get→delete with
  no await, and consume-before-verify is exactly what makes replay impossible; second request 400s
  at routes.ts:361-363/406-408), F2 CONFIRMED and UPGRADED → filed as JavaGT/workbench#245
  (attestation never verified → attacker-fabricable duplicate credentialIds → nondeterministic
  findOne lockout + incomplete revocation) and workbench#246 (framework gap: single-column unique
  index undeclarable — compile requires ≥2 fields; unique only on raw TableDeclaration).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; src/auth, entity/compile.ts,
  entity/query.ts, sqlite-schema.ts byte-identical at HEAD.
RUNTIME_REVISION: source-led wave (auditor + checker); no runtime repro (declared).

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w13B, no exclusions, selected
interaction-state (audit-ui-interaction-state); server-side auth pack (UI N/A).

TARGET: passkey enrollment/sign-in lifecycle — src/auth/passkey.ts, routes.ts, entities.ts;
  test/passkey.test.mjs as contract evidence.

EVIDENCE_MATRIX: challenge issue/TTL/sequential reuse, registration→verification→storage,
  authentication→counter→session, failed/expired recovery, enrollment-loss EXERCISED; concurrent
  reuse, cross-process, rendered UI, credential-ID uniqueness, user-verification policy
  EXERCISED at source (concurrency/runtime declared gaps — resolved by checker analysis for F1).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-13B/final-report.md.
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-13B/check-packet.md (sharp disproof angles:
  await-boundary in consume; consume-vs-verify ordering; framework uniqueness mechanisms; WebAuthn
  spec comparison). Session ses_ (workbench project, newest at check time); identity verified via
  `opencode session export` (opencode-go/space-bunny-free, cost 0, succeeded).

CLAIMS → VERDICTS → DISPOSITIONS:
- F1 challenge race → REFUTED (consume passkey.ts:112-116 synchronous Map.get→Map.delete; handlers
  non-async at routes.ts:346/:391 — no yield point between consume and verify; replay 400s before
  Session.create). Refutation recorded: the auditor's consume-before-verify ordering is the safe
  design.
- F2 credential-ID uniqueness/attestation → CONFIRMED, upgraded (attacker-fabricable via unverified
  attStmt; nondeterministic findOne lockout; delete removes one row leaving attacker credential
  live; framework cannot declare single-column unique). → #245 (auth defect) + #246 (framework
  unique-slot gap), both bug/needs-triage class; dedup vs #231 clean (naming surface).

DISPOSITIONS: 2 filings (1 auth defect + 1 framework gap), 1 refutation recorded, 0 duplicates.
Max-3 respected.

COMPLETION: the sharpened disproof question (await-boundary) killed the weak claim and the same
check strengthened the strong one — the gate working in both directions. Coverage gaps: runtime
concurrency, rendered UI (declared). UNCONFIRMED: Luna served identity beyond invocation
parameters. Re-audit trigger: after #245/#246 fixes, re-run this lifecycle with the duplicate-
registration and id/rawId-match tests from #245's validation list.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W13-B · seed
`wb-2026-10-04-w13B` · auditor GPT 6 Luna via codex · checker opencode-go/space-bunny-free
(identity-verified, workbench project) · baseline `a777b9529` · filed workbench#245, #246.
