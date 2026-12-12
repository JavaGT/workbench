# Testing evaluation and reset plan

Date: 2026-12-13. Base: origin/main `5bf96408`.
Owner decision: the testing situation needs a full reset. Size is not the
goal. Avoid large. Focus on performance and DX/AgentX (ease for developers
and for agents). This file is the evaluation. The reset tiers below are the
plan. No test behaviour changes in this slice.

Later owner decision (same day): Bun only. Scope, the realistic
consumer, already runs Bun only — proven from its `package.json`:
`engines: { bun: >=1.4.5 }` and dev/build/preview scripts all via
`bun`/`bunx --bun`. So Bun-only does not break the real consumer.
Consequence for testing: the Node rows in the table below are legacy
transition state, not a promise. Follow-up landed 2026-12-13 in the
bun-only lane: Node SQLite driver branch and dialect wrapper, Node CI
matrix and setup-node steps, `engines.node`, and the node:test runner
script are removed. The `ws` package stays as a library running on Bun
inside `listen()`'s HTTP-server skin (Bun.serve hosts use the Bun.serve
skin); it is not a second runtime.

## What runs today

| Gate | Runs | Misses |
| --- | --- | --- |
| `pnpm verify:concise` (local) | lint, typecheck, browser typecheck, 5 `check:*` scripts, full `pnpm test` | coverage gate (separate script), Tear model, Playwright, bench |
| CI `test` job | `pnpm install`, then `bun scripts/check-coverage.mjs` (full Bun suite + 85% coverage gate, one run) | — |
| CI `lint` job | `bunx --bun eslint` full repo | — |
| CI `typecheck` job | `bunx --bun tsrs` + browser tsrs | — |
| Opt-in only | `test:tear*` (model `.tear.ts` only; property `*-pbt.test.mjs` files run in the default suite), `test:playwright` (1 spec, serial), all `bench:*` | none of these gate a merge, locally or in CI |

Proven numbers on this base. Universe: the `scripts/run-tests.mjs` glob
— 457 `test/**/*.test.mjs` + 1 `scripts/**/*.test.mjs`, browser spec
excluded; lines counted with `wc -l`. 458 files, 151,788 lines.
83 filenames contain `annotated`. 87 files use `setTimeout`. 17 use
the word sleep (word-boundary match). 66 create their own temp
directory with `mkdtemp`. There is one helper file in `test/helpers/`.

## What is bad, with proof

1. **Two coverage truths.** Local `test:coverage` runs
   `check-coverage.mjs 0` — a 0% threshold cannot fail. CI enforces 85%
   through a node flag on a different script. Same project, two answers.
   (Fixed in the bun-only lane: one threshold in `check-coverage.mjs`,
   local and CI identical.)
2. **Timing is guessed in tests.** 87 files reach for `setTimeout`.
   Recent merges replaced fixed sleeps with polling deadlines
   (for example #68 and #427). Each such fix proves the pattern recurs.
   A sleep-based test passes when the machine is fast and flakes when
   it is busy. It teaches nothing about the behaviour.
3. **Setup is copy-pasted.** 66 files build their own temp database.
   A new agent must read several files to learn the one true setup.
   That is an AgentX cost paid on every task.
4. **The default runner hides cost.** `scripts/run-tests.mjs` globs every
   test file into one run with a 20-minute deadline and reports only a
   total time. No per-file timing, no split by loop (compile/commit/
   deliver). A slow file can hide behind the total until CI times out.
5. **Green has misled before.** `docs/tear-trial.md` records a bug that
   Bun runs hid and only a plain Node probe caught. A green run under
   one runtime is not proof about the other.
6. **Numbers go stale silently.** The headline benchmark in
   `docs/performance-results.md` is from 2026-08-11 and says so itself.
   Nothing fails when it ages. Performance is an owner goal; stale
   numbers quoted as current break that goal.
7. **Packing can break silently.** Proven 2026-12-13 in a throwaway
   copy: pack with `build/` missing by design and npm exits 0 while
   the main entry file is absent from the tarball. No test packs.

## Reset: four tiers

Every test file gets one tier, named in a header comment. A tier says
what proof the file is, and how fast it must be.

### Tier 0 — lie detectors. Every change. About a minute.

Cheap checks that fail loud when a basic claim stops being true:

- Pack check: pack the tarball, list it, import each package entrypoint.
  Missing entry file must fail, not pack quietly.
- Fresh-clone smoke: the minimal note example answers POST then GET.
- Surface truth: `check:dts-parity` (exists), plus SPEC dependency claims
  match `package.json`.
- Grammar contracts: replay decision, scope handle, event handle
  (the tear property files already run in the default suite — keep).

### Tier 1 — behaviour users feel. Default suite.

Tests through the public API, the way an app uses it:

- Entity + grant: allowed write commits, denied write leaves no trace.
- Commit contract: dedup replays the committed receipt only.
- Live: own echo and foreign events take the same fold path.
- Client parity: embedded browser grammar matches the server copy.
- Plugin data kinds (annotated text first): operations, undo, redaction
  for a recipient who may not see a span. Search/vector/full-text
  behaviour stays — they are needed features, tested here as plugins.
- Auth product behaviour an app actually turns on.

### Tier 2 — seam pins. Keep only with a recurring bug.

Internal pins earn their place by naming the bug that recurred and the
issue or commit that proves it. File header: tier, seam, bug link.
When a Tier 2 file is touched, fold it into one suite per loop
(compile, commit, deliver, plugin) and use the shared fixture helper
(step 4 below). New wave-named or lane-named test files stop here:
the behaviour goes to Tier 1, the pin goes to the loop suite.

### Tier 3 — expensive proof. Scheduled, labelled. Never quoted stale.

Tear model runs,
Playwright, full benchmarks.
Each run records commit SHA, machine, and seed where relevant.
A result with no commit is labelled directional, in the file that
quotes it. A benchmark headline older than the code it describes
gets replaced or struck through — the check is Tier 0.

## Rules for new and touched tests

1. Name the tier and the user-visible behaviour, in the header.
2. No fixed sleeps. Poll on a deadline with a stated bound, or drive a
   fake clock. `setTimeout` for sequencing is a review block.
3. Temp databases come from the shared helper, not per-file `mkdtemp`.
4. One coverage threshold, in one place, local and CI identical.
   Coverage is a map for finding untested seams, reported per loop —
   not one percentage raced to a number.
5. A new test that only pins a private function needs a recurring-bug
   link (Tier 2 rule), or it belongs in Tier 1 through the public API.
6. Fresh-clone rule: one documented command runs one file. If the
   build output stops being committed, that command includes the
   emit step, in the quickstart, not in tribal knowledge.

## Migration order

1. **One coverage truth.** Set the local threshold to the CI value in a
   single source both scripts read. (Small, no behaviour change.)
2. **Tier 0 pack + smoke check.** Proven missing above.
3. **Timing visibility.** `run-tests.mjs` prints the slowest files.
   Split reporting by loop; keep one run.
4. **Shared fixture helper.** One app/temp-db/client setup helper.
   Migrate the 66 `mkdtemp` files as they are touched. No big-bang move.
5. **Tier labelling as touched.** Headers land when a file is edited.
   Freeze new unlabelled files from the next change onward.

## Proven vs guessed

Proven (this base, counted or read): gate table, coverage 0 vs 85,
counts in the run-tests glob stated above (458 files / 151,788 lines
by `wc -l`; 83 annotated filenames; 87 `setTimeout`, 17 sleep,
66 `mkdtemp`, 1 helper file), stale benchmark headline,
silent-broken pack.
Guessed: per-file runtimes (not measured here), which Tier 2 files
pin recurring bugs (needs a git-history pass per file), Scope's own
test use (no Scope checkout on this machine). Proven separately:
Scope runtime is Bun-only (`engines.bun >=1.4.5`, all scripts
`bun`/`bunx --bun`, read via `gh api` from scope2-ia-prototype).
Not checked: full suite runtime on this machine, Playwright and Tear
model runs, coverage percentage by loop.
