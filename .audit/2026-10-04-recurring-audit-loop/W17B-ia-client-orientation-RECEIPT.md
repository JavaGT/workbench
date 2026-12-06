# W17-B receipt — information-architecture · browser/local client orientation (zero-finding wave)

- Date: 2026-10-05 00:43–01:0x local (cycle W17-B)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w17B` → information-architecture, source-led `public/` variant.

## Target

Developer-facing orientation: package entry points (`package.json:13-16` declares `workbench/client`
only), `docs/functionality.md`, README/quickstart tables, and the corresponding `public/` modules
(`workbench-client.mjs` browser SDK; `workbench-local-store.mjs` local helpers).

## Auditor outcome

Zero findings; two non-findings: (N1) local-store helpers reachable only via direct module import —
no `workbench/local` subpath — held as an unproven expectation (no in-repo consumer imports through
a package entry); (N2) primary client orientation coherent across functionality.md:390-411,
README.md:67-73, quickstart.md:100-106.

## Checker gate

- Attempt 1 died ~4 min in: its unbounded `grep -rn … -l .` wandered into the stray `scope-8057/`
  copy inside the workbench tree and the output flood killed the session
  (`ses_ef9445d13ffeUElKXU7iFfHDcX`).
- Re-dispatch with bounded roots (scope-8057/, node_modules, build/ excluded; rg scoped to
  docs/examples/projects/test) succeeded: `ses_ef9425f26ffecwg6KxcCQPbEhp`
  ("Verify W17-B client orientation findings"); identity verified (opencode-go / space-bunny-free,
  succeeded, cost 0).
- Verdicts: **N1 NONFINDING-SUPPORTED · N2 NONFINDING-SUPPORTED** (real browser consumers
  `projects/chat/public/index.html:73` and `projects/annotated-doc/public/index.html:168` import
  `/workbench.mjs`; the only stale subpath references are in dated historical records).

## Recorded observations (not filed)

- Docs census line-cites for `workbench-local-store.mjs` are stale (`:256-273`, `:65-187` now hold
  different code; store at `:942+`, relay at `:693+`) — docs hygiene, no defect claimed.
- Historical doc claims superseded by shipped fixes (W4-owner-checkpoint `workbench/public`;
  ideation note on browser imports) — not live orientation.

## Tickets

None.

## Protocol lesson (second instance)

Unbounded recursive grep from repo root is a checker-killer here — the stray `scope-8057/` tree
must be excluded in every packet (now standard wording).

## Re-audit trigger

If a `workbench/local` subpath is added or a consumer reports being unable to discover/import local
persistence helpers.
