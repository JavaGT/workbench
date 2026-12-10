# Tear trial: what we tried, what it found, what stays

[Tear](https://github.com/anomalyco/tear) (`@anomaly/tear`, devDependency only) finds
state, concurrency, and protocol bugs by driving real code through generated
action sequences and generated inputs, shrinking any failure to a minimal
case with an exact replay token (`tpbt1_…`). This lane tried it big against
Workbench's highest-risk seams, following Tear's own agent skill in passes:
small first, prove it can fail, then deepen.

## What was run

| Test | Layer | Covers |
| --- | --- | --- |
| `test/tear/replay-decision-pbt.test.mjs` | Property (`node:test`) | Replay decision dup/next/gap contract, bare-seq spans, complete-stream fold with duplicates, overlapping spans, non-finite rejection |
| `test/tear/handle-grammar-pbt.test.mjs` | Property (`node:test`) | Scope + Event handle build/parse round-trips and fail-closed rejection over generated segments; `lifecycleVerb` kind table |
| `test/tear/note-commit.tear.ts` | Model (`tear test`, needs Bun on PATH) | Real app over `app.dispatch`: two principals, same-tick rounds, owner spoofs, missing rows, resent actionIds. Invariants: `no-internal-failure`, `dedup-replays-original`, `action-applied-once`, `no-cross-tenant-rows-*`, `outsider-sees-nothing` |
| `test/tear/concurrent-create-conflict.test.mjs` | Regression (`node:test`) | The bug below, end to end through dispatch |
| `test/tear/outcome-dialect-pbt.test.mjs` | Property (`node:test`) | One logical SQLite failure in every driver dialect maps to one outcome category |
| `test/tear/coords-pbt.test.mjs` | Property (`node:test`) | Wire/display round-trips, scalar alignment, `changedRange` reconstruction, marker projection order (found bug #2 below) |
| `test/tear/client-parity-pbt.test.mjs` | Property (`node:test`) | Embedded client replay decision agrees with the server copy on generated exotic inputs |
| `test/tear/job-queue.tear.ts` | Model (`tear test`) | Two workers claim/heartbeat/complete/fail/reap/cancel durable jobs under a `maxActiveByKind` cap of 1, fake clock |
| `test/tear/note-host-process.mjs` + `note-app.mjs` | Model on a plain Node host process (`pnpm test:tear:node`) | The note-commit model served over Tear's host protocol from real Node — no DST hooks, production dispatch interleaving |

Runs: model 1,000/1,000 at 14 steps plus 400/400 at 30 steps (seed 424242);
property suite green at `PBT_PROFILE=nightly`. Planted-bug proofs, each
reverted: replay-decision boundary flip caught shrunk to `[0, 0, 1]`; model
open-grant variant caught shrunk to 1 step, replayed twice with no divergence.

Thorough follow-up pass (same lane, before merge): local model 5,000/5,000
plus seed/step/schedule variants; Node-protocol-host model 1,000/1,000 plus
variants, with the outcome fix temporarily un-planted in `build/` — caught
shrunk to 1 step (`create alice n1 | create bob n1` → `internal`), replay
token printed, plant reverted; job model 3,000/3,000 plus a planted no-cap
variant caught shrunk to 3 steps (one failure along the way was a model
tracking bug — heartbeat lease extension — not an app bug; fixed in the
model, old token then passes); property suite (20 properties) green at
nightly size under three seeds.

## Bug found and fixed

A concurrent duplicate-id create answered `{ category: 'internal',
message: 'Internal error.' }` on Node and `conflict` on Bun for the identical
race (probe 25/25 each way). Root cause: `failureFromError` in
`src/outcome.ts` recognised only the Bun/better-sqlite3 error dialect
(`SQLITE_CONSTRAINT_*`); node:sqlite throws `ERR_SQLITE_ERROR` with the
numeric code in `errcode`, so the raw UNIQUE failure fell through to
`internal` — with an error log and stack for an expected user error.

Fix: one dialect recognise in `isSqliteConstraintFailure` (code prefix,
`errcode & 0xff === 19`, or the shared sqlite message beside the sqlite
code). Unit pins in `test/outcome.test.mjs`, equivalence property in
`outcome-dialect-pbt`, dispatch regression in
`concurrent-create-conflict.test.mjs`. After the fix both runtimes answer
`ok/conflict` 25/25. Note the sequential path was never clean on Node
either — it only looked clean under Bun.

## Bug #2: marker projection could return an unsorted marker list

`projectRedactionsOverEdit` (public annotated-text coords) left a marker
covered by a deleting edit in place while later markers shifted left past
it — e.g. markers at 1 and 4 through delete `[0, 4)` came back `[1, 0]`.
Every display mapping assumes markers sorted by start, so the projected
list silently misplaced placeholders until resync. Fix: sort the projected
list by start inside the one function that owns projection (positions and
the documented covered-marker rule unchanged; malformed entries still pass
through untouched). Regression: the shrunk minimal case plus the ordering
property in `coords-pbt.test.mjs`.

## The honest limits (read before adopting wider)

1. **Tear model tests run under Bun here, and Bun hid bug #1.** The local
   host boots the app in Tear's Bun process, whose driver path answers the
   race before the check-then-act window opens. Tear found the shape; a
   plain Node probe proved it; a Node regression test guards it in the
   default suite. The thorough pass closed most of this gap: the same
   model now also runs on a plain Node host process over Tear's host
   protocol (`pnpm test:tear:node`), which caught the un-fixed mapper
   shrunk to 1 step. Two Node paths remain closed, on evidence: Tear's
   `js()` Node-engine DST host rejects `node:sqlite`'s native load as
   unhooked traffic (`process.dlopen`) even with a preload, so DST
   scheduling over a real Workbench app is unavailable; the protocol host
   has no task scheduler, so its interleavings are Node's own, not
   explored orderings. A green Bun run alone is still not evidence about
   Node timing.
2. **Property tests earn their keep on grammar modules.** Replay decision
   and handles are pure, load-bearing, and already had example tests; the
   properties add fold/sequence and generated-malformed coverage the
   examples cannot. They run in the default `node --test` suite (glob
   `test/**/*.test.mjs`) with no Bun needed.
3. **Model tests stay opt-in.** `pnpm test:tear` runs the model suite;
   `pnpm test` does not pick up `*.tear.ts`. Bun on PATH is a host
   prerequisite Tear imposes even for Node projects — keep it that way
   until/unless the default gate can carry it.

## Resend rule learned (pinned by the model)

Only a committed action leaves a durable receipt. A denied/conflicted
attempt is not recorded: the same `actionId` may commit later after state
changes, and resends after that replay the committed receipt
(`dedup-replays-original` compares against the committed reply, not the
first attempt).
