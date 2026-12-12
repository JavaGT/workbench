// Registry behaviour of createLiveFanout after issue #68 retired fanout.emit:
// subscription bookkeeping stays here; DELIVERY (including the former
// emit-local semantics: __workbench stripping, annotated-text snapshot
// control, paced flush re-authorization) is pinned through the shared core
// in test/live-delivery-seam.test.mjs (envelope grammar) and
// test/ephemeral-delivery-pin.test.mjs (pace/revoke-at-flush). The emit-local
// burst snapshot-control coalescing is deleted with the loop: the core now
// emits one resync per operated event (pinned in the seam file).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createLiveFanout } from '../build/live-fanout.mjs';

function makeConn(id, principalId = id) {
  const messages = [];
  return {
    id,
    closed: false,
    principal: { type: 'user', id: principalId },
    send(message) { messages.push(message); },
    drain() { const out = [...messages]; messages.length = 0; return out; },
  };
}

test('live fanout stores subscriptions and removes them per connection', async () => {
  const fanout = createLiveFanout({ mayVerb: async () => true });
  const conn = makeConn('c1');

  fanout.addSubscription('Doc', 'd1', conn);
  fanout.addSubscription('Doc', 'd2', conn);

  assert.equal(fanout.subscriptionCount(conn), 2);
  assert.equal(fanout.hasSubscription(conn, 'Doc', 'd1'), true);

  fanout.removeSubscription('Doc', 'd1', conn);
  assert.equal(fanout.subscriptionCount(conn), 1);
  assert.equal(fanout.hasSubscription(conn, 'Doc', 'd1'), false);


  fanout.removeAll(conn);
  assert.equal(fanout.subscriptionCount(conn), 0);
  assert.equal(fanout.hasSubscription(conn, 'Doc', 'd2'), false);
});

test('live fanout close clears the registry', async () => {
  const fanout = createLiveFanout({ mayVerb: async () => true });
  const conn = makeConn('c1', 'alice');
  fanout.addSubscription('Doc', 'd1', conn, { cursor: true }, { window: 20, by: 'latest-wins' });
  assert.equal(fanout.subscriptionCount(conn), 1);
  fanout.close();
  assert.equal(fanout.subscriptionCount(conn), 0);
  assert.equal(fanout.hasSubscription(conn, 'Doc', 'd1'), false);
});
