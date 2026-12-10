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
