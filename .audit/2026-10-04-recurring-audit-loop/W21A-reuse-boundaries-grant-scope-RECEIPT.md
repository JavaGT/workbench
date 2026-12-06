# W21-A receipt — reuse-boundaries · grant/scope authority (zero-finding wave)

- Date: 2026-10-05 03:4x–04:0x local (cycle W21-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `src/grant.ts` + `src/row-grant.ts` + `src/scope-sql.ts` with
  consumers (dirty `src/router.ts` excluded).

## Auditor outcome

Zero findings; three held non-findings:
- Capability vocabulary single-authority (`grant.ts:8-37`; `operationCategory` normalization
  `row-grant.ts:226-263`); routes/live admission call shared row-admission functions.
- Row SQL derives from compiled `scopeFilter` (`entity/compile.ts:478-483` →
  `http-crud-dispatch.ts:108-117,209-222`); no hand-built row-scoping SQL on inspected paths.
- `rowMatchesScope` is a narrower JS-side verification (conservative deny when unverifiable), not a
  competing query path; tests at `test/row-matches-scope.test.mjs:48-114`.

## Checker gate

- `ses_ef77ecb3dffeLSwSa6nB5RaPBj`; identity verified (opencode-go / space-bunny-free, succeeded, cost 0).
- Verdicts: **N1/N2/N3 all NONFINDING-SUPPORTED** (no duplicated capability literals; no hand-built
  row-scoping SQL on clean paths; no primary-grant consumer of rowMatchesScope).

## Tickets

None.

## Re-audit trigger

If grant/scope SQL consumers or the scope AST evaluator change, or a clean route adds row reads
outside `scopeFilter` + shared admission.

## Coverage gaps

Read-only source audit; tests inspected, not executed; membership-#248 behavior not re-audited
(declared).
