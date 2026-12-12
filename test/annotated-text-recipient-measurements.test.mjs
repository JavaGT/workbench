import assert from 'node:assert/strict';
import test from 'node:test';
import { projectMeasurementsForRecipient } from '../build/annotated-text-recipient-measurements.mjs';

const redactions = [{ visibleStart: 0, placeholder: '[Private]' }];
const fail = (message) => { throw new Error(message); };
const configs = { words: { kind: 'measurement', measurementName: 'words', extension: 'x', formatVersion: 1, queries: [] } };

function project({ measurements, hook, hookCalls = [], measurementConfigs = configs }) {
  return projectMeasurementsForRecipient({
    measurements,
    measurementConfigs,
    resolveExtension: () => (hook === null ? null : {
      projectForRecipient: (input) => { hookCalls.push(input); return hook(input); },
    }),
    text: 'visible',
    redactions,
    fail,
  });
}

const canonical = (ids) => ids.map((id) => ({ id, family: 'words', formatVersion: 1, payload: { token: 'SECRET-hidden' } }));

test('constant collection hook controls IDs and count; canonical secret IDs and hidden-dependent count never leak', () => {
  const constantHook = () => [{ id: 'safe-aggregate', family: 'words', formatVersion: 1, payload: { visibleChars: 7 } }];
  const one = project({ measurements: canonical(['SECRET-alpha']), hook: constantHook });
  const three = project({ measurements: canonical(['SECRET-alpha', 'SECRET-beta', 'SECRET-gamma-longer']), hook: constantHook });
  assert.deepEqual(one, [{ id: 'safe-aggregate', family: 'words', formatVersion: 1, payload: { visibleChars: 7 } }]);
  assert.deepEqual(three, one);
  const serialized = JSON.stringify(three);
  assert.equal(serialized.includes('SECRET'), false);
  assert.equal(serialized.includes('alpha'), false);
  assert.equal(serialized.includes('beta'), false);
});

test('hook receives canonical measurements as a trusted boundary and is invoked once per family', () => {
  const hookCalls = [];
  const measurements = canonical(['m-1', 'm-2']);
  project({
    measurements,
    hook: (input) => {
      assert.equal(input.version, 1);
      assert.equal(input.family, 'words');
      assert.equal(input.text, 'visible');
      assert.deepEqual(input.redactions, redactions);
      // Documented contract: canonical payloads (hidden text included) reach
      // the trusted server-side hook; only its returned records disclose.
      assert.deepEqual(input.measurements.map((m) => m.payload), [{ token: 'SECRET-hidden' }, { token: 'SECRET-hidden' }]);
      return [];
    },
    hookCalls,
  });
  assert.equal(hookCalls.length, 1);
});

test('hook returning undefined, empty list, or missing hook withholds the collection', () => {
  assert.deepEqual(project({ measurements: canonical(['m-1']), hook: () => undefined }), []);
  assert.deepEqual(project({ measurements: canonical(['m-1']), hook: () => [] }), []);
  assert.deepEqual(project({ measurements: canonical(['m-1']), hook: null }), []);
});

test('hook must return recipient records: non-array, wrong family, duplicate or empty IDs, bad formatVersion, and extra keys fail closed', () => {
  const record = (overrides = {}) => ({ id: 'safe-1', family: 'words', formatVersion: 1, payload: {}, ...overrides });
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => ({ visibleChars: 7 }) }), /must return recipient records or undefined/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => [record({ family: 'other' })] }), /invalid recipient record/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => [record({ id: '' })] }), /invalid recipient record/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => [record({ formatVersion: 0 })] }), /invalid recipient record/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => [record({ extra: true })] }), /invalid recipient record/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => [record(), record()] }), /duplicate id/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => { throw new Error('boom'); } }), /recipient projection failed/);
});

test('recipient record payloads must be strict JSON: function, symbol, non-finite, and nested undefined are rejected', () => {
  const withPayload = (payload) => () => [{ id: 'safe-1', family: 'words', formatVersion: 1, payload }];
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(() => {}) }), /not strict JSON data/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(Symbol('secret')) }), /not strict JSON data/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(Number.NaN) }), /not strict JSON data/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload({ nested: { missing: undefined } }) }), /not strict JSON data/);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload({ fn: () => {} }) }), /not strict JSON data/);
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(cyclic) }), /not strict JSON data/);
  assert.deepEqual(project({ measurements: canonical(['m-1']), hook: withPayload({ visibleChars: 7, tags: ['a', null, true, 1.5] }) }), [
    { id: 'safe-1', family: 'words', formatVersion: 1, payload: { visibleChars: 7, tags: ['a', null, true, 1.5] } },
  ]);
});

test('families are projected independently: a no-hook family is withheld while a hooked family discloses its returned records', () => {
  const measurements = [
    ...canonical(['SECRET-words']),
    { id: 'SECRET-safe', family: 'safeWords', formatVersion: 1, payload: { token: 'SECRET-hidden' } },
  ];
  const projected = projectMeasurementsForRecipient({
    measurements,
    measurementConfigs: {
      words: configs.words,
      safeWords: { kind: 'measurement', measurementName: 'safeWords', extension: 'y', formatVersion: 1, queries: [] },
    },
    resolveExtension: (config) => (config?.measurementName === 'safeWords'
      ? { projectForRecipient: (input) => [{ id: 'safe-words-aggregate', family: input.family, formatVersion: 1, payload: { visibleChars: input.text.length } }] }
      : null),
    text: 'visible',
    redactions,
    fail,
  });
  assert.deepEqual(projected, [{ id: 'safe-words-aggregate', family: 'safeWords', formatVersion: 1, payload: { visibleChars: 7 } }]);
  assert.equal(JSON.stringify(projected).includes('SECRET'), false);
});

test('fully-visible recipients never invoke the hook and keep original measurements', () => {
  let invoked = false;
  const measurement = { id: 'm-1', family: 'words', formatVersion: 1, payload: { token: 'canonical' } };
  const projected = projectMeasurementsForRecipient({
    measurements: [measurement],
    measurementConfigs: {},
    resolveExtension: () => ({ projectForRecipient: () => { invoked = true; return []; } }),
    text: 'visible',
    redactions: [],
    fail,
  });
  assert.equal(invoked, false);
  assert.deepEqual(projected, [measurement]);
});
