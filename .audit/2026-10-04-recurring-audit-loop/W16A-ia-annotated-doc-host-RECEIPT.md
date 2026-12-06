# W16-A receipt — information-architecture · annotated-doc demo host (zero-finding wave)

- Date: 2026-10-05 01:5x–02:1x local (cycle W16-A)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: brief-priority target: `projects/annotated-doc/public/index.html` + README host
  structure (editor internals excluded — W13-A's).

## Auditor outcome

Zero findings; three refuted non-findings:
- "View as Owner (demo)/Reader" is demo-context-labeled (`index.html:122-127`; README fixed
  principals, no login).
- Codebook / applied codes / comments are distinct labeled regions (`:142-160`; README `:8-10, 53-62`).
- Auto-open guarded to exactly-one-document (`:819-823`); multi-doc selection at `:266-303`.

## Checker gate

- `ses_ef797f821ffep4EMjfkp4nJZ5D`; identity verified (opencode-go / space-bunny-free, succeeded, cost 0).
- Verdicts: **N1/N2/N3 all NONFINDING-SUPPORTED**.

## Tickets

None.

## Re-audit trigger

If the host adds document deep links, changes the owner/reader model, or reorders workspace regions.

## Coverage gaps

No browser/user study (first-use comprehension, deep links, list behavior at scale unverified).
