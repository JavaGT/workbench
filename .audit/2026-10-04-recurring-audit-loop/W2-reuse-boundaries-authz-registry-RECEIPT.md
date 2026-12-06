# RECEIPT — workbench recurring-audit loop, cycle W2 (reuse-boundaries / authz check registry)

```text
WAVE_ID: workbench-recurring-audit-loop/W2-reuse-boundaries-authz-registry
OUTCOME: 1 CONFIRMED finding filed — JavaGT/workbench#235 (duplicate ref-role declarations
  silently re-bind the named check; registry last-wins vs owner-stamping first-wins split-brain).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; checker confirmed cited files
  clean at HEAD (foreign drift confined to annotated-text*/composite-patch*/etc.).
RUNTIME_REVISION: source-led wave; no tests executed (auditor read tests as intended-state
  evidence; checker verified contract docs + reachability by source).

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w2, no exclusions, selected
reuse-boundaries (audit-code-reuse-boundaries).

TARGET: shared authorization check registry — src/registry.ts + consumers (scope-sql.ts:139,
row-grant.ts:89, authz.ts:46, search-plugin.ts:393, authorization-adapter.ts:398, entity/crud.ts,
entity/codegen-crud.ts, explain.ts).

EVIDENCE_MATRIX: registry population + collision classes EXERCISED; both consumer faces EXERCISED;
runtime execution NOT EXERCISED; app-declaration inventory EXERCISED by checker (no live duplicate
roles — impact latent).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-2/final-report.md.
- Checker: Space Bunny via opencode CLI FROM THE WORKBENCH CWD (lesson applied), packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-2/check-packet.md. Session
  ses_ef9da02a1ffedkxBtuelZU4Bq8 (workbench project — note: `opencode session list` is
  project-scoped, so cross-repo check sessions only list from the audited repo's cwd); identity
  verified via `opencode session export` (opencode-go/space-bunny-free, cost 0, succeeded).
  Checker disproof work: post-build guard search (entity/compile.ts:215-259, authz.ts:47-58,
  search-plugin/authorization-adapter rebuilds), contract docs (registry.ts:25-34, DECISIONLOG #54),
  declaration reachability (field.ts:205-207, makeDescriptor:58-65), live-usage inventory, plus
  corroborating discovery: ownerFieldOf/codegenOwnerField FIRST-wins vs registry/explain LAST-wins
  → stamped owner denied by is.owner(). Citation corrections adopted (loop :79-87, assignment
  :82-85, near-miss guard authz.ts:47-58).

CLAIMS → VERDICTS → DISPOSITIONS:
- F1 duplicate ref-role silent overwrite → CONFIRMED (split-brain upgrade adopted). → FILED as
  workbench#235 (bug, needs-triage; dedup sweep #225/#149/#121/#4 — no same root).
- Non-findings held: declared-vs-ref throws (test-pinned); map-role deliberate skip.

DISPOSITIONS: 1 filing, 0 folds, 0 duplicates. Max-3 respected.

COMPLETION: checker's independent corroboration upgraded severity (write/check split-brain) before
filing. Coverage gaps: no runtime execution; app-declaration inventory is point-in-time.
UNCONFIRMED: Luna served identity beyond invocation parameters. Re-audit trigger: after #235's
guard lands, re-run the registry seam (or when an application first declares two same-role refs).
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W2 · seed
`wb-2026-10-04-w2` · auditor GPT 6 Luna via codex · checker opencode-go/space-bunny-free
(identity-verified) · baseline `a777b9529` · filed workbench#235.
