# W13-A receipt — surface-craft · text-edit surface (zero-finding wave, checker-verified)

- Date: 2026-10-05 00:19–01:0x local (cycle W13-A)
- Coordinator: recurring-audit-loop (this session), workbench rotation, marked numbering W13-A
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target (recorded honestly by the worker): `public/workbench-text-edit.mjs`
  + consumers (`workbench-annotated-text-editor.mjs`, `workbench-client.mjs`, annotated-doc demo).

## Auditor outcome

Zero findings; three refuted non-findings (caret preservation, busy/error feedback, narrow layout).

## Checker gate — operational incident + split strategy

- **Attempt 1** (`ses_ef958f77affe6vNQTjJkPnRY3E`) died mid-turn after ~21 min constructing a
  two-tab browser probe; no verdicts; outcome None, cost 0. Classified: opencode CLI process death.
- **Attempt 2** (`ses_ef9445c6cffeqfBdGrYUTITKie`) died silently ~4 min in, mid-reads.
- CLI health probe returned OK instantly (`ses_ef94286e0ffe0BnN0RT6KxqI61`) → deaths correlate with
  session length/complexity, not an outage.
- **Attempt 3 (final)**: split into three parallel per-finding checks (source + existing tests
  only, ~10 tool-call budget each). All three succeeded:
  - N1 `ses_ef941fa27ffeHAPYz42eBHmZL4` — NONFINDING-SUPPORTED (capture precedes all paint writes;
    restore synchronous; IME/ordering/fold angles refuted)
  - N2 `ses_ef941f0daffed6Ffkspc0nCc3Z` — NONFINDING-SUPPORTED (report() routes both failure
    classes; busy cleared on both paths)
  - N3 `ses_ef941f03bffe09FMymM3drUfxf` — NONFINDING-SUPPORTED (pure integer offset math; fluid
    width; no fixed metrics)
  - Identity verified for all three (opencode-go / space-bunny-free, succeeded, cost 0).

## Wave filings (from checker caveats/residuals)

1. **#250 (minor, bug)** — caret restored short by the local draft's length after a remote rebase
   repaint: restore maps via redactions only (`editor.mjs:1044` → `:311-319`) while the DOM paints
   draft text (`:1020-1023`, `:1039`); drafts rebase on remote change (`:986`, `:997`). Mechanism
   coordinator-confirmed from source; no executed repro (test-first validation list in ticket).
2. **#251 (speculative)** — `'[object Object]'` error rendering if a non-envelope HTTP failure
   (`decodeResult` `:1654`) reaches the editor's extractor (`:1060-1066`); reachability through
   `session.dispatch` untraced. Filed per two-tier.

Also recorded (not filed): N1 noted the auditor's cited test evidence was misattributed
(spec.mjs:1240-1285 tests peer carets, not repaint survival — coverage gap); N2 noted the
`replace()`-awaits-`report()`-without-catch hole (unproven); N3 noted zero viewport-narrowing
coverage (`playwright.config.mjs` headless 1280×720).

## Tickets

- **#250** — caret-draft precision defect. Dedup clean.
- **#251** — speculative envelope rendering. Dedup clean.

## Protocol lesson (logged in CAMPAIGN.md)

On this CLI, prefer **per-finding check dispatches** over monolithic packets: two consecutive
monolithic deaths, then 3/3 clean splits. Bound tool-call budgets in the packet.

## Re-audit trigger

After #250's fix: re-verify caret-in-draft repaint behavior; if `session.dispatch` mapping changes,
re-resolve #251's reachability.

## Coverage gaps

No live browser session (source + existing tests only); readonly mode unexercised (doesn't exist);
rendered geometry unverified (declared).
