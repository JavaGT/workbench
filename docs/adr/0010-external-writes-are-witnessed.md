# External writes are witnessed and resynced, never synthesized

Status: accepted (with #—, see "Follow-ups")

## Context

Workbench has one durable write authority: every durable write enters the write
coordinator over the writer connection, appends `_Log`, advances `_Cursor` and
`_LiveRevision`, and feeds live delivery from that in-memory commit
(`src/pipeline-commit.ts`, `src/write-queue.ts`). Nothing in the framework can
represent a commit that did not come through it.

A consumer's database file is shared with processes Workbench does not run: a
maintenance script rebuilding derived rows, an import, a job holding its own
handle. Those commits are real and durable, but they append no event and advance
no revision, so catch-up compares an unchanged cursor against an unchanged
revision and sends nothing. Connected clients keep showing values the database no
longer holds, indefinitely, with no error anywhere.

## Decision

Observe the database, and translate what is observed into the delivery
vocabulary that already exists.

1. **The oracle is SQLite's own counter.** `PRAGMA data_version` changes when
   *another* connection commits and does not change for commits made on the
   connection that reads it (`src/external-write-witness.ts`). A moved generation
   is therefore proof of a write the framework did not perform, and a still
   generation is proof there was none. No trigger, no row-content polling, no
   second connection, no transaction of its own.

2. **The response is the existing resync envelope.** The delivery lane samples
   the witness on the shared clock and, when the generation moves, resyncs every
   subscribed entity (`src/application-live-delivery.ts`). Clients re-bootstrap
   through the one authorized snapshot route and re-authorize there, so the
   correction path is the ordinary one.

3. **Nothing is synthesized.** `data_version` is a whole-database counter: it
   cannot name a row, an entity or a scope. So the framework does not fabricate a
   change event, does not fold a row, and does not widen authorization. A
   row-level synthesis would need a trigger-maintained change table and its own
   fold — the second machine AGENTS.md rejects, and a second write authority over
   rows that by construction the grants never saw.

The cost is granularity: every subscribed entity resyncs, not just the entities
the external writer touched. At a two-second sample and a rare external writer
that is cheaper than maintaining attribution, and it is always *safe* — a
spurious resync re-reads authorized state.

## Consequences

- External writes stop being invisible: worst case a client shows a stale row for
  one sample interval.
- An external writer still is not *prevented*, and still holds the database's
  single writer lock against the app's `BEGIN IMMEDIATE`. This fixes staleness,
  not the write hazard; the schema/ownership story for out-of-band writers is
  unchanged and remains a consumer responsibility.
- Client-borne staleness detection (an old tab whose writes were overwritten)
  stays out of scope; the witness is about the server knowing.

## Follow-ups

- Failure mode that voids the witness: a driver that stops answering `PRAGMA
  data_version`. `createExternalWriteWitness` throws rather than reading `NaN`,
  and a silent `NaN` comparison would freeze detection forever — kept fail-loud
  deliberately.
- `consumer-cursor.ts` sweeps still reconcile *expected* state against `_Log`
  cursors; a projection that missed an external write is repaired only by the
  resync, not by a content comparison.
