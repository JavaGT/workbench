# W18-A receipt — information-architecture · docs capability inventory (1 filing via checker refutation)

- Date: 2026-10-05 02:1x–02:5x local (cycle W18-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `docs/functionality.md` vs `src/index.ts`/`src/server.ts`
  exports (dirty authored files excluded from claim evidence).

## Claims → verdicts → dispositions

- **N1 missing-capability hold → REFUTED → FILED as #254.** The guide's own scope claim
  ("what you import from `workbench`", `:3-5`) makes the annotated-text family (~22 root exports,
  0 guide hits) and the audit subsystem (`createAuditor`/`createDenialAuditor`, 0 hits) in-scope
  omissions; supporting absences: `openReadMirror`, atomic-operations, `machinePrincipal`,
  `principalSnapshot*`, server search plugins. Checker `ses_ef78e9376ffeVghCffZqWqVT7E`
  (identity-verified).
- **N2 loop-grouping hold → NONFINDING-SUPPORTED** (no section claims loop-order; the model is a
  closing mental model at `:461-468`).
- **N3 scoping exclusion (architecture-map fidelity) → NONFINDING-SUPPORTED** (map uses emitted
  `.mjs` names — a distinct document and target).

## Tickets

- **#254** — docs inventory completeness gap. Dedup clean. Validation list includes a doc-parity
  check (every `src/index.ts` export in the guide or the explicit exclusion list).

## Re-audit trigger

After #254's fix (or the parity check's introduction); when new public capability families ship.

## Coverage gaps

Dirty authored files prevented exhaustive signature verification (declared).
