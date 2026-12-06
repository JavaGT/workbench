# W20-B receipt — interaction-state · search cancellation/deadline lifecycle (zero-finding wave)

- Date: 2026-10-05 01:5x–02:4x local (cycle W20-B)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w20B` → interaction-state. Target: search
  cancellation/deadline response lifecycle — `src/search-response.ts` + registry consumer
  `src/search-plugin.ts:886-905` (materialization lifecycle excluded — prior wave's).

## Auditor outcome

Zero findings; three held non-findings (precheck→listener registration shares one synchronous JS
turn; post-timeout stoppage is a cooperation contract with bounded caller completion; interrupted
searches return closed outcomes and preserve index health).

## Checker gate — one transport death + clean retry

- Attempt 1 (`ses_ef7977456ffeFJ2u513eRAEQJi`) died on an explicit provider transport error
  ("socket connection was closed unexpectedly"); no verdicts.
- Re-dispatch (same packet, same model) succeeded: `ses_ef7930a90ffeYzNT0y4rx7hoGP`; identity
  verified (opencode-go / space-bunny-free, succeeded, cost 0).
- Verdicts: **N1/N2/N3 all NONFINDING-SUPPORTED**.

## Tickets

None.

## Re-audit trigger

If the registry's timeout/abort mapping changes, or a consumer reports a cancelled/timed-out search
hanging or exposing hits.

## Coverage gaps

No rendered UI or runtime integration; registry assertions inspected, not run.
