# RECEIPT — workbench recurring-audit loop, cycle W12-B (surface-craft / chat demo)

```text
WAVE_ID: workbench-recurring-audit-loop/W12B-surface-craft-chat-demo
OUTCOME: auditor held 3 source-level concerns (0 findings filed by auditor); checker REFUTED all
  three holds with executed/computed evidence (DOM harness: 0 active rows at rest across all four
  paths — .chat.active dead; WCAG arithmetic: #999/#fff 2.85:1, borders 1.28:1) → filed as
  JavaGT/workbench#244 (clustered a11y/craft ticket: keyboard-inoperable rows, unnamed + button,
  dead selected-chat indicator, sub-threshold contrast).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; target file
  projects/chat/public/index.html clean at HEAD.
RUNTIME_REVISION: checker executed a faithful DOM harness (all four user paths) and computed WCAG
  ratios from the declared palette; harness bug (className/classList split → false pass) disclosed
  and corrected.

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w12B, no exclusions, selected
surface-craft (audit-ui-craft), source-led public/ variant; target = projects/chat demo
(stress-test app, clean files only).

TARGET: projects/chat/public/index.html — sign-in, chat create/list/select, composer/send, with
projects/chat/README.md as context.

EVIDENCE_MATRIX: sign-in copy/fields/error anchor, empty state, row selection, creation control,
composer/send feedback EXERCISED (source); responsive/contrast/rendered NOT EXERCISED by auditor
(declared) — contrast subsequently COMPUTED by checker from declared hex (arithmetic, not
rendering-dependent).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-12B/final-report.md.
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-12B/check-packet.md. Session
  ses_ef96f285affeMM5ImNhBWl9C3z (workbench project); identity verified via
  `opencode session export` (opencode-go/space-bunny-free, cost 0, succeeded).

CLAIMS → VERDICTS → DISPOSITIONS:
- N1 keyboard/AT hold → REFUTED (source-decidable; rows lack tabindex/role/handlers; + button
  unnamed) → folded into #244 item 1.
- N2 transient highlight → REFUTED and UPGRADED (permanent absence; harness across all four paths;
  .chat.active dead) → #244 item 2.
- N3 contrast/prominence → REFUTED (arithmetic: 2.85:1, 4.29:1, 4.48:1, 1.28:1 failures; error and
  username pass) → #244 item 3.

DISPOSITIONS: 1 clustered filing, 0 folds, 0 duplicates (dedup sweep clean). Max-3 respected.

COMPLETION: the auditor's holds were over-cautious — checker executed/computed what the auditor
reserved for rendering. Remaining rendering-dependent checks (real AT, both color schemes despite
hardcoded palette, narrow widths) remain in #244's validation list. UNCONFIRMED: Luna served
identity beyond invocation parameters. Re-audit trigger: after #244's fixes, re-walk the four paths
at both widths.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W12-B · seed
`wb-2026-10-04-w12B` · auditor GPT 6 Luna via codex · checker `ses_ef96f285affeMM5ImNhBWl9C3z`
(opencode-go/space-bunny-free, cost 0, succeeded) · baseline `a777b9529` · filed workbench#244.
