// Plain Workbench note app for the Node-engine Tear host: no tear imports.
// Boots the real app (compile -> commit -> projection) over an in-memory
// adapter and exposes dispatch + a principal-scoped snapshot. The host file
// (note-node-host.ts) loads this inside a real Node.js process so Tear's
// scheduler interleaves the app's async dispatch path the way Node does in
// production — the interleaving Bun's driver path does not produce.

import workbench, {
  entity, grant, read, ref, scope, subscribe, text, write,
} from '../../build/index.mjs';
import { createSqliteAdapter } from '../../build/sqlite-adapter.mjs';

const PRINCIPALS = {
  alice: { type: 'user', id: 'alice' },
  bob: { type: 'user', id: 'bob' },
};
const OUTSIDER = { type: 'user', id: 'carol' };

function declareNote() {
  return entity('TearNote', {
    title: text(),
    owner: ref('User', { role: 'owner' }),
    secret: text().can(async ({ is }) => ((await is.owner()) ? grant(read, write) : grant())),
    grant: () => [scope(({ is }) => is.owner()).can(async ({ is }) => (
      (await is.owner()) ? grant(read, write, subscribe) : grant()
    ))],
  });
}

function normalize(r) {
  return {
    ok: !!r.ok,
    deduped: !!r.deduped,
    failure: r.failure?.category ?? null,
    types: (r.events ?? []).map((e) => e.type),
    titles: (r.events ?? []).map((e) => e.data?.title ?? null),
  };
}

export async function startNoteApp() {
  const Note = declareNote();
  const app = workbench({ db: createSqliteAdapter({ mode: 'memory' }), entities: [Note] });
  await app.start();
  const Ent = app.entity(Note);

  async function dispatchOne(a) {
    try {
      const payload = a.op === 'create'
        ? { id: a.id, title: `title-for-${a.id}-by-${a.who}`, owner: a.owner, secret: `secret-${a.id}` }
        : a.op === 'update'
          ? { id: a.id, title: `updated-by-${a.who}` }
          : { id: a.id };
      return normalize(await app.dispatch({
        actionId: a.actionId,
        type: `TearNote.${a.op}`,
        principal: PRINCIPALS[a.who],
        payload,
      }));
    } catch (err) {
      return { ok: false, deduped: false, failure: `thrown:${String(err?.message ?? err).slice(0, 80)}`, types: [], titles: [] };
    }
  }

  return {
    // One action, or a same-tick pair: two requests arriving together, the
    // shape that raced check-then-act in production Node.
    async act(a) {
      if (a.op === 'pair-create') {
        const [first, second] = await Promise.all([
          dispatchOne(a.first),
          dispatchOne(a.second),
        ]);
        return { pair: [first, second] };
      }
      return dispatchOne(a);
    },
    async snapshot() {
      const rows = async (principal) => ((await Ent.findAllFor(principal)) ?? [])
        .map((r) => ({ id: r.id, title: r.title, owner: r.owner, secret: r.secret ?? null }))
        .sort((x, y) => (x.id < y.id ? -1 : 1));
      return {
        alice: await rows(PRINCIPALS.alice),
        bob: await rows(PRINCIPALS.bob),
        outsider: await rows(OUTSIDER),
      };
    },
    async stop() {
      try { await app.shutdown(); } catch { /* already closed */ }
    },
  };
}
