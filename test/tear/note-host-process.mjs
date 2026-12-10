// Node-engine host process for Tear: serves the note-commit model test
// (same invariants as note-commit-node.system.ts) over Tear's host protocol
// from a plain Node.js process started with `tear test --host`.
//
// Why this exists: the js() Node-engine DST host rejects node:sqlite's
// native load as unhooked traffic, so it cannot drive a real Workbench app.
// This process has no DST hooks — dispatch interleaves exactly as it does
// in production Node, which is the timing the duplicate-id race lives in.
// Pair actions fire two dispatches in the same tick inside the app.

import { assert, choice, host, serveTests } from '@anomaly/tear/host';
import { test } from '@anomaly/tear/mbt';

import { startNoteApp } from './note-app.mjs';

const notesHost = host({
  open: () => startNoteApp(),
  act: (app, action) => app.act(action),
  observe: (app) => app.snapshot(),
  close: (app) => app.stop(),
  round: (app, actions) => Promise.all(actions.map((a) => app.act(a))),
});

const base = (who, id, owner) => ({
  op: 'create',
  who,
  id,
  owner: owner ?? who,
  actionId: `intent:create:${who}:${id}:${owner ?? who}`,
});

const noteTest = test({
  id: 'note-commit-nodehost',
  description: 'real app in a plain Node host process: singles, rounds, and same-tick create pairs',
  maxSteps: 12,
  concurrency: 2,
  hosts: { notes: notesHost },
  state: () => ({ seen: {}, pendingDedup: [], applied: {} }),
  choices() {
    const update = (who, id) => ({ op: 'update', who, id, actionId: `intent:update:${who}:${id}` });
    const remove = (who, id) => ({ op: 'remove', who, id, actionId: `intent:remove:${who}:${id}` });
    const pair = (id) => ({
      op: 'pair-create',
      first: { ...base('alice', id), actionId: `pair:a:${id}` },
      second: { ...base('bob', id), actionId: `pair:b:${id}` },
    });
    const pairSameUser = (id) => ({
      op: 'pair-create',
      first: { ...base('alice', id), actionId: `pair:a1:${id}` },
      second: { ...base('alice', id, 'alice'), actionId: `pair:a2:${id}` },
    });
    return [
      choice(base('alice', 'n1'), 3),
      choice(base('bob', 'n2'), 2),
      choice(base('bob', 'n1'), 2),
      choice(base('bob', 'n3', 'alice'), 1),
      choice(pair('n1'), 3),
      choice(pair('n2'), 2),
      choice(pairSameUser('n1'), 2),
      choice(update('alice', 'n1'), 2),
      choice(update('bob', 'n1'), 2),
      choice(remove('alice', 'n1'), 1),
      choice(remove('bob', 'n1'), 1),
      choice(remove('bob', 'n2'), 1),
    ];
  },
  act(w, a) {
    w.hosts.notes.send(a);
  },
  reply(w, sent, reply) {
    const a = sent.action;
    const record = (actionId, r) => {
      assert(
        r.failure === null || r.failure === 'denied' || r.failure === 'conflict',
        'no-internal-failure',
        `${a.op} (${actionId}) answered failure=${r.failure}`,
      );
      if (r.deduped) {
        w.state.pendingDedup.push({ actionId, reply: { ...r, deduped: false } });
      } else if (r.ok) {
        w.state.seen[actionId] = r;
        w.state.applied[actionId] = (w.state.applied[actionId] ?? 0) + 1;
      }
    };
    if (a.op === 'pair-create') {
      const pair = reply.pair;
      assert(Array.isArray(pair) && pair.length === 2, 'pair-reply-shape', JSON.stringify(reply).slice(0, 200));
      assert(pair.filter((r) => r.ok && !r.deduped).length <= 1, 'pair-at-most-one-applied', JSON.stringify(pair));
      record(a.first.actionId, pair[0]);
      record(a.second.actionId, pair[1]);
    } else {
      record(a.actionId, reply);
    }
  },
  check(w) {
    const snap = w.snapshots.notes;
    assert(snap.outsider.length === 0, 'outsider-sees-nothing', JSON.stringify(snap.outsider));
    assert(
      snap.alice.every((row) => row.owner === 'alice' && row.secret !== null),
      'no-cross-tenant-rows-alice',
      `alice sees ${JSON.stringify(snap.alice)}`,
    );
    assert(
      snap.bob.every((row) => row.owner === 'bob' && row.secret !== null),
      'no-cross-tenant-rows-bob',
      `bob sees ${JSON.stringify(snap.bob)}`,
    );
    for (const pending of w.state.pendingDedup) {
      assert(
        JSON.stringify(w.state.seen[pending.actionId]) === JSON.stringify(pending.reply),
        'dedup-replays-original',
        `${pending.actionId} replayed differently`,
      );
    }
    for (const [actionId, count] of Object.entries(w.state.applied)) {
      assert(count <= 1, 'action-applied-once', `${actionId} applied ${count} times`);
    }
  },
});

await serveTests([noteTest]);
