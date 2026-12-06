# RECEIPT — workbench recurring-audit loop, cycle W10-TOTP (interaction-state / TOTP challenge lifecycle)

```text
WAVE_ID: workbench-recurring-audit-loop/W10-TOTP-totp-challenge-lifecycle
OUTCOME: auditor zero findings (strong candidate held); checker 3/3 NONFINDING-SUPPORTED with deep
  verification (seven settlement branches, single-threaded reserve analysis, deleted-user variant).
  Out-of-scope checker notes recorded, not filed: no test asserts release-on-gone (coverage gap);
  loginChallengeStore.get exported/documented with zero call sites (dead surface).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; cited files clean at HEAD.
RUNTIME_REVISION: source-led wave; checker source-traced settlement branches.

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.
DUAL-W10: ran concurrently with the other coordinator's cycle-10 (search-plugin materialization —
its F1 came back CONFIRMED via an accidental packet swap during this wave's check dispatch; that
verdict belongs to their wave, not recorded as a disposition here).

SELECTION (full JSON in worker report): seed wb-2026-10-04-w10, no exclusions, selected
interaction-state (audit-ui-interaction-state); server-side lifecycle pack (UI cells N/A).

TARGET: TOTP pending-login challenge lifecycle — src/auth/login-challenge.ts +
src/auth/routes.ts consumer.

EVIDENCE_MATRIX: issue/binding/TTL/attempt-cap, reserve + duplicate + stale-claim, valid/invalid
outcomes, rollback-retry + ambiguous commit, enrollment-loss EXERCISED (source + tests inspected);
browser UI, multi-process/restart NOT EXERCISED (declared; in-memory store documented single-node).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-10/final-report.md.
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-10/check-packet-totp-v2.md (distinct filename after
  the dual-W10 packet-path collision). Session ses_ef982bf9affe8IzMfIqjscKTu7; identity verified
  via `opencode session export` (opencode-go/space-bunny-free, cost 0, succeeded). Checker work:
  seven settlement branches traced (each settles once, no double-release/leak; begin-throw with
  failing rollback lands ambiguous→finalize); reserve has no async boundary (no interleave on the
  single-threaded loop; no cluster/worker_threads in src/); enrollment-loss closes under write lock
  with genuine re-entry (session minted when no enabled enrollment); test :1176-1201 is the real
  ambiguous-commit assertion (citation fix); noted NO test asserts release-on-gone.

CLAIMS → VERDICTS → DISPOSITIONS:
- N1 settlement follows outcome → NONFINDING-SUPPORTED.
- N2 duplicate submission rejected → NONFINDING-SUPPORTED.
- N3 enrollment-loss hold sound → NONFINDING-SUPPORTED (with the release-on-gone test gap recorded).

DISPOSITIONS: zero filings; bounded coverage + recorded test gap.

COMPLETION: coverage gaps — browser UI, multi-process/restart (declared). UNCONFIRMED: Luna served
identity beyond invocation parameters. Re-audit trigger: multi-process auth routing, or changes to
the challenge store's process-local contract; add the release-on-gone assertion when touching this
suite.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W10-TOTP · seed
`wb-2026-10-04-w10` · auditor GPT 6 Luna via codex · checker `ses_ef982bf9affe8IzMfIqjscKTu7`
(opencode-go/space-bunny-free, cost 0, succeeded) · baseline `a777b9529` · zero filings.
