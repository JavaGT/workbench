# RECEIPT — workbench recurring-audit loop, cycle W5 (contract-reality / field-value validation seam)

```text
WAVE_ID: workbench-recurring-audit-loop/W5-contract-reality-field-validation
OUTCOME: auditor zero findings (both non-findings checker-verified SUPPORTED); checker's
  out-of-scope red-suite flag surfaced a confirmed baseline defect → filed as
  JavaGT/workbench#237 (explicit null accepted for non-nullable fields when optional;
  optional/nullable conflated at src/field-strategy.ts:171-172; executed evidence: failing suite
  test at :249 + isolated clean-build repro).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; cited files clean at HEAD.
RUNTIME_REVISION: checker executed node --test on http-crud (passing, incl. :137) and
  field-strategy (FAILING at :249) suites; isolated repro via clean build/ artifacts.

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w5, no exclusions, selected
contract-reality (audit-contract-reality). Catalog sha256 transcribed exactly this wave
(previous cycle's one-char typo noted in W4 receipt).

TARGET: field-value validation/canonicalization contract — src/field-strategy.ts +
  src/entity/crud.ts consumers (create/update/defaults/import).

EVIDENCE_MATRIX: strategy validation/canonicalization order, CRUD consumption, default
  materialization, HTTP test definitions EXERCISED; runtime round-trips, all field kinds and import
  paths NOT EXERCISED (declared).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-5/final-report.md.
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-5/check-packet.md. Session
  ses_ef9c4fba1ffew406m3Y24AjglP (workbench project); identity verified via
  `opencode session export` (opencode-go/space-bunny-free, cost 0, succeeded).

CLAIMS → VERDICTS → DISPOSITIONS:
- N1 canonicalization uniform across create/update/defaults → NONFINDING-SUPPORTED (checker added:
  canonicalize only accepted by text() fields, field.ts:70-96 — the type guard is declared domain).
- N2 annotated-import direct validation → NONFINDING-SUPPORTED (assertAnnotatedTextImportPayload
  confirmed; two further direct-validate sites found — crud.ts:1711, :1815 — inside the documented
  exception; create strips annotatedText before validateMutation, update rejects it).
- Out-of-scope checker flag → #237 (see OUTCOME). Adjacent observation recorded in-ticket:
  strategy/{ordered,map,ephemeral,log}.ts define no validate/canonicalize (map.setRole skips the
  declared roles domain) — same class, not separately reproduced.

DISPOSITIONS: 1 filing (#237), 0 folds, 0 duplicates (dedup: #224 is the inverse defect).

COMPLETION: third filing in five workbench waves; second time the checker's independent test
execution produced the finding. Coverage gaps: persistence round-trips, all field kinds, import
paths (declared). UNCONFIRMED: Luna served identity beyond invocation parameters. Re-audit
trigger: after #237's fix, re-run this seam; the strategy/{ordered,map} validation gap is a
candidate future wave.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W5 · seed
`wb-2026-10-04-w5` · auditor GPT 6 Luna via codex · checker `ses_ef9c4fba1ffew406m3Y24AjglP`
(opencode-go/space-bunny-free, cost 0, succeeded) · baseline `a777b9529` · filed workbench#237.
