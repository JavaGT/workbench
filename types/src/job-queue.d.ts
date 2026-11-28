import { type DbHandle } from './driver.js';
import type { Clock } from './clock.js';
import { type MachinePrincipal } from './machine-principal.js';
declare const STATES: {
    readonly QUEUED: 'queued';
    readonly CLAIMED: 'claimed';
    readonly RUNNING: 'running';
    readonly COMPLETED: 'completed';
    readonly FAILED: 'failed';
    readonly CANCELLED: 'cancelled';
};
type JobStatus = (typeof STATES)[keyof typeof STATES];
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
    principalKey: string | null;
    operations: readonly string[] | null;
    attributionInvalid: boolean;
}
export interface JobQueueOptions {
    db: DbHandle;
    sharedSecret: string;
    writeQueue?: WriteQueueLike | null;
    leaseMs?: number;
    heartbeatGraceMs?: number;
    reapIntervalMs?: number;
    maxAttempts?: number;
    backoffMs?: number;
    pollIntervalMs?: number;
    maxActiveByKind?: Readonly<Record<string, number>>;
    handlerTimeoutMs?: number;
    now?: () => number;
    clock?: Clock;
}
type WriteQueueLike = {
    run<T>(fn: () => T | Promise<T>): Promise<T>;
};
interface JobEvent {
    type: string;
    scope: string | null;
    seq: number;
    data: Record<string, unknown>;
    actionId: string;
    committedAt: string;
}
type Listener = (event: JobEvent) => void;
type SubmitResult = {
    accepted: true;
    noop?: boolean;
} | {
    accepted: true;
    retried: true;
    attempts: number;
} | {
    accepted: true;
    deadLettered: true;
    attempts: number;
} | {
    accepted: false;
};
export type CancelJobResult = JobRow | {
    terminal: true;
} | {
    forbidden: true;
} | null;
export declare function createJobQueue({ db, sharedSecret, writeQueue, leaseMs, heartbeatGraceMs, reapIntervalMs, maxAttempts, backoffMs, pollIntervalMs, maxActiveByKind, handlerTimeoutMs, now, clock, }: JobQueueOptions): {
    registerWorker: (presentedSecret: string) => {
        workerId: string;
        token: string;
    } | null;
    authenticate: (bearer: string) => string | null;
    touchWorker: (workerId: string) => boolean;
    enqueue: ({ kind, payload, id, scope, principal }?: {
        kind?: string;
        payload?: unknown;
        id?: string;
        scope?: string;
        principal?: MachinePrincipal;
    }) => JobRow | null | Promise<JobRow | null>;
    claim: (workerId: string, { kind, scope, principal }?: {
        kind?: string;
        scope?: string;
        principal?: MachinePrincipal;
    }) => JobRow | null | Promise<JobRow | null>;
    heartbeat: (jobId: string, workerId: string, { now: nowFn }?: {
        now?: () => number;
    }) => boolean | Promise<boolean>;
    submitResult: (jobId: string, workerId: string, { status, output }: {
        status: typeof STATES.COMPLETED | typeof STATES.FAILED;
        output?: unknown;
    }) => SubmitResult | Promise<SubmitResult>;
    updateProgress: ({ jobId, workerId, progress, stage }?: {
        jobId?: string;
        workerId?: string;
        progress?: number;
        stage?: string;
    }) => JobRow | null | Promise<JobRow | null>;
    cancelJob: ({ jobId, workerId }?: {
        jobId?: string;
        workerId?: string;
    }) => CancelJobResult | Promise<CancelJobResult>;
    reap: ({ now: nowFn }?: {
        now?: () => number;
    }) => {
        reassigned: number;
        deadLettered: number;
        revoked: number;
    } | Promise<{
        reassigned: number;
        deadLettered: number;
        revoked: number;
    }>;
    startReaper: () => void;
    stop: () => void;
    work: (kind: string, fn: (job: JobRow) => unknown | Promise<unknown>, { principal, operations, pollIntervalMs: intervalMs, handlerTimeoutMs: workTimeoutMs }: {
        principal: MachinePrincipal;
        operations: readonly string[];
        pollIntervalMs?: number;
        handlerTimeoutMs?: number;
    }) => {
        once(): Promise<{
            job: JobRow;
            result: SubmitResult;
            denied?: string;
        } | null>;
        stop(): void;
        workerId: string;
    };
    onEvent: (fn: Listener) => () => void;
    flushEvents: () => number;
    list: ({ scope, kind, status, limit }?: {
        scope?: string;
        kind?: string;
        status?: string;
        limit?: number;
    }) => JobRow[];
};
export {};
