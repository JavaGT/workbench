# RECEIPT — workbench recurring-audit loop, cycle W10 (interaction-state / search-plugin materialization lifecycle)

```text
WAVE_ID: workbench-recurring-audit-loop/W10-interaction-state-search-plugin-materialize
OUTCOME: 1 CONFIRMED finding filed — JavaGT/workbench#243 (overlapping same-identity/same-fence
  search-plugin materializations publish out of start order; checker REPRODUCED at baseline against
  the committed build and widened scope to failure/prepare branches).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; cited files clean at HEAD.
RUNTIME_REVISION: checker executed the baseline reproduction against the committed build (newer
  run {documents:99} at gen 2, older-finishing-last published {documents:1}) and the module suite
  (50/50 pass — overlap test covers identity-change only).

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w10, no exclusions, selected
interaction-state (audit-ui-interaction-state), source-led lifecycle review (rendered cells
NOT APPLICABLE).

TARGET: search-plugin materialization lifecycle — src/search-plugin.ts (materialize + fences +
identity guards + recordFailure) with consumers src/search-reconcile.ts and src/app.ts.

EVIDENCE_MATRIX: success/failure/stale/identity-overlap transitions EXERCISED (source + tests
reviewed); runtime concurrency probe NOT EXERCISED by the auditor (the checker then executed the
deterministic repro); rendered UI NOT APPLICABLE (headless seam).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-10/final-report.md.
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-10/check-packet.md. Session ses_ (workbench
  project; id logged in the filing session); identity verified via `opencode session export`
  (opencode-go/space-bunny-free, cost 0, succeeded). Checker work: serialization absence proven
  (no queue/lock/in-flight guard; contextOf :552-566; reconcileBatches :412-458; clock.ts:79-87 +
  app.ts:1021 fire-and-discard), executed baseline repro, scope widening (failure branch :829-841 →
  recordFailure :568-579 also bumps entry.fence; late prepare downgrades ready→building), fix shape
  (capture generation; compare at completion like the identity guard), citation corrections
  (success write :814-819; identity guard :798-808; test :806-846).

CLAIMS → VERDICTS → DISPOSITIONS:
- F1 same-identity/same-fence overlap publishes out of start order → CONFIRMED (executed repro;
  scope widened to failure/prepare branches). → FILED as workbench#243 (bug, needs-triage; dedup
  sweep clean).
- Non-findings held: fence guard, identity guard, retry-metadata recovery (all test-covered).

DISPOSITIONS: 1 filing, 0 folds, 0 duplicates. Max-3 respected.

COMPLETION: first executed-reproduction filing of the campaign. Coverage gaps: rendered UI (N/A),
runtime probe by the auditor (checker performed it). UNCONFIRMED: Luna served identity beyond
invocation parameters. Re-audit trigger: after #243's one-line generation guard lands, add the
deterministic gated-first/completed-second test and re-run this seam.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W10 · seed
`wb-2026-10-04-w10` · auditor GPT 6 Luna via codex · checker opencode-go/space-bunny-free
(identity-verified, workbench project) · baseline `a777b9529` · filed workbench#243.
