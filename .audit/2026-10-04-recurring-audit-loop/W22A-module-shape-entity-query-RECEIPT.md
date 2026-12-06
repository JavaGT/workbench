# W22-A receipt — module-shape · entity query surface (zero-finding wave)

- Date: 2026-10-05 04:1x dispatch → 09:05 return (host suspended ~4h mid-flight); check 09:14–09:2x
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `src/entity/query.ts` + install point
  `src/entity/compile.ts:673-678` (compile internals excluded — W4's).

## Auditor outcome

Zero findings; two refuted candidates + one speculative hold:
- No predicate-lowering duplication (`findOne` + fluent builder both delegate to `lowerToSql`).
- Raw vs hydrated reads are distinct contracts (`rawRow` documented unhydrated/unauthorizing).
- Splitting `rawRow` into a storage helper held speculative (consumers rely on the same narrow
  operation).

## Checker gate

- `ses_ef773166effedZPmbpJUfYky0M`; identity verified (opencode-go / space-bunny-free, succeeded, cost 0).
- Verdicts: **N1/N2/N3 all NONFINDING-SUPPORTED** — including the sharpened rawRow-misuse angle
  (no consumer uses the unauthorizing path where an authorized hydrated read is required).

## Tickets

None.

## Re-audit trigger

If query APIs gain another execution path, `rawRow` semantics expand, or query execution and
stored-row access start duplicating logic.

## Coverage gaps

No test runs, runtime behavior, SQL identifier safety (declared). Host suspension mid-audit noted;
no evidence loss (codex completed on resume).
