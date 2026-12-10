// Tear model test: the real Workbench commit loop under generated action
// sequences from two principals, with same-tick rounds (concurrency: 2).
//
// The host boots a genuine app (compile -> commit -> projection) over an
// in-memory SQLite adapter and drives it through app.dispatch, the same
// entry the HTTP skin presents. Nothing is mocked. Replies are normalised
// to exclude wall-clock stamps before tear sees them.
//
// Invariants (each named; the name is the failure identity tear shrinks by):
// - no-internal-failure: a well-formed action is answered ok or denied,
//   never with an internal/thrown failure.
// - dedup-replays-original: a resent actionId returns the first reply and
//   applies nothing twice (action-applied-once).
// - no-cross-tenant-rows-*: a principal only ever sees rows it owns, and an
//   outsider sees nothing (outsider-sees-nothing); the owner-only secret
//   field travels only with its owner's rows.
//
// Planted bug (--plant-bug): the grant opens every row to every principal.

import { assert, choice, expect, host, test, type Choice } from "@anomaly/tear/mbt";

import workbench, { entity, everyone, grant, read, ref, scope, subscribe, text, write } from "../../build/index.mjs";
import { createSqliteAdapter } from "../../build/sqlite-adapter.mjs";

type Who = "alice" | "bob";
type Act =
  | { op: "create"; who: Who; id: string; owner: string; actionId: string }
  | { op: "update"; who: Who; id: string; actionId: string }
  | { op: "remove"; who: Who; id: string; actionId: string };

interface ReplyNorm {
  ok: boolean;
  deduped: boolean;
  failure: string | null;
  types: string[];
  titles: string[];
}

interface RowSnap {
  id: string;
  title: string;
  owner: string;
  secret: string | null;
}

interface Snap {
  alice: RowSnap[];
  bob: RowSnap[];
  outsider: RowSnap[];
}

interface State {
  counter: number;
  seen: Record<string, ReplyNorm>;
  pendingDedup: { actionId: string; reply: ReplyNorm }[];
  applied: Record<string, number>;
}

const PRINCIPALS: Record<Who, { type: string; id: string }> = {
  alice: { type: "user", id: "alice" },
  bob: { type: "user", id: "bob" },
};
const OUTSIDER = { type: "user", id: "carol" };

function declareNote(openToEveryone: boolean) {
  return entity("TearNote", {
    title: text(),
    owner: ref("User", { role: "owner" }),
    secret: text().can(async ({ is }: any) =>
      (await is.owner()) ? grant(read, write) : grant(),
    ),
    grant: () => [
      scope(({ is }: any) => (openToEveryone ? everyone() : is.owner())).can(async ({ is }: any) => {
        if (openToEveryone) return grant(read, write, subscribe);
        return (await is.owner()) ? grant(read, write, subscribe) : grant();
      }),
    ],
  });
}

function core(reply: ReplyNorm): ReplyNorm {
  return { ...reply, deduped: false };
}

async function runAct(handle: any, a: Act): Promise<ReplyNorm> {
  const base = { ok: false, deduped: false, failure: null, types: [], titles: [] } as ReplyNorm;
  try {
    const payload =
      a.op === "create"
        ? { id: a.id, title: `title-for-${a.id}-by-${a.who}`, owner: a.owner, secret: `secret-${a.id}` }
        : a.op === "update"
          ? { id: a.id, title: `updated-by-${a.who}` }
          : { id: a.id };
    const r: any = await handle.app.dispatch({
      actionId: a.actionId,
      type: `TearNote.${a.op}`,
      principal: PRINCIPALS[a.who],
      payload,
    });
    return {
      ok: !!r.ok,
      deduped: !!r.deduped,
      failure: r.failure?.category ?? null,
      types: (r.events ?? []).map((e: any) => e.type),
      titles: (r.events ?? []).map((e: any) => e.data?.title ?? null),
    };
  } catch (err: any) {
    return { ...base, failure: `thrown:${String(err?.message ?? err).slice(0, 80)}` };
  }
}

const notesHost = host<any, Act, ReplyNorm, Snap>({
  async open(ctx: any) {
    const Note = declareNote(ctx.bug === "open-grant");
    const app: any = workbench({ db: createSqliteAdapter({ mode: "memory" }), entities: [Note] });
    await app.start();
    return { app, Ent: app.entity(Note) };
  },
  act(handle: any, a: Act) {
    return runAct(handle, a);
  },
  // Overlap for real: start every dispatch in the round before awaiting any,
  // the shape two HTTP requests arriving together take in production.
  round(handle: any, actions: Act[]) {
    return Promise.all(actions.map((a) => runAct(handle, a)));
  },
  async observe(handle: any): Promise<Snap> {
    const rows = async (principal: any): Promise<RowSnap[]> =>
      ((await handle.Ent.findAllFor(principal)) as any[])
        .map((r) => ({ id: r.id, title: r.title, owner: r.owner, secret: r.secret ?? null }))
        .sort((x, y) => (x.id < y.id ? -1 : 1));
    return {
      alice: await rows(PRINCIPALS.alice),
      bob: await rows(PRINCIPALS.bob),
      outsider: await rows(OUTSIDER),
    };
  },
  async close(handle: any) {
    try {
      await handle.app.shutdown();
    } catch {
      // Adapter already closed by a failed boot; trial cleanup stays quiet.
    }
  },
});

export default test<Act, State, { notes: typeof notesHost }>({
  id: "note-commit",
  description: "two principals driving the real commit loop, same-tick rounds, resent action ids",
  maxSteps: 14,
  concurrency: 2,
  bug: "open-grant",
  hosts: { notes: notesHost },
  state: (): State => ({ counter: 0, seen: {}, pendingDedup: [], applied: {} }),
  choices(w): Choice<Act>[] {
    // The actionId is the intent key: the same intent resent carries the same
    // id (that is the resend the dedup contract answers), and different
    // intents never share an id.
    const create = (who: Who, id: string, owner: string): Act =>
      ({ op: "create", who, id, owner, actionId: `intent:create:${who}:${id}:${owner}` });
    const update = (who: Who, id: string): Act =>
      ({ op: "update", who, id, actionId: `intent:update:${who}:${id}` });
    const remove = (who: Who, id: string): Act =>
      ({ op: "remove", who, id, actionId: `intent:remove:${who}:${id}` });
    return [
      choice<Act>(create("alice", "n1", "alice"), 3),
      choice<Act>(create("bob", "n2", "bob"), 2),
      choice<Act>(create("alice", "n1", "alice"), 2), // same id again, fresh actionId on later steps
      choice<Act>(create("bob", "n1", "bob"), 2), // race for alice's id space
      choice<Act>(create("bob", "n3", "alice"), 1), // owner spoof
      choice<Act>(create("alice", "n2", "bob"), 1), // owner spoof, mirrored
      choice<Act>(update("alice", "n1"), 2),
      choice<Act>(update("bob", "n1"), 2),
      choice<Act>(update("bob", "n2"), 1),
      choice<Act>(update("alice", "n9"), 1), // missing row
      choice<Act>(remove("bob", "n1"), 1),
      choice<Act>(remove("alice", "n1"), 1),
      choice<Act>(remove("bob", "n2"), 1),
    ];
  },
  act(w, a) {
    w.state.counter += 1;
    w.hosts.notes.send(a);
  },
  reply(w, sent, reply) {
    const r = reply as ReplyNorm;
    const a = sent.action as Act;
    assert(
      r.failure === null || r.failure === "denied" || r.failure === "conflict",
      "no-internal-failure",
      `${a.op} ${a.who} ${a.id} (${a.actionId}) answered failure=${r.failure}`,
    );
    if (r.deduped) {
      w.state.pendingDedup.push({ actionId: a.actionId, reply: core(r) });
    } else if (r.ok) {
      // Only committed actions leave a durable receipt to replay. A denied or
      // conflicted attempt is not recorded: the same actionId may be retried
      // later and commit then, after which resends replay that receipt.
      w.state.seen[a.actionId] = r;
      w.state.applied[a.actionId] = (w.state.applied[a.actionId] ?? 0) + 1;
    }
  },
  check(w) {
    const snap = w.snapshots.notes;
    expect(snap.outsider, "outsider-sees-nothing").toEqual([]);
    assert(
      snap.alice.every((row) => row.owner === "alice" && row.secret !== null),
      "no-cross-tenant-rows-alice",
      `alice sees ${JSON.stringify(snap.alice)}`,
    );
    assert(
      snap.bob.every((row) => row.owner === "bob" && row.secret !== null),
      "no-cross-tenant-rows-bob",
      `bob sees ${JSON.stringify(snap.bob)}`,
    );
    for (const pending of w.state.pendingDedup) {
      expect(w.state.seen[pending.actionId], "dedup-replays-original").toEqual(pending.reply);
    }
    for (const [actionId, count] of Object.entries(w.state.applied)) {
      assert(count <= 1, "action-applied-once", `${actionId} applied ${count} times`);
    }
  },
});
