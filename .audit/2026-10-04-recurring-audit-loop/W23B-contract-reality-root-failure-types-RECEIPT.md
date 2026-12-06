# W23-B receipt — contract-reality · package-root failure contract (1 filing)

- Date: 2026-10-05 03:5x–04:1x local (cycle W23-B)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w23B` → contract-reality. Target: `index.d.ts` root failure
  contract vs `src/outcome.ts`/`src/http-failure.ts` (+ `src/views.ts` consumer; dirty
  `server.d.ts` excluded).

## Claims → verdicts → dispositions

- **F1 root types omit not-acceptable/406 → CONFIRMED → FILED as #256.** `index.d.ts` is the sole
  hand-maintained root types entry (package.json:7,10; `emit-ts.mjs` skips `.d.ts`); it omits the
  category from `FailureCategory`/`FAILURE_CATEGORIES` and 406 from `statusForFailure`'s union while
  the reachable consumer `src/views.ts:250` emits it and `src/http-failure.ts:16` maps it. Checker
  `ses_ef77c5a73ffeDvYgPf3omX3X4D` (identity-verified).

## Non-findings held (checker did not contest)

`OwnedResources.purgeProject` handler-type omission of runtime `close()` is consistent with the
framework closing in `finally` (`pipeline.ts:1036-1063`); machine-principal operation strings are
construction-validated against the closed vocabulary (`machine-principal.ts:16-18,49-55,62-81`).

## Tickets

- **#256** — root types drift. Validation includes a failure-vocabulary parity check (runtime vs
  declaration, or generating the failure types).

## Re-audit trigger

When the root failure declarations are next updated: `FailureCategory`, `FAILURE_CATEGORIES`, and
`statusForFailure`'s union must match the runtime list and mapping.

## Coverage gaps

No TS consumer fixture or runtime execution (declared); refutation surface analysis only.
