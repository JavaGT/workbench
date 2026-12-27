// Durable attempt history for the job queue (_JobAttempt rows).
//
// One row per claim. Attempt n is the nth claim: the job's `attempts` count plus
// one when the claim starts. A requeue does not consume an attempt, so a later
// claim can reuse a number. Reads therefore order by attempt, then startedAt,
// then insert order.
//
// Every helper runs inside the caller's write transaction (job-queue.ts), so an
// attempt row commits or rolls back together with the job change it describes.

import { randomUUID } from 'node:crypto';
import type { DbHandle } from './driver.ts';

export const ATTEMPT_STATUSES = ['started', 'completed', 'failed', 'cancelled'] as const;

export type JobAttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export interface JobAttemptRow {
  id: string;
  jobId: string;
  attempt: number;
  status: JobAttemptStatus;
  workerId: string | null;
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
}

// Recorded when a new claim finds an attempt still open on the same job. Normal
// flow closes every attempt first, so this only catches a row left open by an
// interrupted write.
export const RECLAIMED_ATTEMPT_ERROR = 'reclaimed: an earlier attempt was still open when the job was claimed again';

// Recorded on an attempt that the reaper ends because its lease ran out.
export const LEASE_EXPIRED_ERROR = 'lease expired';

export function parseJobAttempt(row: Record<string, unknown>): JobAttemptRow {
  return {
    id: String(row.id),
    jobId: String(row.jobId),
    attempt: row.attempt as number,
    status: row.status as JobAttemptStatus,
    workerId: row.workerId != null ? String(row.workerId) : null,
    error: row.error != null ? String(row.error) : null,
    startedAt: row.startedAt as number,
    finishedAt: row.finishedAt as number | null,
  };
}

// Opens the attempt for a new claim. Any attempt still open on the job is closed
// as failed first, so a job never has two open attempts.
export function openJobAttempt(
  db: DbHandle,
  input: { jobId: string; attempt: number; workerId: string; startedAt: number },
): void {
  closeOpenJobAttempts(db, input.jobId, {
    status: 'failed',
    error: RECLAIMED_ATTEMPT_ERROR,
    finishedAt: input.startedAt,
  });
  db.prepare(
    `INSERT INTO _JobAttempt (id, jobId, attempt, status, workerId, error, startedAt, finishedAt)
     VALUES (?, ?, ?, 'started', ?, NULL, ?, NULL)`,
  ).run(randomUUID(), input.jobId, input.attempt, input.workerId, input.startedAt);
}

// Ends the open attempt of a job. The queue calls this when a worker finishes,
// a job is cancelled, a worker hands a job back, or a lease expires.
export function closeOpenJobAttempts(
  db: DbHandle,
  jobId: string,
  input: { status: Exclude<JobAttemptStatus, 'started'>; error: string | null; finishedAt: number },
): void {
  db.prepare(
    `UPDATE _JobAttempt SET status = ?, error = ?, finishedAt = ?
      WHERE jobId = ? AND status = 'started'`,
  ).run(input.status, input.error, input.finishedAt, jobId);
}

export function listJobAttempts(db: DbHandle, jobId: string): JobAttemptRow[] {
  return db.prepare(
    'SELECT * FROM _JobAttempt WHERE jobId = ? ORDER BY attempt ASC, startedAt ASC, rowid ASC',
  ).all(jobId).map((row) => parseJobAttempt(row as Record<string, unknown>));
}

export function latestJobAttempt(db: DbHandle, jobId: string): JobAttemptRow | null {
  const row = db.prepare(
    'SELECT * FROM _JobAttempt WHERE jobId = ? ORDER BY attempt DESC, startedAt DESC, rowid DESC LIMIT 1',
  ).get(jobId);
  return row ? parseJobAttempt(row as Record<string, unknown>) : null;
}

// The failure text a worker reported. The queue's own failure paths store the
// text as `{ error: string }`; any other output records no text.
export function failureText(output: unknown): string | null {
  if (output !== null && typeof output === 'object' && typeof (output as { error?: unknown }).error === 'string') {
    return (output as { error: string }).error;
  }
  return null;
}
