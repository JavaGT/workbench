// Subscription-registry behaviour of createLiveFanout. Delivery semantics
// that used to be pinned here through fanout.emit moved with issue #68:
//   - denied subscriber keeps registration (emit-local) -> core revokes and
//     removes the subscription on re-auth denial (seam R1b);
//   - removed-row notification skipping re-auth (emit-local) -> core terminal
//     removal after the authorization row is deleted (core tests);
//   - fan-out to authorized subscribers / emit skip branches -> the one core
//     delivery path (live-delivery-seam + live-delivery-core suites).
// The emit-local "skip but stay registered" behaviour is deleted with the
// loop, not migrated: a revoked reader's feed now ends (fail-closed), which
// is the core's already-pinned contract.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createLiveFanout } from '../build/live-fanout.mjs';

function makeStubConn(id, principalId) {
  const messages = [];
  const conn = {
    id,
    principal: { id: principalId },
    closed: false,
    send(data) { messages.push(data); },
    drainMessages() { const m = [...messages]; messages.length = 0; return m; },
    close() { this.closed = true; },
  };
  return conn;
}

test('a connection can subscribe to an entity row', () => {
  const fanout = createLiveFanout();
  const conn = makeStubConn('c1', 'u1');

  fanout.addSubscription('Doc', 'doc-1', conn);
  assert.equal(fanout.subscriptionCount(conn), 1);
  assert.ok(fanout.hasSubscription(conn, 'Doc', 'doc-1'));
  assert.ok(!fanout.hasSubscription(conn, 'Doc', 'doc-2'));
});

test('multiple connections can subscribe to the same row', () => {
  const fanout = createLiveFanout();
  const c1 = makeStubConn('c1', 'u1');
  const c2 = makeStubConn('c2', 'u2');

  fanout.addSubscription('Doc', 'doc-1', c1);
  fanout.addSubscription('Doc', 'doc-1', c2);

  assert.equal(fanout.subscriptionCount(c1), 1);
  assert.equal(fanout.subscriptionCount(c2), 1);
});

test('a connection can unsubscribe from a row', () => {
  const fanout = createLiveFanout();
  const c1 = makeStubConn('c1', 'u1');
  const c2 = makeStubConn('c2', 'u2');

  fanout.addSubscription('Doc', 'doc-1', c1);
  fanout.addSubscription('Doc', 'doc-1', c2);
  fanout.removeSubscription('Doc', 'doc-1', c1);

  assert.ok(!fanout.hasSubscription(c1, 'Doc', 'doc-1'));
  assert.ok(fanout.hasSubscription(c2, 'Doc', 'doc-1'));
});

test('removeAll cleans every subscription for that connection', () => {
  const fanout = createLiveFanout();
  const c1 = makeStubConn('c1', 'u1');
  const c2 = makeStubConn('c2', 'u2');

  fanout.addSubscription('Doc', 'doc-1', c1);
  fanout.addSubscription('Doc', 'doc-2', c1);
  fanout.addSubscription('Doc', 'doc-1', c2);
  fanout.removeAll(c1);

  assert.ok(!fanout.hasSubscription(c1, 'Doc', 'doc-1'));
  assert.ok(!fanout.hasSubscription(c1, 'Doc', 'doc-2'));
  assert.ok(fanout.hasSubscription(c2, 'Doc', 'doc-1'));
});

test('removeAll on close cleans the connection', () => {
  const fanout = createLiveFanout();
  const c1 = makeStubConn('c1', 'u1');
  fanout.addSubscription('Doc', 'doc-1', c1);
  fanout.addSubscription('Note', 'n-1', c1);

  fanout.removeAll(c1);
  assert.ok(!fanout.hasSubscription(c1, 'Doc', 'doc-1'));
  assert.ok(!fanout.hasSubscription(c1, 'Note', 'n-1'));
});

test('fanout.close() clears all state', () => {
  const fanout = createLiveFanout();
  const c1 = makeStubConn('c1', 'u1');
  fanout.addSubscription('Doc', 'doc-1', c1);

  fanout.close();
  assert.equal(fanout.subscriptionCount(c1), 0);
});

test('closed connection is excluded from caret recipients', async () => {
  const fanout = createLiveFanout({ mayVerb: async () => true });
  const c1 = makeStubConn('c1', 'u1');
  const c2 = makeStubConn('c2', 'u2');
  fanout.addSubscription('Doc:d1', c1, null, null, { carets: ['body'] });
  fanout.addSubscription('Doc:d1', c2, null, null, { carets: ['body'] });
  c1.close();
  assert.deepEqual(fanout.recipients('Doc:d1', 'body').map(([conn]) => conn.id), ['c2']);
});

