# Flow gate: heavy queue, receipts, and main health

One system serializes heavy checks across agents, records what ran, and says
whether an exact commit has a proven full verification. It mirrors the Scope
flow gate in shape, adapted to Workbench's bun/node scripts.

## Commands

- `pnpm verify:concise` — the full gate: lint, typechecks, every `check:*`,
  and the test suite, run through the gate. Every lane runs even when an
  earlier lane fails; the summary lists failed and skipped checks separately.
  `--stop-at-first-failure` restores halt-on-first-failure for interactive
  runs (`bun scripts/verify.mjs --stop-at-first-failure`).
- `pnpm flow gate status` — latest recorded run per mode (queue wait,
  execution time, head), plus the live heavy holder and FIFO queue with
  rough ETAs.
- `pnpm flow main-health <sha>` — exit 0 when the latest qualifying full
  verification for that exact commit is GREEN/AMBER, 1 on qualifying RED,
  2 when unknown, ambiguous, or diagnostic-only. `--list` shows recent heads.
- `pnpm check:heavy -- status` — holder and queue only.

## How it fits together

- `scripts/heavy-command.mjs` owns the single shared heavy slot (same lock
  artifact Scope uses). Callers take a FIFO ticket first; only the oldest
  live ticket may claim the slot. Queue timeouts exit 75.
- `scripts/flow/gate.mjs` runs one command under that slot. Cheap preflight
  (config parse + `git show --check HEAD`) runs before the slot is taken;
  `WORKBENCH_FLOW_PREFLIGHT=0` skips it.
- Receipts and timings land in `$WORKBENCH_FLOW_REPORT_DIR` (default
  `~/.local/state/workbench/flow`): `gate-receipts/` for verdicts,
  `gate-timings/` for queue/execution measurements.
- Verify stops launching new lanes on interrupt or unconfirmed process-tree
  cleanup. Ordinary lane failures do not stop it.

## What counts as health

Only a full `verify` run with complete evidence that ran to completion
qualifies. Focused runs, preflight failures, evidence-incomplete runs, and
timed-out/interrupted/cleanup-failed runs are diagnostics: visible in
`--list`, never proof for or against a commit.

## When the queue is busy

End your turn and retry when the queue drains. Do not poll in a loop:
`gate status` shows position and rough ETA, and lock messages say the same.
Timeout and cleanup limits are separate: queue wait never consumes the
command's execution timeout.

## Not built

Lane-result reuse beyond content-fingerprint caches, and a wake-on-free
scheduler that survives the submitting turn. Both need proof machinery this
repo does not have yet; revisit only with that proof in hand.
