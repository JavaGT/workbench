// Tear model test: the durable job queue under generated two-worker
// sequences — claim races, lease expiry and reaping, retries, cancels, and
// a per-kind concurrency cap of 1.
//
// The host boots a real job queue over a real (in-memory) SQLite handle
// with an injected fake clock, so lease and backoff behaviour is exercised
// deterministically. Invariants (named; the name is the failure identity):
// - claimed-once: a job id is live-claimed by at most one worker at a time.
// - kind-cap-a1: at most one kind-'a' job is claimed/running at quiet.
// - heartbeat-owner-extends / heartbeat-nonowner-denied.
// - owner-completes / nonowner-cannot-complete; terminal-retry-noop-ack:
//   only the owning worker gets the idempotent ack on a terminal job.
// - enqueue-dedupes-by-id: caller ids are a dedupe key, never a second row.
//
// Planted bug (--plant-bug): the per-kind cap is dropped at construction.

import { assert, choice, host, test, type Choice } from "@anomaly/tear/mbt";

import { executeFrameworkDDL } from "../../build/ddl.mjs";
import { createJobQueue } from "../../build/job-queue.mjs";
import { openSqliteDatabase } from "../../build/sqlite-driver.mjs";

type Worker = "w1" | "w2";
type Act =
  | { op: "enqueue"; id: string; kind: string }
  | { op: "claim"; worker: Worker; kind: string }
  | { op: "heartbeat"; id: string; worker: Worker }
  | { op: "complete"; id: string; worker: Worker }
  | { op: "fail"; id: string; worker: Worker }
  | { op: "cancel"; id: string; worker: Worker }
  | { op: "tick" }
  | { op: "reap" };

interface JobSnap {
  id: string;
  kind: string;
  status: string;
  workerId: string | null;
  leaseUntil: number | null;
  attempts: number | null;
  availableAt: number | null;
}

interface Snap {
  jobs: JobSnap[];
}

interface State {
  now: number;
  live: Record<string, { worker: string; leaseUntil: number }>;
  enqueued: Record<string, string>;
  terminalOwner: Record<string, string>;
}

const LEASE_MS = 1000;
const TICK_MS = 600;

function snapJob(row: any): JobSnap {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    workerId: row.workerId ?? null,
    leaseUntil: row.leaseUntil ?? null,
    attempts: row.attempts ?? null,
    availableAt: row.availableAt ?? null,
  };
}

async function runAct(handle: any, a: Act): Promise<any> {
  const q = handle.queue;
  try {
    switch (a.op) {
      case "enqueue": {
        const row = await q.enqueue({ kind: a.kind, id: a.id, payload: { id: a.id } });
        return { id: row?.id ?? null, kind: row?.kind ?? null, status: row?.status ?? null };
      }
      case "claim": {
        const row = await q.claim(a.worker, { kind: a.kind });
        return { id: row?.id ?? null, workerId: row?.workerId ?? null, leaseUntil: row?.leaseUntil ?? null };
      }
      case "heartbeat": {
        const ok = !!(await q.heartbeat(a.id, a.worker));
        const row = ok ? (await q.list({ limit: 100 })).find((j: any) => j.id === a.id) : null;
        return { ok, leaseUntil: row?.leaseUntil ?? null };
      }
      case "complete":
        return await q.submitResult(a.id, a.worker, { status: "completed" });
      case "fail":
        return await q.submitResult(a.id, a.worker, { status: "failed" });
      case "cancel": {
        const r = await q.cancelJob({ jobId: a.id, workerId: a.worker });
        return { outcome: r === null ? "null" : r.terminal ? "terminal" : r.forbidden ? "forbidden" : (r.status ?? "row") };
      }
      case "tick":
        handle.clock.t += TICK_MS;
        return { now: handle.clock.t };
      case "reap":
        return await q.reap();
    }
  } catch (err: any) {
    return { thrown: String(err?.message ?? err).slice(0, 100) };
  }
}

const jobHost = host<any, Act, any, Snap>({
  async open(ctx: any) {
    const db: any = openSqliteDatabase(":memory:");
    executeFrameworkDDL(db);
    const clock = { t: 1_000_000 };
    const queue = createJobQueue({
      db,
      sharedSecret: "tear-job-secret",
      leaseMs: LEASE_MS,
      maxAttempts: 3,
      backoffMs: 500,
      now: () => clock.t,
      ...(ctx.bug === "no-cap" ? {} : { maxActiveByKind: { a: 1 } }),
    });
    return { queue, db, clock };
  },
  act(handle: any, a: Act) {
    return runAct(handle, a);
  },
  round(handle: any, actions: Act[]) {
    return Promise.all(actions.map((a) => runAct(handle, a)));
  },
  async observe(handle: any): Promise<Snap> {
    const rows = (await handle.queue.list({ limit: 100 })) as any[];
    return { jobs: rows.map(snapJob).sort((x, y) => (x.id < y.id ? -1 : 1)) };
  },
  async close(handle: any) {
    try {
      handle.db.close();
    } catch {
      // Already closed by a failed boot.
    }
  },
});

export default test<Act, State, { jobs: typeof jobHost }>({
  id: "job-queue",
  description: "two workers claim, heartbeat, complete, fail, reap and cancel durable jobs under a kind cap",
  maxSteps: 16,
  concurrency: 2,
  bug: "no-cap",
  hosts: { jobs: jobHost },
  state: (): State => ({ now: 1_000_000, live: {}, enqueued: {}, terminalOwner: {} }),
  choices(): Choice<Act>[] {
    const enqueue = (id: string, kind: string): Act => ({ op: "enqueue", id, kind });
    const claim = (worker: Worker, kind: string): Act => ({ op: "claim", worker, kind });
    const heartbeat = (id: string, worker: Worker): Act => ({ op: "heartbeat", id, worker });
    const complete = (id: string, worker: Worker): Act => ({ op: "complete", id, worker });
    const fail = (id: string, worker: Worker): Act => ({ op: "fail", id, worker });
    const cancel = (id: string, worker: Worker): Act => ({ op: "cancel", id, worker });
    return [
      choice<Act>(enqueue("j1", "a"), 3),
      choice<Act>(enqueue("j2", "a"), 2),
      choice<Act>(enqueue("j3", "b"), 1),
      choice<Act>(claim("w1", "a"), 3),
      choice<Act>(claim("w2", "a"), 3),
      choice<Act>(claim("w1", "b"), 1),
      choice<Act>(claim("w2", "b"), 1),
      choice<Act>(heartbeat("j1", "w1"), 1),
      choice<Act>(heartbeat("j1", "w2"), 2),
      choice<Act>(heartbeat("j2", "w2"), 1),
      choice<Act>(complete("j1", "w1"), 2),
      choice<Act>(complete("j1", "w2"), 1),
      choice<Act>(complete("j2", "w2"), 1),
      choice<Act>(fail("j1", "w1"), 1),
      choice<Act>(fail("j2", "w2"), 1),
      choice<Act>(cancel("j2", "w1"), 1),
      choice<Act>({ op: "tick" }, 2),
      choice<Act>({ op: "reap" }, 1),
    ];
  },
  act(w, a) {
    w.hosts.jobs.send(a);
  },
  reply(w, sent, reply) {
    const a = sent.action as Act;
    const r = reply as any;
    assert(!("thrown" in r), "no-thrown-failure", `${a.op} threw: ${r.thrown}`);
    if (a.op === "tick") {
      w.state.now = r.now;
      return;
    }
    if (a.op === "reap") {
      for (const [id, claim] of Object.entries(w.state.live)) {
        if (claim.leaseUntil !== null && claim.leaseUntil < w.state.now) delete w.state.live[id];
      }
      return;
    }
    if (a.op === "enqueue") {
      const firstKind = w.state.enqueued[a.id];
      if (firstKind === undefined) {
        w.state.enqueued[a.id] = r.kind;
      } else {
        assert(r.id === a.id && r.kind === firstKind, "enqueue-dedupes-by-id", `resend ${a.id} -> ${JSON.stringify(r)}`);
      }
      return;
    }
    if (a.op === "claim") {
      if (r.id !== null) {
        const prior = w.state.live[r.id];
        assert(!prior, "claimed-once", `${r.id} claimed by ${a.worker} while live-held by ${prior?.worker}`);
        w.state.live[r.id] = { worker: a.worker, leaseUntil: r.leaseUntil };
      }
      return;
    }
    if (a.op === "heartbeat") {
      const owner = w.state.live[a.id]?.worker;
      if (owner === a.worker) {
        assert(r.ok === true, "heartbeat-owner-extends", `${a.worker} heartbeat on own ${a.id} refused`);
        // The lease moved: track the app's new leaseUntil, not the claim-time one.
        w.state.live[a.id] = { worker: a.worker, leaseUntil: r.leaseUntil };
      } else {
        assert(r.ok === false, "heartbeat-nonowner-denied", `${a.worker} heartbeat on ${a.id} (owner ${owner ?? "none"}) accepted`);
      }
      return;
    }
    if (a.op === "complete" || a.op === "fail") {
      const terminalOwner = w.state.terminalOwner[a.id];
      if (terminalOwner !== undefined) {
        if (terminalOwner === a.worker) {
          assert(r.accepted === true && r.noop === true, "terminal-retry-noop-ack", `${a.op} retry by owner -> ${JSON.stringify(r)}`);
        } else {
          assert(r.accepted === false, "terminal-retry-noop-ack", `non-owner ${a.op} on terminal ${a.id} acked`);
        }
        return;
      }
      const owner = w.state.live[a.id]?.worker;
      if (owner === a.worker) {
        assert(r.accepted === true, a.op === "complete" ? "owner-completes" : "owner-fail-accepted", `${a.op} by owner refused: ${JSON.stringify(r)}`);
        delete w.state.live[a.id];
        if (a.op === "complete") w.state.terminalOwner[a.id] = a.worker;
      } else {
        assert(r.accepted === false, "nonowner-cannot-complete", `${a.op} by ${a.worker} on ${a.id} (owner ${owner ?? "none"}) accepted`);
      }
    }
  },
  check(w) {
    const jobs = w.snapshots.jobs.jobs;
    assert(new Set(jobs.map((j) => j.id)).size === jobs.length, "job-ids-unique", JSON.stringify(jobs.map((j) => j.id)));
    const activeA = jobs.filter((j) => j.kind === "a" && (j.status === "claimed" || j.status === "running"));
    assert(activeA.length <= 1, "kind-cap-a1", `${activeA.length} kind-a jobs active`);
    for (const job of jobs) {
      if (job.status === "claimed" || job.status === "running") {
        assert(job.workerId !== null && job.leaseUntil !== null, "claimed-jobs-have-owner-and-lease", JSON.stringify(job));
      }
    }
  },
});
