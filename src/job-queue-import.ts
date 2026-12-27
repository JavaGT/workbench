// Atomic, idempotent import of job rows and their attempt history.
//
// This is the adoption boundary for jobs that already live in another store.
// It writes rows exactly as given. It runs no lifecycle, emits no _Log or
// listener events, and never changes a terminal row, so an imported completed,
// failed or cancelled job is never claimed again. Imported queued jobs are
// claimable, and imported leased jobs are reclaimed by reap() once their lease
// expires.
//
// The rules follow src/auth/adoption.ts:
// - Phase 1 checks every record and reads the stored rows. Nothing is written.
//   A malformed record fails with 400. A record that exists with different data
//   fails the whole run with 409. Identical data is skipped and counted.
// - Phase 2 writes every new row. The caller runs this inside one exclusive
//   transaction, so a failure leaves no partial import behind.

import type { DbHandle } from './driver.ts';
import { ATTEMPT_STATUSES, type JobAttemptStatus } from './job-queue-attempts.ts';
import { JOB_STATUSES, type JobRow, type JobStatus } from './job-queue-row.ts';

export interface JobImportRecord {
  id: string;
  kind: string;
  scope?: string | null;
  status: JobRow['status'];
  payload?: unknown;
  // The stored result. Workbench calls it `output`; a completed job keeps it here.
  output?: unknown;
  error?: string | null;
  progress?: number;
  stage?: string | null;
  attempts?: number;
  maxAttempts?: number | null;
  // The lease owner while claimed or running.
  workerId?: string | null;
  leaseUntil?: number | null;
  enqueuedAt: number;
  // When the current attempt started (the claim time).
  claimedAt?: number | null;
  completedAt?: number | null;
  updatedAt?: number | null;
  // When a queued job may be claimed next (the retry or requeue delay).
  availableAt?: number | null;
  requeueReason?: string | null;
  principalKey?: string | null;
  operations?: readonly string[] | null;
}

export interface JobAttemptImportRecord {
  id: string;
  jobId: string;
  attempt: number;
  status: JobAttemptStatus;
  workerId?: string | null;
  error?: string | null;
  startedAt: number;
  finishedAt?: number | null;
}

export interface JobImportData {
  jobs?: readonly JobImportRecord[];
  attempts?: readonly JobAttemptImportRecord[];
}

export interface JobImportResult {
  added: { jobs: number; attempts: number };
  unchanged: number;
}

// Thrown when an import is refused. Nothing was written. `status` is 400 for a
// malformed record and 409 for records that conflict with stored rows. `conflicts`
// lists each conflict for a 409 and is empty for a 400.
export class JobImportRejected extends Error {
  readonly status: 400 | 409;
  readonly conflicts: string[];
  constructor(status: 400 | 409, message: string, conflicts: string[] = []) {
    super(message);
    this.name = 'JobImportRejected';
    this.status = status;
    this.conflicts = conflicts;
  }
}

const PROGRESS_MAX = 100;

// Column names of _Job that an import sets, besides id.
const JOB_COLUMNS = [
  'kind', 'scope', 'status', 'payload', 'output', 'error', 'progress', 'stage', 'attempts', 'maxAttempts',
  'workerId', 'leaseUntil', 'enqueuedAt', 'claimedAt', 'completedAt', 'updatedAt', 'availableAt',
  'requeueReason', 'principalKey', 'operations',
] as const;
const JOB_JSON_COLUMNS = new Set(['payload', 'output', 'operations']);
const ATTEMPT_COLUMNS = ['jobId', 'attempt', 'status', 'workerId', 'error', 'startedAt', 'finishedAt'] as const;

// Foreign names that a caller might send for a job field. Naming the right field
// in the error makes a mismatch fail loudly instead of being dropped.
const JOB_FIELD_HINTS: Readonly<Record<string, string>> = {
  result: 'output',
  leaseOwner: 'workerId',
  leaseExpiresAt: 'leaseUntil',
  startedAt: 'claimedAt',
  notBefore: 'availableAt',
  nextAttemptAt: 'availableAt',
};

type Row = Record<string, unknown>;

function invalid(problem: string): never {
  throw new JobImportRejected(400, `job import rejected: ${problem}`);
}

function asRecord(value: unknown, label: string): Row {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(`${label} must be an object`);
  return value as Row;
}

function requireKnownKeys(record: Row, allowed: readonly string[], label: string, hints: Readonly<Record<string, string>> = {}): void {
  for (const key of Object.keys(record)) {
    if (allowed.includes(key)) continue;
    const hint = hints[key];
    invalid(`${label} has unknown field '${key}'${hint ? ` (use '${hint}')` : ''}`);
  }
}

function listOf(value: unknown, label: string): Row[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalid(`${label} must be an array`);
  return value as Row[];
}

function nonEmptyText(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) invalid(`${label} must be a non-empty string`);
  return value;
}

function optionalText(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') invalid(`${label} must be a string or null`);
  return value;
}

function safeInteger(value: unknown, label: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    invalid(`${label} must be an integer from ${min} to ${max}`);
  }
  return value;
}

function optionalInteger(value: unknown, label: string, min: number): number | null {
  if (value === undefined || value === null) return null;
  return safeInteger(value, label, min);
}

function timestamp(value: unknown, label: string): number {
  return safeInteger(value, label, 0);
}

function optionalTimestamp(value: unknown, label: string): number | null {
  if (value === undefined || value === null) return null;
  return timestamp(value, label);
}

// Stores a JSON value as text, the same way enqueue() and submitResult() do.
function jsonText(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    invalid(`${label} must be JSON-serializable`);
  }
  if (text === undefined) invalid(`${label} must be JSON-serializable`);
  return text;
}

// Key order does not change a JSON value, so compare parsed values with sorted keys.
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

function sameJson(stored: unknown, expected: unknown): boolean {
  const left = stored == null ? null : canonicalJson(JSON.parse(String(stored)));
  const right = expected == null ? null : canonicalJson(JSON.parse(String(expected)));
  return left === right;
}

function jobRecordRow(input: Row): Row {
  const id = nonEmptyText(input.id, 'job id');
  const label = `job ${id}`;
  requireKnownKeys(input, ['id', ...JOB_COLUMNS], label, JOB_FIELD_HINTS);
  const status = input.status;
  if (!JOB_STATUSES.includes(status as JobStatus)) {
    invalid(`${label} has unknown status '${String(status)}'`);
  }
  const principalKey = optionalText(input.principalKey, `${label} principalKey`);
  let operations: string | null = null;
  if (principalKey === null) {
    if (input.operations !== undefined && input.operations !== null) {
      invalid(`${label} has operations without a principalKey`);
    }
  } else {
    const list = input.operations;
    if (!Array.isArray(list) || list.length === 0 || !list.every((op) => typeof op === 'string' && op.length > 0)) {
      invalid(`${label} has a principalKey but operations is not a non-empty list of operation names`);
    }
    operations = JSON.stringify(list);
  }
  const row: Row = {
    id,
    kind: nonEmptyText(input.kind, `${label} kind`),
    scope: optionalText(input.scope, `${label} scope`),
    status,
    payload: jsonText(input.payload, `${label} payload`),
    output: jsonText(input.output, `${label} output`),
    error: optionalText(input.error, `${label} error`),
    progress: safeInteger(input.progress ?? 0, `${label} progress`, 0, PROGRESS_MAX),
    stage: optionalText(input.stage, `${label} stage`),
    attempts: safeInteger(input.attempts ?? 0, `${label} attempts`, 0),
    maxAttempts: optionalInteger(input.maxAttempts, `${label} maxAttempts`, 1),
    workerId: optionalText(input.workerId, `${label} workerId`),
    leaseUntil: optionalTimestamp(input.leaseUntil, `${label} leaseUntil`),
    enqueuedAt: timestamp(input.enqueuedAt, `${label} enqueuedAt`),
    claimedAt: optionalTimestamp(input.claimedAt, `${label} claimedAt`),
    completedAt: optionalTimestamp(input.completedAt, `${label} completedAt`),
    updatedAt: optionalTimestamp(input.updatedAt, `${label} updatedAt`),
    availableAt: optionalTimestamp(input.availableAt, `${label} availableAt`),
    requeueReason: optionalText(input.requeueReason, `${label} requeueReason`),
    principalKey,
    operations,
  };
  // A claimed or running job needs an owner and a lease. Without them reap()
  // can never expire it, so it would stay stuck.
  if ((status === 'claimed' || status === 'running') && (row.workerId === null || row.leaseUntil === null)) {
    invalid(`${label} is ${status} but has no workerId and leaseUntil`);
  }
  return row;
}

function attemptRecordRow(input: Row): Row {
  const id = nonEmptyText(input.id, 'attempt id');
  const label = `attempt ${id}`;
  requireKnownKeys(input, ['id', ...ATTEMPT_COLUMNS], label);
  const status = input.status;
  if (!ATTEMPT_STATUSES.includes(status as JobAttemptStatus)) {
    invalid(`${label} has unknown status '${String(status)}'`);
  }
  const startedAt = timestamp(input.startedAt, `${label} startedAt`);
  const finishedAt = optionalTimestamp(input.finishedAt, `${label} finishedAt`);
  if (status === 'started' && finishedAt !== null) invalid(`${label} is started but has finishedAt`);
  if (status !== 'started' && finishedAt === null) invalid(`${label} is ${String(status)} but has no finishedAt`);
  if (finishedAt !== null && finishedAt < startedAt) invalid(`${label} finishes before it starts`);
  return {
    id,
    jobId: nonEmptyText(input.jobId, `${label} jobId`),
    attempt: safeInteger(input.attempt, `${label} attempt`, 1),
    status,
    workerId: optionalText(input.workerId, `${label} workerId`),
    error: optionalText(input.error, `${label} error`),
    startedAt,
    finishedAt,
  };
}

function assertNoDuplicateIds(rows: readonly Row[], label: string): void {
  const seen = new Set<string>();
  for (const row of rows) {
    const id = String(row.id);
    if (seen.has(id)) invalid(`${label} '${id}' appears more than once`);
    seen.add(id);
  }
}

function sameJobRow(stored: Row, expected: Row): boolean {
  return ['id', ...JOB_COLUMNS].every((column) => (JOB_JSON_COLUMNS.has(column)
    ? sameJson(stored[column], expected[column])
    : (stored[column] ?? null) === (expected[column] ?? null)));
}

function sameAttemptRow(stored: Row, expected: Row): boolean {
  return ['id', ...ATTEMPT_COLUMNS].every((column) => (stored[column] ?? null) === (expected[column] ?? null));
}

// Runs the whole import. The caller must already hold an exclusive transaction
// (job-queue.ts wraps this in exclusiveTxn on the write queue).
export function importJobRecords(db: DbHandle, data: JobImportData | undefined): JobImportResult {
  const input = data === undefined ? {} : asRecord(data, 'import');
  requireKnownKeys(input, ['jobs', 'attempts'], 'import');

  // Phase 1a: every record's shape, with no reads.
  const jobRows = listOf(input.jobs, 'jobs').map((record) => jobRecordRow(asRecord(record, 'job record')));
  assertNoDuplicateIds(jobRows, 'job id');
  const attemptRows = listOf(input.attempts, 'attempts').map((record) => attemptRecordRow(asRecord(record, 'attempt record')));
  assertNoDuplicateIds(attemptRows, 'attempt id');
  const importedJobIds = new Set(jobRows.map((row) => String(row.id)));

  // Phase 1b: compare with stored rows. Still no writes.
  const conflicts: string[] = [];
  let unchanged = 0;
  const jobsToInsert: Row[] = [];
  for (const row of jobRows) {
    const stored = db.prepare('SELECT * FROM _Job WHERE id = ?').get(row.id) as Row | undefined;
    if (!stored) {
      jobsToInsert.push(row);
    } else if (sameJobRow(stored, row)) {
      unchanged += 1;
    } else {
      conflicts.push(`job ${String(row.id)} already exists with different data`);
    }
  }
  const attemptsToInsert: Row[] = [];
  for (const row of attemptRows) {
    const jobId = String(row.jobId);
    const knownJob = importedJobIds.has(jobId) || db.prepare('SELECT 1 FROM _Job WHERE id = ?').get(jobId) !== undefined;
    if (!knownJob) invalid(`attempt ${String(row.id)} refers to unknown job '${jobId}'`);
    const stored = db.prepare('SELECT * FROM _JobAttempt WHERE id = ?').get(row.id) as Row | undefined;
    if (!stored) {
      attemptsToInsert.push(row);
    } else if (sameAttemptRow(stored, row)) {
      unchanged += 1;
    } else {
      conflicts.push(`attempt ${String(row.id)} already exists with different data`);
    }
  }
  if (conflicts.length > 0) {
    throw new JobImportRejected(409, `job import refused: ${conflicts.length} conflict(s), nothing was written`, conflicts);
  }

  // Phase 2: write. Jobs go first so attempt rows can reference them.
  for (const row of jobsToInsert) {
    const columns = ['id', ...JOB_COLUMNS];
    db.prepare(`INSERT INTO _Job (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .run(...columns.map((column) => row[column] ?? null));
  }
  for (const row of attemptsToInsert) {
    const columns = ['id', ...ATTEMPT_COLUMNS];
    db.prepare(`INSERT INTO _JobAttempt (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .run(...columns.map((column) => row[column] ?? null));
  }
  return { added: { jobs: jobsToInsert.length, attempts: attemptsToInsert.length }, unchanged };
}
