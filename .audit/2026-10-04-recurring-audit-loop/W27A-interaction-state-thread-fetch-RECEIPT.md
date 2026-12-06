# W27-A receipt — interaction-state · comment-thread fetch flow (confirmed-below-threshold wave)

- Date: 2026-10-05 11:5x–12:1x local (cycle W27-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb` (auditor's report typo'd one hex char;
  treated as this baseline)
- Selection: brief-priority target: comment-thread fetch flow in
  `projects/annotated-doc/public/index.html` (consumer side of the gap W26-B's checker fingered).

## Claims → verdicts → dispositions

- **C1 no distinct thread pending/error/retry state → CONFIRMED, below filing threshold.** One
  "opening…" status covers session-ready + thread fetch; only "sync delayed - still retrying"
  exists (live-stream hook); a failed thread fetch reports a general error AND tears down a healthy
  live session.
- **C2 failed refresh leaves stale threads silently → CONFIRMED, below filing threshold.**
  `refreshCommentThreads` has no catch, no stale marker, no retry; re-renders only on success —
  after a local add + failed refresh, the settled comment renders quote-only with no body while the
  user sees an error instead of success.
- Gate's worthiness call adopted per W23-A precedent: **record only; fold into one low-priority
  ticket if thread fetching is opened anyway.** Fix shape: thread-specific pending text, keep the
  live session on thread-fetch failure, catch + stale marker on refresh.

## Non-findings held (checker did not contest)

Local-add is the only refresh call site but not the only path (open fetches directly; view-as
reload); failed initial fetch can't leave stale threads (`closeSession` clears before fetch).

## Tickets

None.

## Re-audit trigger

When thread fetching gains a pending/error/retry state or a remote-update path; then exercise
delayed response, failed refresh after threads load, and retry recovery.

## Coverage gaps

No browser interaction or controlled failed-fetch fixture (declared).
