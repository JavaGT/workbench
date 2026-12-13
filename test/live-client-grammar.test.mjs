// Client scope-envelope grammar: _subscriptionEnvelope must only mint the
// entity/id subscribe form for grammar-valid scope keys (src/scope-handle.ts
// rules: non-empty entity without '.' or ':', non-empty id). Malformed keys
// stay in raw scope form for the server to judge.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LiveSyncSession } from '../public/workbench-client-live-sync.mjs';
import '../public/workbench-client-live-sync-methods.mjs';

const session = Object.create(LiveSyncSession.prototype);
const envelopeFor = (key) => session._subscriptionEnvelope(key, {});

test('valid scope key mints entity/id subscribe envelope', () => {
  assert.deepEqual(envelopeFor('Doc:1'), { type: 'subscribe', entity: 'Doc', id: '1' });
  assert.deepEqual(envelopeFor('Doc:a:b'), { type: 'subscribe', entity: 'Doc', id: 'a:b' });
});

test('malformed scope keys stay in raw scope form', () => {
  assert.deepEqual(envelopeFor('Doc:'), { type: 'subscribe', scope: 'Doc:' });
  assert.deepEqual(envelopeFor('a.b:1'), { type: 'subscribe', scope: 'a.b:1' });
  assert.deepEqual(envelopeFor(':x'), { type: 'subscribe', scope: ':x' });
  assert.deepEqual(envelopeFor('NoColon'), { type: 'subscribe', scope: 'NoColon' });
});

test('subscribe() presets entity envelope only for grammar-valid parts', async () => {
  const { LiveChannel } = await import('../public/workbench-client.mjs');
  const makeChannel = () => {
    const channel = new LiveChannel('ws://127.0.0.1:1', { backoffBase: 1, maxBackoff: 1 });
    channel._socket = { readyState: 1, send() {}, close() {} };
    // Drive the real lifecycle transitions (compat setters were removed by
    // lane/lifecycle-setters-removal; subscribe() sends on the live socket).
    channel._lifecycle.send({ type: 'CONNECT' });
    channel._lifecycle.send({ type: 'OPENED', generation: channel._generation });
    return channel;
  };

  const valid = makeChannel();
  valid.subscribe('Doc', '1', () => {});
  assert.deepEqual(
    valid._subs.get('Doc:1').envelope,
    { type: 'subscribe', entity: 'Doc', id: '1' },
    'valid parts keep the entity/id envelope',
  );

  const dotted = makeChannel();
  dotted.subscribe('a.b', '1', () => {});
  assert.deepEqual(
    dotted._subs.get('a.b:1').envelope,
    { type: 'subscribe', scope: 'a.b:1' },
    'dotted entity falls back to raw scope form (server grammar authority)',
  );

  const emptyId = makeChannel();
  emptyId.subscribe('Doc', '', () => {});
  assert.deepEqual(
    emptyId._subs.get('Doc:').envelope,
    { type: 'subscribe', scope: 'Doc:' },
    'empty id falls back to raw scope form',
  );
});
