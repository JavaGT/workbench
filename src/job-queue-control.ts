// Control operations for the job-queue substrate: non-consuming requeue and
// durable per-kind pause rows. Pure DB statements and input normalization;
// job-queue.ts wraps each in its coordinator/transaction and emits events.

import type { DbHandle } from './driver.ts';

export function normalizeReason(value: string | null | undefined, context: string): string | null {
  if (value == null) return null;
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${context}: reason must be a non-empty string when provided`);
  }
  return value;
}

export function normalizeKind(kind: string, context: string): string {
  if (typeof kind !== 'string' || kind.length === 0) throw new Error(`${context}: kind is required`);
  return kind;
}

export function normalizeRequeue(
  jobId: string,
  workerId: string,
  { delayMs, reason }: { delayMs?: number; reason?: string | null },
  fallbackMs: number,
): { delayMs: number; reason: string | null } {
  if (typeof jobId !== 'string' || jobId.length === 0) throw new Error('requeue: jobId is required');
  if (typeof workerId !== 'string' || workerId.length === 0) throw new Error('requeue: workerId is required');
  const delay = delayMs === undefined ? fallbackMs : delayMs;
  if (typeof delay !== 'number' || !Number.isFinite(delay) || !Number.isSafeInteger(delay) || delay < 0) {
    throw new Error('requeue: delayMs must be a non-negative safe integer when provided');
  }
  return { delayMs: delay, reason: normalizeReason(reason, 'requeue') };
}

export function requeueJobRow(
  db: DbHandle,
  input: { jobId: string; workerId: string; delayMs: number; reason: string | null; nowMs: number },
): Record<string, unknown> | undefined {
  return db.prepare(
    `UPDATE _Job
        SET status = 'queued', workerId = NULL, claimedAt = NULL, leaseUntil = NULL, availableAt = ?, requeueReason = ?, updatedAt = ?
      WHERE id = ? AND workerId = ? AND status IN ('claimed', 'running')
      RETURNING *`,
  ).get(input.nowMs + input.delayMs, input.reason, input.nowMs, input.jobId, input.workerId) as Record<string, unknown> | undefined;
}

export function pauseJobKind(
  db: DbHandle,
  kind: string,
  reason: string | null,
  nowMs: number,
): { kind: string; pausedAt: number; reason: string | null } {
  db.prepare(
    `INSERT INTO _JobKindPause (kind, pausedAt, reason) VALUES (?, ?, ?)
     ON CONFLICT(kind) DO UPDATE SET pausedAt = excluded.pausedAt, reason = excluded.reason`,
  ).run(kind, nowMs, reason);
  return { kind, pausedAt: nowMs, reason };
}

export function resumeJobKind(db: DbHandle, kind: string): boolean {
  return db.prepare('DELETE FROM _JobKindPause WHERE kind = ?').run(kind).changes > 0;
}

export function isJobKindPaused(db: DbHandle, kind: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM _JobKindPause WHERE kind = ?').get(kind));
}
