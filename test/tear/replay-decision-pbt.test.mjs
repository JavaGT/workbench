// Tear property tests for the Replay decision grammar (Deliver loop).
//
// Invariants are the documented public contract (CONTEXT.md: "the pure
// duplicate / next / gap verdict from comparing an incoming seq span to a Seq
// cursor"; src/replay-decision.ts header): duplicate iff the span ends before
// the expected seq, gap iff it starts after it, otherwise next advancing the
// cursor to the span end. The fold property checks the client-facing promise:
// a complete 1..N stream with duplicates folded in order never gaps and ends
// at N, and every already-applied seq stays duplicate afterwards.

import assert from 'node:assert/strict';

import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/node';

import { decideReplay, normalizeSeqSpan } from '../../build/replay-decision.mjs';

propTest(
  'decideReplay classifies every integer cursor and span by the dup/next/gap contract',
  property(
    gen.int({ min: 0, max: 12 }),
    gen.int({ min: 0, max: 12 }),
    gen.int({ min: 0, max: 12 }),
    (cursor, lo, spanLo, cx) => {
      const hi = lo + spanLo; // small spans: lo is the start, spanLo the width-1
      const expected = cursor + 1;
      const decision = decideReplay(cursor, [lo, hi]);
      if (hi < expected) {
        assert.deepEqual(decision, { kind: 'duplicate' });
        cx.collect('duplicate');
      } else if (lo > expected) {
        assert.deepEqual(decision, { kind: 'gap' });
        cx.collect('gap');
      } else {
        assert.deepEqual(decision, { kind: 'next', cursor: hi });
        cx.collect('next');
        // Advancing must never move a healthy cursor backwards or sideways.
        assert.ok(hi >= expected, `next cursor ${hi} behind expected ${expected}`);
      }
      // Purity: the shared scratch span must never leak between calls.
      assert.deepEqual(decideReplay(cursor, [lo, hi]), decision);
    },
  ),
);

propTest(
  'decideReplay treats a bare seq as a one-wide span at every cursor',
  property(
    gen.int({ min: 0, max: 10 }),
    gen.int({ min: 0, max: 12 }),
    (cursor, seq) => {
      assert.deepEqual(decideReplay(cursor, seq), decideReplay(cursor, [seq, seq]));
      assert.deepEqual(normalizeSeqSpan(seq), [seq, seq]);
    },
  ),
);

propTest(
  'folding a complete stream with duplicates ends at N and never gaps',
  property(gen.int({ min: 1, max: 9 }), (n, cx) => {
    const stream = Array.from({ length: n }, (_, i) => i + 1);
      // Interleave immediate duplicates: the wire may deliver an event twice.
      const wire = [];
      for (const seq of stream) {
        wire.push(seq);
        if (seq % 2 === 0) wire.push(seq);
      }
      let cursor = 0;
      for (const seq of wire) {
        const decision = decideReplay(cursor, seq);
        assert.notEqual(decision.kind, 'gap', `gap at seq ${seq} with cursor ${cursor}`);
        if (decision.kind === 'next') cursor = decision.cursor;
      }
      assert.equal(cursor, stream[stream.length - 1]);
      // Once applied, every seq in the stream is a duplicate forever after.
      for (const seq of stream) {
        assert.deepEqual(decideReplay(cursor, seq), { kind: 'duplicate' });
      }
      // A span covering the whole stream in one delivery lands in one step.
      assert.deepEqual(decideReplay(0, [1, n]), { kind: 'next', cursor: n });
      cx.collect(`n=${stream.length}`);
    }),
);

propTest(
  'overlapping spans that cover the expected seq advance to their end, never backwards',
  property(
    gen.int({ min: 0, max: 10 }),
    gen.int({ min: 0, max: 8 }),
    gen.int({ min: 0, max: 8 }),
    (cursor, back, forward) => {
      const lo = Math.max(0, cursor + 1 - back);
      const hi = cursor + 1 + forward;
      const decision = decideReplay(cursor, [lo, hi]);
      assert.deepEqual(decision, { kind: 'next', cursor: hi });
      assert.deepEqual(decideReplay(hi, [lo, hi]), { kind: 'duplicate' });
    },
  ),
);

// Hunt (documented hazard hunt): non-finite span inputs must fail closed with
// the finite-number error, never a silent verdict. Cursor coercion for
// missing/NaN cursors is documented load-bearing behavior and is pinned by
// the parity test, so it is not re-litigated here.
propTest(
  'decideReplay rejects non-finite seq spans instead of guessing',
  property(
    gen.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    gen.constantFrom(Number.NaN, Number.POSITIVE_INFINITY),
    (badSeq, badSpanEnd) => {
      assert.throws(() => decideReplay(0, badSeq), /seq must be a finite number/);
      assert.throws(() => decideReplay(0, [1, badSpanEnd]), /seqSpan must be finite numbers/);
      assert.throws(() => normalizeSeqSpan(badSeq), /finite/);
    },
  ),
);
