# W26-B receipt — contract-reality · root public boundary / schema-report API (1 filing)

- Date: 2026-10-05 05:1x dispatch → 09:15 return (host suspended mid-flight); check 09:2x–09:3x
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w26B` → contract-reality (third consecutive draw). Target: root
  public boundary — `src/index.ts` runtime exports + app schema-report consumer vs `index.d.ts`
  (dirty server.d.ts excluded).

## Claims → verdicts → dispositions

- **F1 schema-report API absent from root declaration → CONFIRMED → FILED as #257.** Zero
  occurrences in `index.d.ts`; no wildcard re-export; `WorkbenchApp` (`:2248`) omits
  `app.schemaReport()`; runtime export verified live (`build/index.mjs:27`, typeof function) via
  `src/index.ts:27`. Same drift class as #256 (hand-maintained declaration), different API family —
  filed separately; checker `ses_ef7711202ffeWE0EUKa7CIdx5Q` (identity-verified).

## Non-findings held (proper exclusions)

Root failure vocabulary (#256) and snapshot builders (W21-B) explicitly not re-audited; session-helper
re-exports not claimed (their declaration path runs through dirty `server.d.ts`). Campaign-log dedup
sweep performed by the auditor; coordinator's gh sweep clean.

## Tickets

- **#257** — schema-report root types. Validation includes extending the root-export parity check
  proposed in #256 (runtime `src/index.ts` exports vs `index.d.ts`).

## Re-audit trigger

Once `src/server.d.ts` is clean: check whether both entry points expose the schema-report APIs and
confirm root consumers can type-check `app.schemaReport()`.

## Coverage gaps

No compile-time consumer fixture (declared). Host suspension mid-audit noted; no evidence loss.
