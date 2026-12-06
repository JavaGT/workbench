# W24-B receipt — contract-reality · package-root failure contract (duplicate wave; folded into #256)

- Date: 2026-10-05 04:1x–04:2x local (cycle W24-B)
- Worker: GPT 6 Luna via `codex exec -m gpt-6-luna -s read-only -C /Users/server/Development/workbench`
- Baseline: `a777b9529856118a2da424a6b0606b83d05208cb`
- Selection: seed `wb-2026-10-04-w24B` → contract-reality. Target: `index.d.ts` root failure
  contract (adjacent to W23-B's #256 by chance, not coordination).

## Outcome

The auditor independently rediscovered the **same defect already filed as #256** (root declaration
omits `not-acceptable`/406; `index.d.ts:53-59`, `:96` vs `src/http-failure.ts:9-18`, `:16`;
`src/index.ts:36` exports it). Root cause of the duplicate: #256 was filed while this wave was in
flight, after this wave's exclusion list was frozen.

Per the dedup rule, **no new filing** — a dedup comment was added to #256 noting the independent
rediscovery and the impact-rating difference (that wave rated it **major** vs #256's minor; both
ratings recorded for triage). No separate checker dispatch: the claim is already
checker-confirmed under #256's gate (`ses_ef77c5a73ffeDvYgPf3omX3X4D`), and a duplicate check would
spend quota to re-derive the same verdict.

## Tickets

None new; **#256** carries both waves' provenance.

## Protocol note

Exclusion lists freeze at dispatch time; filings land mid-flight. Cross-wave dedup sweeps already
run before every filing — this fold is that rule working as designed. For contract-reality waves
touching the root types, check open tickets for `index.d.ts`-surface claims at BRIEF time too (now
added to W23-B-style briefs).

## Re-audit trigger

Same as #256's: when the root failure declarations are next updated.

## Coverage gaps

Source comparison only; no TS consumer compilation (declared). `server.d.ts` dirty/excluded.
