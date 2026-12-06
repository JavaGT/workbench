# RECEIPT — workbench recurring-audit loop, cycle W16-B (module-shape / application-table safety seam)

```text
WAVE_ID: workbench-recurring-audit-loop/W16B-module-shape-application-table-guard
OUTCOME: auditor zero findings (3 holds); checker REFUTED two — N3 probed bypass filed as
  JavaGT/workbench#249 (application-table guard accepts FTS5 virtual tables for bounded writes;
  writes fan out to undeclared shadow tables; fail-closed classification gap, framework vocabulary
  exists unused); N1 refuted → extraction candidate recorded (record→SQL helpers concentrate ≈−9
  net, one concept; guard header :4-8 argues the case). N2 NONFINDING-SUPPORTED (no consumer
  reimplements a guard promise).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; cited files clean at HEAD.
RUNTIME_REVISION: checker probed the built module (build/application-table-guard.mjs) with a
  virtual-table allowlist scenario; rest source-led.

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w16B, no exclusions, selected
module-shape (audit-code-module-shape).

TARGET: application-table safety seam — src/application-table-guard.ts +
  src/protected-artefact-store.ts + src/erasure-directive.ts.

EVIDENCE_MATRIX: guard boundary, both consumer transaction lifecycles, architecture contract,
  restriction tests EXERCISED (inspected); runtime/benchmarks NOT EXERCISED (declared).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-16B/final-report.md.
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-16B/check-packet.md. Session
  ses_ (workbench project, newest at verification); identity verified via `opencode session
  export` (opencode-go/space-bunny-free, cost 0, succeeded).

CLAIMS → VERDICTS → DISPOSITIONS:
- N1 duplicated SQL helpers held as unproven simplification → REFUTED (deletion test: extraction
  concentrates ≈−9 net; own-header argument applies) → recorded as cleanup candidate, not filed.
- N2 guard boundary correct → NONFINDING-SUPPORTED.
- N3 bypass/escape coverage adequate → REFUTED (virtual-table class untested and unhandled; probe
  evidence) → FILED as workbench#249 (bug, needs-triage; dedup sweep clean).

DISPOSITIONS: 1 filing, 1 recorded cleanup candidate, 0 duplicates. Max-3 respected.

COMPLETION: probe-based refutation (checker ran the built module, not just read it). Coverage
gaps — runtime/test outcomes, other DB configurations (declared). UNCONFIRMED: Luna served identity
beyond invocation parameters. Re-audit trigger: after #249's fix, re-probe the virtual-table class;
also when a third capability adopts applicationTable.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W16-B · seed
`wb-2026-10-04-w16B` · auditor GPT 6 Luna via codex · checker opencode-go/space-bunny-free
(identity-verified, workbench project) · baseline `a777b9529` · filed workbench#249.
