import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decideReplay, normalizeSeqSpan } from '../build/replay-decision.mjs';

test('normalizeSeqSpan treats a single seq as a one-wide span', () => {
  assert.deepEqual(normalizeSeqSpan(5), [5, 5]);
  assert.deepEqual(normalizeSeqSpan([3, 7]), [3, 7]);
});

test('decideReplay: next advances cursor to span hi', () => {
  assert.deepEqual(decideReplay(0, 1), { kind: 'next', cursor: 1 });
  assert.deepEqual(decideReplay(0, [1, 1]), { kind: 'next', cursor: 1 });
  assert.deepEqual(decideReplay(4, [5, 8]), { kind: 'next', cursor: 8 });
  // Overlapping span that covers expected still advances to hi
  assert.deepEqual(decideReplay(4, [3, 6]), { kind: 'next', cursor: 6 });
});

test('decideReplay: duplicate when span ends before expected', () => {
  assert.deepEqual(decideReplay(5, 3), { kind: 'duplicate' });
  assert.deepEqual(decideReplay(5, [1, 5]), { kind: 'duplicate' });
  assert.deepEqual(decideReplay(0, 0), { kind: 'duplicate' });
});

test('decideReplay: gap when span starts after expected', () => {
  assert.deepEqual(decideReplay(0, 2), { kind: 'gap' });
  assert.deepEqual(decideReplay(5, [7, 9]), { kind: 'gap' });
});

test('decideReplay: non-finite cursors coerce to 0 instead of freezing replay', () => {
  // Infinity previously made every finite event a duplicate forever; a
  // poisoned persisted cursor must recover through next/gap like cursor 0.
  for (const poisoned of [Infinity, -Infinity, NaN, undefined, null]) {
    assert.deepEqual(decideReplay(poisoned, 1), { kind: 'next', cursor: 1 });
    assert.deepEqual(decideReplay(poisoned, [1, 3]), { kind: 'next', cursor: 3 });
    assert.deepEqual(decideReplay(poisoned, 5), { kind: 'gap' });
    assert.deepEqual(decideReplay(poisoned, 0), { kind: 'duplicate' });
  }
});

test('createClient is span-aware via decideReplay (shared core)', async () => {
  const { createClient, event } = await import('../build/pipeline.mjs');
  const e = event('Note.created', (s, ev) => ({ ...s, ...ev.data }));
  const client = createClient({ events: [e] });
  client.bootstrap('Note:1', { id: '1' }, 0);

  assert.deepEqual(
    client.ingest({ type: 'Note.created', scope: 'Note:1', seq: 1, data: { title: 'a' } }),
    { applied: true },
  );
  assert.equal(client.cursor('Note:1'), 1);

  assert.deepEqual(
    client.ingest({
      type: 'Note.created',
      scope: 'Note:1',
      seq: 4,
      seqSpan: [2, 4],
      data: { title: 'b' },
    }),
    { applied: true },
  );
  assert.equal(client.cursor('Note:1'), 4);

  assert.deepEqual(
    client.ingest({ type: 'Note.created', scope: 'Note:1', seq: 3, data: {} }),
    { applied: false, duplicate: true },
  );
  assert.deepEqual(
    client.ingest({ type: 'Note.created', scope: 'Note:1', seq: 9, data: {} }),
    { applied: false, resync: true },
  );

  assert.deepEqual(decideReplay(1, [2, 4]), { kind: 'next', cursor: 4 });
  assert.deepEqual(normalizeSeqSpan(7), [7, 7]);
});
