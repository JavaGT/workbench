# W25-B receipt — contract-reality · durable-effects post-commit recovery (zero-finding wave)

- Date: 2026-10-05 04:3x–05:0x local (cycle W25-B)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w25B` → contract-reality. Target: `src/durable-effects.ts` +
  kernel/startup consumers + clean root type context (root failure vocabulary TAKEN by #256; dirty
  server.d.ts excluded).

## Auditor outcome

Zero claims; three held non-findings:
- Recovery exists and is idempotent (atomic enqueue + cursor advance; failed scopes block; reconcile
  retries) — tests disprove the stale ideation note's missing-recovery concern.
- No public root type/runtime contradiction in the durable-effects surface (internals via
  `src/internal.ts`, not the root barrel).
- `docs/functionality.md:362-366` post-commit description overpromises nothing vs implementation;
  the ideation note is dated and superseded.

## Checker gate

- `ses_ef776babdffeGJVBN5SZJX5g5x`; identity verified (opencode-go / space-bunny-free, succeeded, cost 0).
- Verdicts: **N1/N2/N3 all NONFINDING-SUPPORTED**.

## Tickets

None.

## Re-audit trigger

Provide a clean `src/server.d.ts` baseline and re-compare that subpath's declarations against
`src/server.ts` exports (the one surface this wave could not audit).

## Coverage gaps

Runtime execution, dirty server.d.ts surface, current open-ticket list (declared).
