// Row shape and parser for the job-queue substrate (_Job rows). Kept beside
// job-queue.ts so the queue stays within its file-size ratchet.

export const JOB_STATUSES = ['queued', 'claimed', 'running', 'completed', 'failed', 'cancelled'] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export interface JobRow {
  id: string;
  kind: string;
  payload: unknown;
  output: unknown;
  status: JobStatus;
  enqueuedAt: number;
  workerId: string | null;
  claimedAt: number | null;
  leaseUntil: number | null;
  attempts: number | null;
  availableAt: number | null;
  progress: number | null;
  stage: string | null;
  scope: string | null;
  // S5/A5 machine attribution persisted durably on the row. Both null for an
  // unattributed job.
  principalKey: string | null;
  operations: readonly string[] | null;
  // Fail-closed marker: principalKey is present but operations is not a valid
  // non-empty allowlist. Such a job is denied at work() dispatch.
  attributionInvalid: boolean;
  // Last non-consuming requeue reason recorded on the row, or null.
  requeueReason: string | null;
  // Per-row attempt cap. Null means the queue's own maxAttempts applies.
  maxAttempts: number | null;
  // Reason for the most recent failure (worker failure, lease expiry), or null.
  error: string | null;
  // ms-epoch when the job reached a terminal state, or null.
  completedAt: number | null;
  // ms-epoch of the last change the queue made to this row, or null.
  updatedAt: number | null;
}

export function parseJob(row: Record<string, unknown> | undefined): JobRow | null {
  if (!row) return null;
  const principalKey = row.principalKey != null ? String(row.principalKey) : null;
  let operations: readonly string[] | null = null;
  let attributionInvalid = false;
  if (principalKey != null) {
    try {
      const parsed = row.operations != null ? JSON.parse(row.operations as string) : null;
      operations = Array.isArray(parsed) && parsed.length > 0 && parsed.every((op) => typeof op === 'string' && op.length > 0)
        ? parsed
        : null;
      if (operations === null) attributionInvalid = true;
    } catch {
      operations = null;
      attributionInvalid = true;
    }
  } else if (row.operations != null) {
    try {
      const parsed = JSON.parse(row.operations as string);
      operations = Array.isArray(parsed) ? parsed : null;
    } catch {
      operations = null;
    }
  }
  return {
    id: String(row.id ?? ''),
    kind: String(row.kind ?? ''),
    payload: row.payload != null ? JSON.parse(row.payload as string) : null,
    output: row.output != null ? JSON.parse(row.output as string) : null,
    status: row.status as JobStatus,
    enqueuedAt: row.enqueuedAt as number,
    workerId: row.workerId as string | null,
    claimedAt: row.claimedAt as number | null,
    leaseUntil: row.leaseUntil as number | null,
    attempts: row.attempts as number | null,
    availableAt: row.availableAt as number | null,
    progress: row.progress as number | null,
    stage: row.stage as string | null,
    scope: row.scope as string | null,
    principalKey,
    operations,
    attributionInvalid,
    requeueReason: row.requeueReason != null ? String(row.requeueReason) : null,
    maxAttempts: row.maxAttempts as number | null,
    error: row.error != null ? String(row.error) : null,
    completedAt: row.completedAt as number | null,
    updatedAt: row.updatedAt as number | null,
  };
}
