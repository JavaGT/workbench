import assert from 'node:assert/strict';
import test from 'node:test';
import { projectMeasurementsForRecipient } from '../build/annotated-text-recipient-measurements.mjs';

const redactions = [{ visibleStart: 0, placeholder: '[Private]' }];

function projectWith(result, { hookCalls = [] } = {}) {
  const measurements = [{ id: 'm-1', family: 'words', formatVersion: 1, payload: { token: 'canonical' } }];
  const fail = (message) => { throw new Error(message); };
  return projectMeasurementsForRecipient({
    measurements,
    measurementConfigs: { words: { kind: 'measurement', measurementName: 'words', extension: 'x', formatVersion: 1, queries: [] } },
    resolveExtension: () => ({
      projectForRecipient: (input) => { hookCalls.push(input); return result; },
    }),
    text: 'visible',
    redactions,
    fail,
  });
}

test('recipient hook result must be strict JSON: function, symbol, non-finite, and nested undefined are rejected', () => {
  assert.throws(() => projectWith(() => {}), /not strict JSON data/);
  assert.throws(() => projectWith(Symbol('secret')), /not strict JSON data/);
  assert.throws(() => projectWith(Number.NaN), /not strict JSON data/);
  assert.throws(() => projectWith(Number.POSITIVE_INFINITY), /not strict JSON data/);
  assert.throws(() => projectWith({ count: Number.NEGATIVE_INFINITY }), /not strict JSON data/);
  assert.throws(() => projectWith({ nested: { missing: undefined } }), /not strict JSON data/);
  assert.throws(() => projectWith({ fn: () => {} }), /not strict JSON data/);
  assert.throws(() => projectWith([undefined]), /not strict JSON data/);
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => projectWith(cyclic), /not strict JSON data/);
});

test('recipient hook valid aggregate passes and top-level undefined withholds', () => {
  assert.deepEqual(projectWith({ visibleChars: 7, tags: ['a', null, true, 1.5] }), [
    { id: 'm-1', family: 'words', formatVersion: 1, payload: { visibleChars: 7, tags: ['a', null, true, 1.5] } },
  ]);
  assert.deepEqual(projectWith(undefined), []);
});

test('fully-visible recipients never invoke the hook and keep original measurements', () => {
  let invoked = false;
  const measurement = { id: 'm-1', family: 'words', formatVersion: 1, payload: { token: 'canonical' } };
  const projected = projectMeasurementsForRecipient({
    measurements: [measurement],
    measurementConfigs: {},
    resolveExtension: () => ({ projectForRecipient: () => { invoked = true; return {}; } }),
    text: 'visible',
    redactions: [],
    fail: (message) => { throw new Error(message); },
  });
  assert.equal(invoked, false);
  assert.deepEqual(projected, [measurement]);
});
