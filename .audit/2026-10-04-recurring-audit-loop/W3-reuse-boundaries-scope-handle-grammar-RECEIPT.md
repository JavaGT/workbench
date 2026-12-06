# RECEIPT — workbench recurring-audit loop, cycle W3 (reuse-boundaries / Scope-handle grammar pack)

```text
WAVE_ID: workbench-recurring-audit-loop/W3-reuse-boundaries-scope-handle-grammar
OUTCOME: auditor zero findings; checker REFUTED one non-finding clause and surfaced a concrete
  divergence → filed as JavaGT/workbench#236 ([speculative] Investigate …, labels speculative +
  needs-triage).

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; cited files clean at HEAD
  (foreign-dirty composite-patch-projector.ts honestly EXCLUDED by the auditor — declared gap).
RUNTIME_REVISION: checker executed the grammar suites (event-handle, replay-decision-parity,
  scope-handle — 15/15 green); rest source-led.

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w3, no exclusions, selected
reuse-boundaries (audit-code-reuse-boundaries).

TARGET: Scope-handle identity grammar + consumers — src/scope-handle.ts, live-delivery-core.ts,
live-fanout.ts, search-staleness.ts, principal-snapshot-scope.ts, event-handle.ts,
replay-decision.ts.

EVIDENCE_MATRIX: scope-handle parse/classification consumers, revocation validation, snapshot
grammar, event/replay authorities EXERCISED; composite-patch scope extraction NOT EXERCISED
(foreign-dirty file — declared, becomes the re-audit trigger once clean).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-3/final-report.md.
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-3/check-packet.md. Session
  ses_ef9d39478ffe329BS7fXsSm6r3; identity verified via `opencode session export`
  (opencode-go/space-bunny-free, cost 0, succeeded).

CLAIMS → VERDICTS → DISPOSITIONS:
- N1 revocation-validation decomposition → NONFINDING-SUPPORTED.
- N2 bare-name collection fallback → NONFINDING-SUPPORTED (adjacent observation recorded: the
  bare-name-as-collection fallback is restated at live-admission.ts:52-57 and live-fanout.ts:543-544
  — three sites, no single authority; small, not filed).
- N3 PrincipalSnapshot distinct semantics → NONFINDING-SUPPORTED with factual correction: it IS a
  valid scope key by design (test/principal-snapshot-scope.test.mjs:32; compile.ts:166 reserves the
  name) — "shares only a delimiter" was wrong; conclusion unaffected.
- N4 event/replay sole authorities → clause 1 SUPPORTED (tested, green; browser embed is a marked
  GENERATED block with a 25-case parity corpus), clause 2 REFUTED: parseEventType (exported,
  src/internal.ts:34) is bypassed by clean sources — src/composite-journal.ts:96-108 (regex +
  suffix re-derivation; diverges: Note.title.set → null vs fieldSet; 3-part natives outside
  operated|retired|restored) and src/search-staleness.ts:639-642 (split('.') forces updated).
  → FILED as workbench#236 speculative investigation (dedup: #195 is the adjacent Action-type
  decision, explicitly different grammar; facts/hypothesis separated; bounded validation + close
  conditions in-ticket).

DISPOSITIONS: 1 speculative filing, 0 duplicates, recorded small observations (three-site fallback
restatement; composite-patch-projector re-audit trigger when clean).

COMPLETION: second consecutive wave where checker execution/correction upgraded the record.
Coverage gaps: composite-patch seam (dirty), colon-delimited formats screened not traced.
UNCONFIRMED: Luna served identity beyond invocation parameters. Re-audit triggers:
composite-patch-projector.ts once clean; #236's investigation outcome.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W3 · seed
`wb-2026-10-04-w3` · auditor GPT 6 Luna via codex · checker `ses_ef9d39478ffe329BS7fXsSm6r3`
(opencode-go/space-bunny-free, cost 0, succeeded) · baseline `a777b9529` · filed workbench#236.
