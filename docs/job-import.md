# Job import and attempt history

This page covers two things: the attempt history the job queue keeps, and
`importJobs`, which writes job rows that already exist somewhere else.

Terms used below:

- **Job row**: one row in `_Job`. It is one unit of work.
- **Attempt**: one claim of a job. Each attempt is one row in `_JobAttempt`.
- **Import**: writing existing rows as they are. An import never runs a job.

## Attempt history

The queue writes attempt rows as part of each normal state change. Each write
happens in the same transaction as the job change it describes.

| What happens | Attempt row |
| --- | --- |
| `claim()` | A new row with status `started`. Its number is the job's `attempts` plus one. |
| `submitResult` completed | The open row becomes `completed`. |
| `submitResult` failed (retry or dead-letter) | The open row becomes `failed`, with the failure text. |
| `cancelJob()` | The open row becomes `cancelled`. |
| `requeue()` | The open row becomes `cancelled` with no error. `attempts` does not change, so the next claim reuses the number. |
| `reap()` finds an expired lease | The open row becomes `failed` with the error `lease expired`. |
| `claim()` finds a row still open on the job | That row becomes `failed` with a "reclaimed" error. A new row opens. |

Read the history with:

- `listAttempts(jobId)`: every attempt, ordered by attempt number, then start time.
- `latestAttempt(jobId)`: the last one, or `null`.

Jobs that existed before migration v13 have no attempt rows. The migration does
not rebuild them.

## Job fields

Each job row keeps its last failure in `error`. `maxAttempts` holds the row's own
attempt cap. When it is `null`, the queue's `maxAttempts` option applies.
`completedAt` is set when the job reaches a terminal state. `updatedAt` is set
on every change the queue makes to the row.

## Importing: `importJobs({ jobs, attempts })`

```js
const result = queue.importJobs({ jobs: [...], attempts: [...] });
// result: { added: { jobs: 6, attempts: 6 }, unchanged: 0 }
```

When the queue has a write queue, the call returns a Promise. Otherwise it returns
the result directly.

### Field names

Job records use the same names as `JobRow`. Some names differ from other systems:

| Import field | Stored as | Notes |
| --- | --- | --- |
| `output` | `_Job.output` | The stored result. |
| `workerId` | `_Job.workerId` | The lease owner while claimed or running. |
| `leaseUntil` | `_Job.leaseUntil` | Required when status is `claimed` or `running`. |
| `claimedAt` | `_Job.claimedAt` | When the current attempt started. There is no separate start time. |
| `availableAt` | `_Job.availableAt` | When a queued job may be claimed next. |

Other job fields: `id`, `kind`, `scope`, `status`, `payload`, `error`, `progress`
(0 to 100), `stage`, `attempts`, `maxAttempts`, `enqueuedAt`, `completedAt`,
`updatedAt`, `requeueReason`, `principalKey`, `operations`.

Attempt records take `id`, `jobId`, `attempt` (1 or more), `status`, `workerId`,
`error`, `startedAt`, and `finishedAt`.

Any other field is refused with status 400. The error names the right field when
it knows one, so a renamed field fails loudly and is not dropped.

### Checks

Every record is checked before anything is written. The import is refused with
status **400** if any record:

- has an unknown field, or an unknown import key;
- has an unknown status, or an empty `id` or `kind`;
- repeats an `id` within the same import;
- has a non-integer or out-of-range number (timestamps must be 0 or more, `progress`
  must be 0 to 100, `attempt` must be 1 or more, `maxAttempts` must be 1 or more);
- has a `payload` or `output` that cannot be stored as JSON;
- is `claimed` or `running` without `workerId` and `leaseUntil`. Without a lease,
  `reap()` could never recover the job;
- has `operations` without `principalKey`, or a `principalKey` without a non-empty `operations` list;
- refers to a `jobId` that is neither in this import nor already stored;
- has status `started` with a `finishedAt`, or any other status without one;
- finishes before it starts.

Then each record is compared with the stored row that has the same `id`:

- **Same data**: skipped and counted in `unchanged`. A rerun is safe. Key order in
  `payload`, `output` and `operations` does not count as a difference.
- **Different data**: the whole import is refused with status **409**. The error
  lists each conflict as `conflicts`.

Nothing is written when either check fails.

### What an import does not do

- It writes all rows in one exclusive transaction.
- It writes no `_Log` rows and sends no listener events.
- It never claims or runs a job.

After import, the normal rules apply:

- A `completed`, `failed` or `cancelled` job is never claimed again.
- A `queued` job can be claimed once `availableAt` has passed, or right away if it is `null`.
- A `claimed` or `running` job whose lease has expired is re-queued by `reap()`
  after the retry backoff. Then it can be claimed.

## Migration v13

Migration v13 adds the `_JobAttempt` table and the nullable `_Job` columns
`maxAttempts`, `error`, `completedAt` and `updatedAt`. Existing rows keep `NULL` in
those columns. A fresh database gets the same shape from the framework DDL.
