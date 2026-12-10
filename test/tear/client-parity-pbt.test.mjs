// Tear property test: the browser client's embedded replay decision must
// behave identically to the server copy for every generated input,
// including the exotic ones the fixed parity cases do not reach
// (fractional, negative, inverted, huge, and non-finite values).
//
// Agreement means: both return the same decision, or both throw the same
// message. The existing parity test (test/replay-decision-parity.test.mjs)
// pins fixed cases and the embed markers; this adds generated breadth.

import assert from 'node:assert/strict';
import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/node';

import { decideReplay as serverDecide, normalizeSeqSpan as serverNormalize } from '../../build/replay-decision.mjs';
import { decideReplay as clientDecide, normalizeSeqSpan as clientNormalize } from '../../public/workbench-client-core.mjs';

function outcome(fn) {
  try {
    return { decision: fn() };
  } catch (err) {
    return { error: String(err?.message ?? err) };
  }
}

const exoticNumber = gen.oneOf(
  gen.int({ min: -5, max: 20 }),
  gen.int({ min: 0, max: 20 }).map((n) => n + 0.5),
  gen.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0, 1e21),
);

propTest(
  'client and server replay decisions agree on every generated cursor and span',
  property(exoticNumber, exoticNumber, exoticNumber, (cursor, lo, hi) => {
    assert.deepEqual(outcome(() => clientDecide(cursor, [lo, hi])), outcome(() => serverDecide(cursor, [lo, hi])));
    assert.deepEqual(outcome(() => clientDecide(cursor, lo)), outcome(() => serverDecide(cursor, lo)));
    assert.deepEqual(outcome(() => clientNormalize([lo, hi])), outcome(() => serverNormalize([lo, hi])));
  }),
);
