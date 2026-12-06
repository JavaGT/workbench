# RECEIPT — workbench recurring-audit loop, cycle W11-B (contract-reality / derived-resource lifecycle)

```text
WAVE_ID: workbench-recurring-audit-loop/W11B-contract-reality-derived-resource
OUTCOME: auditor zero findings (2/2 non-findings checker-verified SUPPORTED with independent
  corroboration: batchSize bounds rebuild ATTEMPTS not successes — an all-failing registry would
  otherwise walk every resource in one pass; historical scope-8057/ test copy asserted
  {processed:1, remaining:1} for a FAILED rebuild, confirming attempts-semantics; failure stays
  visible via remaining counting stale|failed|rebuilding). One real observation recorded, not
  filed: app.ts:1025 discards the reconcileBatches summary — an unused signal, not a misleading
  contract. Dual-W11 with the other coordinator's backup-manager wave (disjoint targets; its check
  packet staged in the shared runtime dir).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; cited files clean at HEAD.
RUNTIME_REVISION: source-led wave (auditor); checker verification by source/consumer trace.

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w11, no exclusions, selected
contract-reality (audit-contract-reality); applied to a clean non-W4 seam.

TARGET: derived-resource lifecycle — src/derived-resource.ts + app.ts startup consumer
(prepareAll/reconcileBatches).

EVIDENCE_MATRIX: state vocabulary/transitions, prepareAll/reconcileBatches returns, startup calls
EXERCISED; onTransition failure behavior, plugin-specific behavior NOT EXERCISED (declared).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-11/final-report.md. Worker noted it ran no checker
  round — coordinator dispatched the verification per protocol (this receipt's checker cell).
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-11/check-packet-derived-resource.md. Session
  ses_ (workbench project, newest at verification time); identity verified via
  `opencode session export` (opencode-go/space-bunny-free, cost 0, succeeded).

CLAIMS → VERDICTS → DISPOSITIONS:
- N1 processed-semantics → NONFINDING-SUPPORTED (attempts-not-successes; sole caller discards;
  authoritative test never asserts it; historical copy confirms).
- N2 startup tolerance → NONFINDING-SUPPORTED (non-authoritative rebuildable data is the declared
  contract; degradation not silent — lastError/attempts durable, failed→rebuilding retried,
  remaining returned; plugin asymmetry explained: plugin index backs a live query path).

DISPOSITIONS: zero filings; bounded coverage + one recorded unused-signal observation.

COMPLETION: coverage gaps — onTransition failure behavior, plugin-specific derived resources
(declared). UNCONFIRMED: Luna served identity beyond invocation parameters. Re-audit trigger: a
consumer that reads the reconcileBatches summary (or logs/metrics on processed), or startup
contract changes for failed derived resources.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W11-B · seed
`wb-2026-10-04-w11` · auditor GPT 6 Luna via codex · checker opencode-go/space-bunny-free
(identity-verified, workbench project) · baseline `a777b9529` · zero filings.
