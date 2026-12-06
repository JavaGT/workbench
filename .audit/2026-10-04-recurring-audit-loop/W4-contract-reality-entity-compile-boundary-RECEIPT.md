# RECEIPT — workbench recurring-audit loop, cycle W4 (contract-reality / declaration→compiled-entity boundary)

```text
WAVE_ID: workbench-recurring-audit-loop/W4-contract-reality-entity-compile-boundary
OUTCOME: zero findings; checker 3/3 NONFINDING-SUPPORTED with independent corroboration (template
  provenance, fail-closed try-wrappers, single INSERT authority). Two caveats recorded, not filed:
  compile.ts:480 1=1 IS reachable but is the documented no-grant design (1=0 at :479 fires first);
  createPolicy skips validateMutation by design (:703-705) and its users mint server-owned tokens.

REPOSITORY / WORKTREE: JavaGT/workbench, /Users/server/Development/workbench (shared checkout,
  read-only campaign, no commits)
BASELINE / DIRTY_STATE: a777b9529856118a2da424a6b0606b83d05208cb; cited files clean at HEAD.
RUNTIME_REVISION: source-led wave (auditor); checker verification by source trace.

AUTHORIZATION: workbench CAMPAIGN.md adapted protocol; owner route directive 2026-10-04 ~16:15.

SELECTION (full JSON in worker report): seed wb-2026-10-04-w4, no exclusions, selected
contract-reality (audit-contract-reality). Note: worker-transcribed catalog sha256 in its JSON
differs by one character from all other draws (…966cb… vs …966bc…) — transcription typo, recorded;
selection itself is the recorded family.

TARGET: declaration→compiled-entity boundary — src/entity/compile.ts with crud.ts, scope-sql.ts,
auth/membership.ts, http-crud-dispatch.ts, live-admission.ts as consumers/context.

EVIDENCE_MATRIX: declaration shape/reserved slots, authz compilation + absent-grant handling,
schedule/effect/tier handling, CRUD+projection assembly, scoped row lookup + live admission —
EXERCISED; runtime/test execution, blind predictions NOT EXERCISED (declared).

CELL_RECEIPTS:
- Auditor: GPT 6 Luna via codex exec (-m gpt-6-luna -s read-only), report
  /tmp/scope-audit-loop-recurring-audit-loop/wb-4/final-report.md.
- Checker: Space Bunny via opencode CLI from the workbench cwd, packet
  /tmp/scope-audit-loop-recurring-audit-loop/wb-4/check-packet.md. Session ses_ef9ca7daeffeCLnYTDEUGbhxHC;
  identity verified via `opencode session export` (opencode-go/space-bunny-free, cost 0,
  succeeded). Checker disproof: readScope provenance traced to compileEntityAuthz only
  (authz.ts:95,103 → lowerToSql always returns params, scope-sql.ts:621-624); both try-wrappers
  (live-delivery-core.ts:382-385, history-read.ts:88-90) return null = deny; proxy set trap throws
  loud in strict-mode ESM; exactly one entity-row INSERT (compile.ts:697) shared by
  insert/create/createPolicy.

CLAIMS → VERDICTS → DISPOSITIONS:
- N1 no fail-open in scope binding → NONFINDING-SUPPORTED (482-branch dead; only falsy return
  fails closed).
- N2 membership fallback fail-closed → NONFINDING-SUPPORTED (1=0 installed unconditionally; no
  direct readScope binders).
- N3 single write authority → NONFINDING-SUPPORTED (one INSERT; crudHandlers emit events only).

DISPOSITIONS: zero filings; bounded coverage.

COMPLETION: coverage gaps — runtime cases, blind predictions, adjacent compile declarations
(declared). UNCONFIRMED: Luna served identity beyond invocation parameters. Re-audit trigger: a
focused test or consumer trace showing a compiled declaration diverging from its stated contract,
particularly authorization binding or create handling.
```

Provenance line: wave `.audit/2026-10-04-recurring-audit-loop/` (workbench) W4 · seed
`wb-2026-10-04-w4` · auditor GPT 6 Luna via codex · checker opencode-go/space-bunny-free
(identity-verified, workbench project) · baseline `a777b9529` · zero filings.
