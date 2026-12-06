# W3 (#145) handoff — COMPLETE

**Author:** opencode subagent. **Date:** 2026-08-25 (final session — slices 5 & 6).
**Repo:** `~/Development/workbench`, branch `main` (never push).

## Status: W3 IMPLEMENTATION COMPLETE
All six milestone slices are committed:

| Slice | SHA | Deliverable |
|---|---|---|
| 1 | `7b39b44` | contribution-policy registry + legacy read-privacy isolation + CI rules |
| 4 | `4541b77` | policy-owned authorization ordering + instrumented no-private-access suite |
| 2 | `6046bc5` | APPLIED compound document compensation (replaces hardcoded noop adapter) |
| 3 | `9706f92` | undo/redo chain integrity (CAS rollback, failure injection, cursor reconstruction) |
| 5 | `eb56366` | special-case retirement census complete + `W3_HISTORY_RETIRED` CI rules ACTIVE |
| 6 | `63d95b0` | W3 deletion-harness mutations + remove-contribution-policy guard |

## What slice 5 retired (rg-zero across src/build/declarations/public)
`annotatedMove`, `annotatedMoveActionTypes`, `hasAnnotatedMoveCapability`,
`ANNOTATED_TEXT_COMPENSATION`, the loose annotated-classifier option
(`annotatedEntities`/isAnnotatedScope/scopeContainsAnnotatedText/
receiptContainsAnnotatedText) — all gone from durable-history/annotated-kernel/
crud. Movement is exclusively contribution-policy-driven (native inserts run
nativeInsertPolicies; read privacy is the declaration-derived
`privateHistoryScopes` used ONLY by actions()/events()). The
`W3_HISTORY_RETIRED` marker in `src/history-contribution-policy.ts` activates
the checker's retire/boundary/surface rules.

## What slice 6 added
`scripts/deletion-test-annotated-text-composition.mjs` now runs
`remove-contribution-policy`, `restore-legacy-classifier`, and
`import-legacy-privacy-into-history-move` (all firing), with a checker-run mode
for the static-gate mutations (copies src/, index.d.ts, and the checker into the
temp tree). `remove-contribution-policy` is backed by a real engine guard:
durable-history refuses to compensate a compound envelope whose outer action
has no registry policy (generic history cannot interpret a compound origin).

## Final gates (all green on `63d95b0`)
- `check-annotated-text-single-authority` → ok (retire rules ACTIVE).
- Acceptance-chain suites: 76 pass / 0 fail — collaborator-preserving
  edit→insert→undo→redo (compound-compensation), CAS rollback + failure
  injection + cursor reconstruction (compound-chain), native inserts run the
  policy (annotated-text-history), revocation opacity (compound-authorization),
  erasure invalidation + delete-history (erasure suites) all green.
- Flagships (compound-private-fact-commit / composite-move / composite-race /
  history-read-facade): 34 pass / 0 fail.
- Deletion harness: 15 mutations ok (incl. the 3 new W3 ones).

## Concurrent-lane note
Only `src/schema-exact-validation.ts` (+ build mirror) remains dirty — the
v16/perf lane's in-flight file; it was never touched. Its earlier operated-
event/committed-log/region-operation/erasure/post-commit work was committed by
that lane as it progressed.

## Remaining work (none for W3 impl)
No open W3 slices. Downstream: Scope S1 pin advance (after this Workbench work
is reviewed/pushed), then Scope S2 (#954 integration). The retirement marker +
CI rules are live, so any future re-introduction of the retired symbols or a
second contribution classifier fails the single-authority gate.