# Plan — keep the server responsive during a long diarized transcript import

Status: DRAFT plan (investigation for a live production incident, 2026-08-20)
Owner: workbench (with complementary Scope/deploy changes)
Relates to: Scope production import hang after the worker finished diarizing

## 1. Problem

On production, when the transcription worker finishes a long meeting and POSTs its
diarized result to `/api/worker/transcripts`, the server's Node event loop blocks
for **24–78 seconds** per import (observed in `requests.log`):
`POST /api/worker/transcripts 201 77832ms` and `201 23636ms`.

During that wall-clock window the server cannot answer `/api/health`, worker
heartbeats, or authoring-lease checks. The Scope watchdog (a cron restarting an
"unhealthy" server) cannot tell "busy importing" from "hung", so it restarts the
server mid-import; `/api/jobs/reset-running` re-queues the in-flight job, the
worker re-imports, and it blocks again → repeated "crash" restarts (production
restarted at 13:07→14:38→14:46→14:57 and 15:54→16:06 on 2026-08-20). No exception
is logged — it is an event-loop block, not a thrown error.

## 2. Root cause

The import commits the whole diarized transcript as **one** workbench
annotated-text **create** action (`annotatedTextCreateAction`), whose projection
is a single synchronous, non-yielding, non-transactional loop over every imported
range.

- Scope builds and dispatches the create: `createTranscriptDocument`
  (`src/lib/wb-scope/transcript-document-lifecycle.ts:25`) →
  `annotatedTextCreateAction(...)` with the full `source`.
- Workbench materializes it synchronously in the entity projection:
  `src/entity/projection.ts`
  - `initializeAnnotatedText` (line ~120)
  - `seedImportedAnnotationRanges` (line ~193) — **the dominant cost**: for each
    range it runs `resolveOffsetToEndpoint(...)` and 2–3 auto-committed
    `db.prepare(...).run()` INSERTs (annotation row + family side-table row +
    `attachAnnotationRange`).
- The production transcript in question has **~8,124 timing ranges + 539 speaker
  ranges** (~8,600 ranges → ~20k+ autocommitted SQLite writes, each an fsync).
- `projection.apply(event, db)` (projection.ts:651) is fully synchronous; there is
  **no existing async seam** for it (`src/projected-async.ts` is only for
  `projected.async` computed fields, not the annotated-text row projection).
- Scope already yields between speaker-annotation applies
  (`applySpeakerAssignmentsCore`, `src/lib/wb-scope/transcript-speaker-profiles.ts:281`),
  so the 500-odd speaker applies are the lesser cost. The 78s block is almost
  entirely the single un-batched create.

## 3. Goals

1. A long import must not block the event loop long enough to trip health/heartbeat
   or lease checks (single-block target well under ~1s, ideally yielding).
2. Keep annotated-text create semantics, ordering, ids, and idempotent replay intact.
3. Keep the change minimal and localized to the bulk-import path (hot editing path
   must remain untouched).

## 4. Proposed design (two layers)

### 4a. Workbench — transaction-batch the create seeding (primary, low risk)

Wrap `initializeAnnotatedText` + `seedImportedAnnotationRanges` in **one** SQLite
transaction (`db.transaction(() => { ... })`, better-sqlite3 style already used
throughout the package). This turns ~20k+ autocommit fsyncs into a single commit.

- Expected effect: collapse the ~78s baseline to low single-digit seconds (the
  remaining cost is endpoint resolution + inserts, now batched).
- Semantics: endpoint resolution reads the text `family`/frontier state, not the
  annotation rows it inserts, so mid-loop reads are unaffected by the uncommitted
  inserts. Ordering and ids unchanged. (Checkpoint: confirm `attachAnnotationRange`
  and side-table inserts never rely on reading a sibling row inserted earlier in
  the same loop.)

### 4b. Workbench — yield during the bulk create (for very large imports)

Introduce an async-capable path so the create seeding yields to the event loop
every M ranges (e.g. every 250, `await` a `setImmediate`/timer pump):

- Add an async variant of the annotated-text apply for the create event only
  (e.g. `applyAsync(event, db, ctx)`), and `await` it from the dispatch renderer
  while keeping the sync `apply` for everything else (hot edits, private-fact
  replay in `src/post-commit-effects.ts:286` stay synchronous and unchanged).
- This directly fixes the "watchdog mistakes busy for hung" failure even if a
  future transcript dwarfs the current one.
- Risk: touching the hot dispatch path; mitigate by gating the async path on
  "annotated-text create with many ranges" and by keeping replay/idempotency
  deterministic.

> Recommendation: land 4a first and measure. Only add 4b if 4a + Scope's existing
> speaker-loop yields are insufficient (e.g. a transcript still blocks >~2s or the
> transcript corpus grows).

### 4c. Scope/deploy — don't kill a busy server (complementary, outside workbench)

Independent of 4a/4b, Scope's operations should not interrupt an in-progress
import:

- Give the watchdog a grace period for a server that has an active worker claim /
  a job `status = running` with a live lease, so a healthy-but-busy server is not
  restarted.
- Surface an explicit "importing / busy" health signal (event loop responsive but
  import in progress) rather than relying purely on the 200 reply.
- Consider not `reset-running`-ing a job whose lease is still valid at boot.

## 5. Validation

- Workbench: add a regression that synthesizes a transcript with ~10k ranges and
  asserts (a) the create commits all ranges + side-table rows transactionally, and
  (b) a pending `setImmediate`/timer fires during seeding (the event loop yields).
  Record before/after against `docs/performance-results.md`.
- Scope: end-to-end local import of a long diarized transcript; assert the server
  `/api/health` stays responsive and the worker heartbeat stays fresh throughout,
  and that the watchdog does not restart a healthy-but-busy server.
- Regression gate: run the existing annotated-text suite + Scope transcript-import
  tests; confirm the hot typing path is byte-for-byte unchanged (no yield added
  there).

## 6. Risks / open checkpoints

- Transaction around the seeding loop: confirm no sibling-row read-back (see 4a
  checkpoint). Keep the commit fast and deterministic on replay.
- Async/yield seam: must not change ordering, dedup, or the dense single-write
  contract; restrict to the create-bulk path.
- Do NOT weaken atomicity guarantees observed elsewhere (the import is already
  effectively non-atomic across the create→link→speaker stages; the plan keeps
  that as-is).
