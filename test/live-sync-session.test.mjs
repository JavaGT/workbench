import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveChannel } from '../public/workbench-client.mjs';
import * as clientModule from '../public/workbench-client.mjs';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

class FakeSocket {
  constructor() {
    this.readyState = 0;
    this.sent = [];
    this.listeners = new Map();
    this.sendError = null;
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  emit(type, data = undefined) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(type === 'message' ? { data: JSON.stringify(data) } : {});
    }
  }

  open() {
    this.readyState = 1;
    this.emit('open');
  }

  send(message) {
    if (this.sendError) throw this.sendError;
    this.sent.push(JSON.parse(message));
  }

  close() {
    this.readyState = 3;
    this.emit('close');
  }
}

function harness(options = {}) {
  const sockets = [];
  const channel = new LiveChannel('ws://example.test', {
    socketFactory: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    backoffBase: 1,
    maxBackoff: 1,
    ...options,
  });
  return { channel, sockets };
}

test('lifecycle compatibility setters are not exposed', () => {
  const prototype = Object.getPrototypeOf(LiveChannel.prototype);
  for (const name of ['_state', '_generation', '_reconnectAttempt']) {
    assert.equal(Object.getOwnPropertyDescriptor(prototype, name)?.set, undefined, `${name} must be read-only`);
  }
});

test('LiveChannel normalizes the base URL to the /events socket URL', async () => {
  const cases = [
    ['ws://example.test', 'ws://example.test/events'],
    ['https://example.test/', 'wss://example.test/events'],
    ['http://example.test/base?x=1#frag', 'ws://example.test/base/events'],
    ['wss://example.test/base/', 'wss://example.test/base/events'],
  ];
  for (const [baseUrl, expected] of cases) {
    const urls = [];
    const channel = new LiveChannel(baseUrl, {
      socketFactory: (url) => {
        urls.push(url);
        return new FakeSocket();
      },
    });
    const pending = channel.subscribe('Doc', 'a', () => {});
    pending.catch(() => undefined);
    await tick();
    assert.deepEqual(urls, [expected], baseUrl);
    channel.close();
    await pending.catch(() => undefined);
  }
});

test('two concurrent subscriptions share one connection and send desired state once', async () => {
  const { channel, sockets } = harness();
  const first = channel.subscribe('Doc', 'a', () => {});
  const second = channel.subscribe('Doc', 'b', () => {});

  await tick();
  assert.equal(sockets.length, 1);
  sockets[0].open();
  await tick();
  assert.deepEqual(sockets[0].sent, [
    { type: 'subscribe', entity: 'Doc', id: 'a', requestId: 1 },
    { type: 'subscribe', entity: 'Doc', id: 'b', requestId: 2 },
  ]);

  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'a', currentSeq: 1 });
  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'b', currentSeq: 2 });
  assert.deepEqual(await first, { currentSeq: 1 });
  assert.deepEqual(await second, { currentSeq: 2 });
  channel.close();
});

test('post-ack activation failure removes the acknowledged subscription', async () => {
  const { channel, sockets } = harness();
  const ready = channel.subscribe('Doc', 'd1', () => {});
  await tick();
  sockets[0].open();
  await tick();
  const request = sockets[0].sent[0];
  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'd1', requestId: request.requestId, currentSeq: 0 });
  await ready;
  sockets[0].emit('message', {
    type: 'error', requestId: request.requestId,
    failure: { category: 'denied', message: 'Subscription failed.' },
  });
  const replacement = channel.subscribe('Doc', 'd1', () => {});
  await tick();
  const replacementRequest = sockets[0].sent[1];
  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'd1', requestId: replacementRequest.requestId, currentSeq: 0 });
  await replacement;
  channel.close();
});

test('a denied subscription rejects only its matching request and remains reusable', async () => {
  const { channel, sockets } = harness();
  const allowedEvents = [];
  const allowed = channel.subscribe('Doc', 'allowed', (event) => allowedEvents.push(event));
  const denied = channel.subscribe('Doc', 'denied', () => {});
  const deniedResult = assert.rejects(denied, /forbidden/i);

  await tick();
  sockets[0].open();
  await tick();

  const [allowedRequest, deniedRequest] = sockets[0].sent;
  assert.equal(typeof allowedRequest.requestId, 'number');
  assert.equal(typeof deniedRequest.requestId, 'number');
  assert.notEqual(allowedRequest.requestId, deniedRequest.requestId);

  sockets[0].emit('message', {
    type: 'error',
    requestId: deniedRequest.requestId,
    failure: { category: 'denied', message: 'Forbidden.' },
  });
  sockets[0].emit('message', {
    type: 'subscribed',
    requestId: allowedRequest.requestId,
    entity: 'Doc',
    id: 'allowed',
    currentSeq: 3,
  });

  await deniedResult;
  assert.deepEqual(await allowed, { currentSeq: 3 });

  sockets[0].emit('message', {
    type: 'event',
    entity: 'Doc',
    id: 'allowed',
    seq: 4,
    event: { type: 'Doc.updated', data: { title: 'still live' } },
  });
  assert.equal(allowedEvents.length, 1);

  const retry = channel.subscribe('Doc', 'denied', () => {});
  await tick();
  const retryRequest = sockets[0].sent.at(-1);
  assert.equal(retryRequest.entity, 'Doc');
  assert.equal(retryRequest.id, 'denied');
  assert.notEqual(retryRequest.requestId, deniedRequest.requestId);
  sockets[0].emit('message', {
    type: 'subscribed',
    requestId: retryRequest.requestId,
    entity: 'Doc',
    id: 'denied',
    currentSeq: 4,
  });
  assert.deepEqual(await retry, { currentSeq: 4 });
  channel.close();
});

test('a correlated failure rejects only its request with WorkbenchFailureError', async () => {
  const { channel, sockets } = harness();
  const allowed = channel.subscribe('Doc', 'allowed', () => {});
  const denied = channel.subscribe('Doc', 'denied', () => {});
  await tick();
  sockets[0].open();
  await tick();
  const [allowedRequest, deniedRequest] = sockets[0].sent;

  sockets[0].emit('message', {
    type: 'error',
    requestId: deniedRequest.requestId,
    failure: { category: 'denied', message: 'Forbidden.' },
  });
  await assert.rejects(denied, (error) => {
    assert.equal(error instanceof clientModule.WorkbenchFailureError, true);
    assert.deepEqual(error.failure, { category: 'denied', message: 'Forbidden.' });
    return true;
  });

  sockets[0].emit('message', {
    type: 'subscribed',
    requestId: allowedRequest.requestId,
    entity: 'Doc',
    id: 'allowed',
    currentSeq: 4,
  });
  assert.deepEqual(await allowed, { currentSeq: 4 });
  channel.close();
});

test('WorkbenchFailureError rejects a non-canonical failure', () => {
  assert.throws(
    () => new clientModule.WorkbenchFailureError({ message: 'not categorized' }),
    /WorkbenchFailure/,
  );
});

test('an uncorrelated error cannot reject unrelated pending subscriptions', async () => {
  const { channel, sockets } = harness();
  const first = channel.subscribe('Doc', 'a', () => {});
  const second = channel.subscribe('Doc', 'b', () => {});
  await tick();
  sockets[0].open();
  await tick();
  sockets[0].emit('message', {
    type: 'error',
    failure: { category: 'invalid-input', message: 'Malformed frame.' },
  });

  const [firstRequest, secondRequest] = sockets[0].sent;
  sockets[0].emit('message', {
    type: 'subscribed', requestId: firstRequest.requestId,
    entity: 'Doc', id: 'a', currentSeq: 1,
  });
  sockets[0].emit('message', {
    type: 'subscribed', requestId: secondRequest.requestId,
    entity: 'Doc', id: 'b', currentSeq: 2,
  });
  assert.deepEqual(await first, { currentSeq: 1 });
  assert.deepEqual(await second, { currentSeq: 2 });
  channel.close();
});

test('a malformed correlated error is ignored without leaking its text', async () => {
  const { channel, sockets } = harness();
  const pending = channel.subscribe('Doc', 'a', () => {});
  await tick();
  sockets[0].open();
  await tick();
  const request = sockets[0].sent[0];
  sockets[0].emit('message', {
    type: 'error', requestId: request.requestId, message: 'database password leaked',
  });
  sockets[0].emit('message', {
    type: 'subscribed', requestId: request.requestId,
    entity: 'Doc', id: 'a', currentSeq: 3,
  });
  assert.deepEqual(await pending, { currentSeq: 3 });
  channel.close();
});

test('a synchronously throwing socket factory rejects cleanly and leaves the subscription reusable', async () => {
  const sockets = [];
  let attempts = 0;
  const channel = new LiveChannel('ws://example.test', {
    socketFactory: () => {
      attempts += 1;
      if (attempts === 1) throw new Error('socket factory failed');
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    backoffBase: 1,
    maxBackoff: 1,
  });

  const first = channel.subscribe('Doc', 'a', () => {});
  await assert.rejects(first, /socket factory failed/);

  const retry = channel.subscribe('Doc', 'a', () => {});
  await tick();
  sockets[0].open();
  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'a', currentSeq: 1 });
  assert.deepEqual(await retry, { currentSeq: 1 });
  channel.close();
});

test('late messages and closes from a retired socket generation are ignored', async () => {
  const { channel, sockets } = harness();
  const events = [];
  const checkpoints = [];
  const ready = channel.subscribe('Doc', 'a', {
    onCheckpoint: ({ currentSeq }) => checkpoints.push(currentSeq),
  }, (event) => events.push(event));

  await tick();
  sockets[0].open();
  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'a', currentSeq: 1 });
  await ready;
  sockets[0].close();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(sockets.length, 2);
  sockets[1].open();
  await tick();
  sockets[1].emit('message', { type: 'subscribed', entity: 'Doc', id: 'a', currentSeq: 4 });

  sockets[0].emit('message', {
    type: 'event', entity: 'Doc', id: 'a', seq: 99, seqSpan: [99, 99],
    event: { type: 'Doc.updated', data: { title: 'stale' } },
  });
  sockets[0].emit('close');
  await new Promise((resolve) => setTimeout(resolve, 5));

  assert.deepEqual(checkpoints, [1, 4]);
  assert.deepEqual(events, []);
  assert.equal(sockets.length, 2);
  channel.close();
});

test('close while connecting rejects pending subscription and prevents reconnect', async () => {
  const { channel, sockets } = harness();
  const pending = channel.subscribe('Doc', 'a', () => {});
  await tick();
  assert.equal(sockets.length, 1);

  const rejected = assert.rejects(pending, /closed/i);
  channel.close();
  await rejected;
  sockets[0].open();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(sockets.length, 1);
});

test('unsubscribe while offline is absent from reconnect reconciliation', async () => {
  const { channel, sockets } = harness();
  const pending = channel.subscribe('Doc', 'a', () => {});
  await tick();
  sockets[0].open();
  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'a', currentSeq: 1 });
  await pending;

  sockets[0].close();
  await channel.unsubscribe('Doc', 'a');
  await new Promise((resolve) => setTimeout(resolve, 5));
  if (sockets[1]) {
    sockets[1].open();
    await tick();
    assert.deepEqual(sockets[1].sent, []);
  }
  channel.close();
});

test('send failure retires the generation and replays desired state exactly once', async () => {
  const { channel, sockets } = harness();
  const pending = channel.subscribe('Doc', 'a', () => {});
  await tick();
  sockets[0].sendError = new Error('write failed');
  sockets[0].open();
  await new Promise((resolve) => setTimeout(resolve, 5));

  assert.equal(sockets.length, 2);
  sockets[1].open();
  await tick();
  assert.deepEqual(sockets[1].sent, [{ type: 'subscribe', entity: 'Doc', id: 'a', requestId: 3 }]);
  sockets[1].emit('message', { type: 'subscribed', entity: 'Doc', id: 'a', currentSeq: 2 });
  assert.deepEqual(await pending, { currentSeq: 2 });
  channel.close();
});

test('the same subscription cannot be recreated until unsubscribe is acknowledged', async () => {
  const { channel, sockets } = harness();
  const initial = channel.subscribe('Doc', 'a', () => {});
  await tick();
  sockets[0].open();
  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'a', currentSeq: 1 });
  await initial;

  const removing = channel.unsubscribe('Doc', 'a');
  assert.throws(
    () => channel.subscribe('Doc', 'a', () => {}),
    /unsubscribe.*pending/i,
  );

  sockets[0].emit('message', { type: 'unsubscribed', entity: 'Doc', id: 'a' });
  await removing;

  const replacement = channel.subscribe('Doc', 'a', () => {});
  await tick();
  sockets[0].emit('message', { type: 'subscribed', entity: 'Doc', id: 'a', currentSeq: 2 });
  assert.deepEqual(await replacement, { currentSeq: 2 });
  channel.close();
});

test('closed lifecycle stays permanently disconnected and ignores stale socket open/close/error events', async () => {
  const statuses = [];
  const { channel, sockets } = harness();
  channel.onConnectionChange((status) => statuses.push(status));

  const pending = channel.subscribe('Doc', 'a', () => {});
  const rejected = assert.rejects(pending, /closed/i);
  await tick();
  assert.equal(sockets.length, 1);

  channel.close();
  await rejected;
  assert.equal(channel.status, 'disconnected');

  // Stale socket events arriving after terminal close must be ignored cleanly
  sockets[0].emit('open');
  sockets[0].emit('error');
  sockets[0].emit('close');
  await new Promise((resolve) => setTimeout(resolve, 15));

  assert.equal(channel.status, 'disconnected');
  assert.equal(sockets.length, 1);
  assert.deepEqual(statuses, ['connecting', 'disconnected']);
});

test('lifecycle reducer keeps generation guards and reconnect counts', () => {
  const { channel } = harness();
  const send = (event) => channel._lifecycle.send(event);

  assert.equal(channel._state, 'idle');
  assert.equal(channel._generation, 0);
  assert.equal(channel._reconnectAttempt, 0);
  assert.equal(channel._closed, false);

  send({ type: 'CONNECT' });
  assert.equal(channel._state, 'connecting');
  assert.equal(channel._generation, 1);

  // Stale-generation socket events never move the current generation.
  send({ type: 'OPENED', generation: 0 });
  assert.equal(channel._state, 'connecting');
  send({ type: 'CONNECT_FAILED', generation: 99 });
  assert.equal(channel._state, 'connecting');

  send({ type: 'OPENED', generation: 1 });
  assert.equal(channel._state, 'online');
  assert.equal(channel._reconnectAttempt, 0);

  send({ type: 'SOCKET_RETIRED', generation: 0 });
  assert.equal(channel._state, 'online');
  assert.equal(channel._generation, 1);
  send({ type: 'SOCKET_RETIRED', generation: 1 });
  assert.equal(channel._state, 'backoff');
  assert.equal(channel._generation, 2);

  send({ type: 'SCHEDULE_RECONNECT' });
  send({ type: 'SCHEDULE_RECONNECT' });
  assert.equal(channel._reconnectAttempt, 2);

  send({ type: 'CONNECT' });
  assert.equal(channel._state, 'connecting');
  assert.equal(channel._generation, 3);
  send({ type: 'CONNECT_FAILED', generation: 3 });
  assert.equal(channel._state, 'idle');
  // A failed connect returns to idle without clearing the attempt count.
  assert.equal(channel._reconnectAttempt, 2);
  send({ type: 'SCHEDULE_RECONNECT' });
  assert.equal(channel._reconnectAttempt, 3);

  send({ type: 'CONNECT' });
  send({ type: 'OPENED', generation: 4 });
  assert.equal(channel._reconnectAttempt, 0);
  assert.equal(channel._state, 'online');

  send({ type: 'BEGIN_CLOSE' });
  assert.equal(channel._state, 'closing');
  assert.equal(channel._generation, 5);
  assert.equal(channel._reconnectAttempt, 0);
  assert.equal(channel._closed, true);
});

test('lifecycle reducer is deterministic, keeps prior snapshots intact, and close is terminal', () => {
  const first = harness().channel;
  const second = harness().channel;
  const initialSnapshot = first._lifecycle.getSnapshot();
  const events = [
    { type: 'CONNECT' },
    { type: 'OPENED', generation: 1 },
    { type: 'SOCKET_RETIRED', generation: 1 },
    { type: 'SCHEDULE_RECONNECT' },
    { type: 'CONNECT' },
    { type: 'OPENED', generation: 3 },
  ];
  for (const event of events) {
    first._lifecycle.send(event);
    second._lifecycle.send(event);
  }
  assert.deepEqual(first._lifecycle.getSnapshot(), second._lifecycle.getSnapshot());
  assert.deepEqual(first._lifecycle.getSnapshot(), {
    value: 'online',
    context: { generation: 3, reconnectAttempt: 0 },
  });
  // Earlier snapshots are values, not views the reducer mutates in place.
  assert.deepEqual(initialSnapshot, {
    value: 'idle',
    context: { generation: 0, reconnectAttempt: 0 },
  });

  // Unhandled and unknown events leave the snapshot itself untouched.
  const onlineSnapshot = first._lifecycle.getSnapshot();
  first._lifecycle.send({ type: 'OPENED', generation: 3 });
  first._lifecycle.send({ type: 'NO_SUCH_EVENT' });
  assert.equal(first._lifecycle.getSnapshot(), onlineSnapshot);

  first._lifecycle.send({ type: 'BEGIN_CLOSE' });
  assert.equal(first._state, 'closing');
  assert.equal(first._generation, 4);
  first._lifecycle.send({ type: 'CONNECT' });
  first._lifecycle.send({ type: 'SCHEDULE_RECONNECT' });
  assert.equal(first._state, 'closing');
  assert.equal(first._generation, 4);
  assert.equal(first._reconnectAttempt, 0);

  first._lifecycle.send({ type: 'FINISH_CLOSE' });
  assert.equal(first._state, 'closed');
  assert.equal(first._closed, true);
  const closedSnapshot = first._lifecycle.getSnapshot();
  first._lifecycle.send({ type: 'CONNECT' });
  first._lifecycle.send({ type: 'CLEAR_RECONNECT' });
  assert.equal(first._lifecycle.getSnapshot(), closedSnapshot);

  // A stopped lifecycle (the close() path) ignores later sends.
  const stopped = harness().channel;
  stopped.close();
  assert.equal(stopped._state, 'closed');
  const stoppedSnapshot = stopped._lifecycle.getSnapshot();
  stopped._lifecycle.send({ type: 'BEGIN_CLOSE' });
  assert.equal(stopped._lifecycle.getSnapshot(), stoppedSnapshot);
  assert.equal(stopped.status, 'disconnected');
});
