# RECEIPT — workbench recurring-audit loop, cycle W1 (flow-consistency / annotated-text redaction journey)

```text
WAVE_ID: workbench-recurring-audit-loop/W1-flow-consistency-annotated-redaction
OUTCOME: auditor returned zero findings; checker REFUTED two of three non-findings by EXECUTING the
  cited tests — the refutation exposed a real baseline defect, filed as JavaGT/workbench#234.

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  branch main ahead 12/behind 61, heavy foreign dirty state — preserved; read-only campaign,
  no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb at dispatch; checker confirmed
  HEAD == baseline and cited files byte-identical (57-file foreign drift in src/+build/ does not
  touch cited sites).
RUNTIME_REVISION: checker executed browser specs (dirty worktree AND pristine git-archive baseline)
  and unit suites (annotated-text-editor.test.mjs 59/59; annotated-text-redaction-editing.test.mjs
  incl. 17/17 position-redacted coords).

AUTHORIZATION: owner rotation decision 2026-10-04 ~21:57; workbench CAMPAIGN.md (adapted protocol);
  worker read-only (codex sandbox); coordinator owns check, filing, receipts (uncommitted per
  policy).

SELECTION (full JSON in worker report): seed wb-2026-10-04-w1, no exclusions (round 1), selected
  flow-consistency (audit-ui-flow-consistency), source-led variant on public/ per the adapted
  protocol.

TARGET: annotated-text editing journey — public/workbench-annotated-text-editor.mjs +
  public/workbench-client.mjs: redaction placeholders → position mapping → authoring dispatch →
  optimistic display → settlement/recovery.

EVIDENCE_MATRIX: display/wire reconstruction, selection mapping, edit routing, optimistic cleanup,
  IME composition — EXERCISED (source + browser tests inspected); browser/AT/offline runtime —
  NOT EXERCISED.

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-1/final-report.md. Identity rests on invocation
  parameters.
- Checker: Space Bunny via opencode CLI. DISPATCH LESSON (recorded): first dispatch ran from the
  scope cwd — all workbench reads auto-rejected; the checker honestly returned UNVERIFIED ×3 rather
  than fabricate verdicts (session of the failed attempt retained as evidence of the failure mode).
  Re-dispatch from the workbench cwd: session ses_ef9ea2412ffe9rXkdruTm19mrX, identity verified via
  `opencode session export` (opencode-go/space-bunny-free, cost 0, succeeded). Checker work: HEAD
  drift check, cited-file byte-compare, browser specs executed in pristine git-archive baseline,
  unit suites executed, prior-docs sweep (docs/annotated-doc-interaction-parity-rescope.md,
  docs/annotated-doc-replica-ownership-audit.md — informational).

CLAIMS → VERDICTS → DISPOSITIONS:
- N1 (auditor non-finding: redaction skip proven by passing tests) → REFUTED: the cited browser
  tests fail at pristine baseline — applied sensitive annotations never settle into
  session.document.ranges (index.html:776 settlement throw), so no confidential span exists and the
  reader-edit assertions are unreachable. → FILED as workbench#234 (bug, needs-triage; dedup sweep:
  #121 stuck-spinner and #4 parity epic are different roots).
- N2 (boundary-affinity proven by passing tests) → REFUTED: same settlement root; affinity
  membership never exercised (:986/:1031/:1076). → folded into #234's scope.
- N3 (failed-dispatch cleanup) → NONFINDING-SUPPORTED (source trace + 59/59 unit suite + server
  redaction coords 17/17).
- Checker's out-of-scope observation: cross-LF affinity remains an open gap in the parity-rescope
  doc — recorded here, not filed.

DISPOSITIONS: 1 filing (#234), 1 fold-into-filing, 1 held non-finding. Zero duplicates.

COMPLETION: the checker gate proved decisive — a zero-finding audit wave converted into a confirmed
  baseline defect because the checker executed the cited evidence instead of reading it. Coverage
  gaps: full annotated-doc.spec.mjs family classification pending (listed as #234 validation step
  1); browser/AT/offline NOT EXERCISED. UNCONFIRMED: Luna served identity beyond invocation
  parameters. Re-audit trigger: after #234's fix lands, re-run this exact journey (W-redraw) to
  verify the confidential-span properties go green.
```

Provenance line: wave
`.audit/2026-10-04-recurring-audit-loop/` (workbench) W1 · seed `wb-2026-10-04-w1` · auditor GPT 6
Luna via codex · checker `ses_ef9ea2412ffe9rXkdruTm19mrX` (opencode-go/space-bunny-free, cost 0,
succeeded; failed-cwd attempt preserved) · baseline `a777b9529` · filed workbench#234.
