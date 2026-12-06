# W25-A receipt — surface-craft · chat message-thread states (1 clustered filing)

- Date: 2026-10-05 10:4x–11:0x local (cycle W25-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `projects/chat/public/index.html` remaining craft dimensions
  (#244's a11y/indicator/contrast cluster excluded; alternative demo shell dirty/excluded).

## Claims → verdicts → dispositions

- **C1 silent send failures + draft loss → CONFIRMED → FILED (#258 item 1).** Input cleared
  pre-flight (`:193`), Response discarded (`:196-201`), no send-status DOM; reachable failures:
  401/403 (grant inheritance, `server.mjs:54`), 404, 5xx, network — all silent, draft lost. Checker
  widened the reachability census.
- **C2 polling yank → CONFIRMED and UPGRADED → FILED (#258 item 2).** Unconditional 1.5s poll
  (`:184-187`), any-author appended set (`:174`), **`openChat` resets `seenMessageIds` (`:155`) so
  history re-counts as appended**, no proximity guard (`:181`). Checker found the history-reset.
- Both folded into **#258** (clustered; #244 is the a11y cluster — different dimension; dedup clean).

## Non-findings held

Timestamp ordering/coherence not established (locale/mixed-date rendering unexercised); no separate
retry affordance beyond C1.

## Tickets

- **#258** — chat send/scroll feedback cluster. Draft-restore + proximity-guard validation list.

## Re-audit trigger

After #258's fixes: exercise successful send, 403, network failure, and poll-while-scrolled-up.

## Coverage gaps

No live browser or network-failure simulation (declared).
