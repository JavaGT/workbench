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

test('strict JSON arrays must be ordinary dense arrays: holes, extra keys, custom prototypes, and own toJSON are rejected', () => {
  const withPayload = (payload) => () => [{ id: 'safe-1', family: 'words', formatVersion: 1, payload }];
  const sparse = [];
  sparse[2] = 'x';
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload({ items: sparse }) }), /not strict JSON data/);
  const extraString = [1, 2];
  extraString.extra = 'x';
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(extraString) }), /not strict JSON data/);
  const extraSymbol = [1, 2];
  extraSymbol[Symbol('secret')] = 'x';
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(extraSymbol) }), /not strict JSON data/);
  const withToJSON = [1, 2];
  withToJSON.toJSON = () => ({ visibleChars: 999 });
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(withToJSON) }), /not strict JSON data/);
  class CustomArray extends Array {}
  const customPrototype = new CustomArray(1, 2);
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(customPrototype) }), /not strict JSON data/);
  const nonEnumerable = [1, 2];
  Object.defineProperty(nonEnumerable, '1', { value: 2, enumerable: false, writable: true, configurable: true });
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(nonEnumerable) }), /not strict JSON data/);
});

test('strict JSON array and object accessors are rejected without invoking getters', () => {
  const withPayload = (payload) => () => [{ id: 'safe-1', family: 'words', formatVersion: 1, payload }];
  let indexCalls = 0;
  const indexedGetter = ['a', 'b'];
  Object.defineProperty(indexedGetter, '1', {
    enumerable: true,
    configurable: true,
    get() { indexCalls += 1; return 'SECRET'; },
  });
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(indexedGetter) }), /not strict JSON data/);
  assert.equal(indexCalls, 0);
  let toJSONCalls = 0;
  const accessorToJSON = [1, 2];
  Object.defineProperty(accessorToJSON, 'toJSON', {
    enumerable: true,
    configurable: true,
    get() { toJSONCalls += 1; return () => ({}); },
  });
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload(accessorToJSON) }), /not strict JSON data/);
  assert.equal(toJSONCalls, 0);
  let objectCalls = 0;
  const accessorObject = {};
  Object.defineProperty(accessorObject, 'nested', {
    enumerable: true,
    configurable: true,
    get() { objectCalls += 1; return 'SECRET'; },
  });
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: withPayload({ wrapped: accessorObject }) }), /not strict JSON data/);
  assert.equal(objectCalls, 0);
});

test('valid nested arrays are returned as a validated copy that serializes byte-identically and never re-reads the original', () => {
  const payload = { items: [1, [2, 3], { tags: ['a', null, true] }], empty: [], nestedEmpty: [[]] };
  const projected = project({ measurements: canonical(['m-1']), hook: () => [{ id: 'safe-1', family: 'words', formatVersion: 1, payload }] });
  const copy = projected[0].payload;
  assert.equal(JSON.stringify(copy), '{"items":[1,[2,3],{"tags":["a",null,true]}],"empty":[],"nestedEmpty":[[]]}');
  assert.equal(JSON.stringify(copy), JSON.stringify({ items: [1, [2, 3], { tags: ['a', null, true] }], empty: [], nestedEmpty: [[]] }));
  assert.notEqual(copy, payload);
  assert.notEqual(copy.items, payload.items);
  assert.notEqual(copy.items[1], payload.items[1]);
  assert.notEqual(copy.items[2], payload.items[2]);
  payload.items.push(99);
  payload.items[2].tags.push('SECRET');
  assert.equal(JSON.stringify(copy), '{"items":[1,[2,3],{"tags":["a",null,true]}],"empty":[],"nestedEmpty":[[]]}');
});

test('strict JSON copies keep __proto__ as data and preserve null-prototype objects', () => {
  const withPayload = (payload) => () => [{ id: 'safe-1', family: 'words', formatVersion: 1, payload }];
  const protoKeyed = JSON.parse('{"__proto__":1,"a":2}');
  const projected = project({ measurements: canonical(['m-1']), hook: withPayload(protoKeyed) });
  assert.equal(JSON.stringify(projected[0].payload), '{"__proto__":1,"a":2}');
  assert.equal(Object.getPrototypeOf(projected[0].payload), Object.prototype);
  assert.equal(Object.hasOwn(projected[0].payload, '__proto__'), true);
  const nullPrototype = Object.create(null);
  nullPrototype.visibleChars = 7;
  const projectedNull = project({ measurements: canonical(['m-1']), hook: withPayload(nullPrototype) });
  assert.equal(JSON.stringify(projectedNull[0].payload), '{"visibleChars":7}');
  assert.equal(Object.getPrototypeOf(projectedNull[0].payload), null);
});

test('recipient record accessors are rejected without invoking getters, including changing and throwing getters', () => {
  const accessorRecord = (key, get) => {
    const record = { id: 'safe-1', family: 'words', formatVersion: 1, payload: { visibleChars: 7 } };
    Object.defineProperty(record, key, { enumerable: true, configurable: true, get });
    return record;
  };
  let payloadCalls = 0;
  assert.throws(
    () => project({ measurements: canonical(['m-1']), hook: () => [accessorRecord('payload', () => { payloadCalls += 1; return { visibleChars: 7 }; })] }),
    /invalid recipient record/,
  );
  assert.equal(payloadCalls, 0);
  let changingCalls = 0;
  assert.throws(
    () => project({
      measurements: canonical(['m-1']),
      hook: () => [accessorRecord('id', () => { changingCalls += 1; return changingCalls === 1 ? 'safe-1' : 'SECRET-id'; })],
    }),
    /invalid recipient record/,
  );
  assert.equal(changingCalls, 0);
  let throwingCalls = 0;
  let caught;
  try {
    project({
      measurements: canonical(['m-1']),
      hook: () => [accessorRecord('payload', () => { throwingCalls += 1; throw new Error('raw-boom'); })],
    });
  } catch (error) {
    caught = error;
  }
  assert.equal(throwingCalls, 0);
  assert.match(caught.message, /invalid recipient record/);
  assert.equal(caught.message.includes('raw-boom'), false);
});

test('recipient records must be plain records with exactly four enumerable data keys', () => {
  const base = () => ({ id: 'safe-1', family: 'words', formatVersion: 1, payload: {} });
  const withSymbol = base();
  withSymbol[Symbol('secret')] = 'x';
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => [withSymbol] }), /invalid recipient record/);
  const nonEnumerable = base();
  Object.defineProperty(nonEnumerable, 'id', { value: 'safe-1', enumerable: false, writable: true, configurable: true });
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => [nonEnumerable] }), /invalid recipient record/);
  const classInstance = new (class Record { constructor() { Object.assign(this, base()); } })();
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => [classInstance] }), /invalid recipient record/);
  const nullPrototype = Object.create(null);
  Object.assign(nullPrototype, base());
  assert.deepEqual(project({ measurements: canonical(['m-1']), hook: () => [nullPrototype] }), [
    { id: 'safe-1', family: 'words', formatVersion: 1, payload: {} },
  ]);
});

test('hook result list elements are read by descriptor, never through getters or iterators', () => {
  let calls = 0;
  const result = [{ id: 'safe-1', family: 'words', formatVersion: 1, payload: {} }];
  Object.defineProperty(result, '0', {
    enumerable: true,
    configurable: true,
    get() { calls += 1; return { id: 'safe-1', family: 'words', formatVersion: 1, payload: {} }; },
  });
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => result }), /invalid recipient record/);
  assert.equal(calls, 0);
  const sparseResult = [];
  sparseResult[1] = { id: 'safe-1', family: 'words', formatVersion: 1, payload: {} };
  assert.throws(() => project({ measurements: canonical(['m-1']), hook: () => sparseResult }), /invalid recipient record/);
});

test('revoked proxies returned by the hook fail closed through fail(), never as a raw TypeError, and no partial result escapes', () => {
  const revokedProxy = (target) => {
    const revocable = Proxy.revocable(target, {});
    revocable.revoke();
    return revocable.proxy;
  };
  const assertFailsClosed = (hook, pattern) => {
    let caught;
    try {
      project({ measurements: canonical(['m-1']), hook });
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof Error);
    assert.equal(caught instanceof TypeError, false);
    assert.match(caught.message, pattern);
  };
  assertFailsClosed(() => revokedProxy([]), /must return recipient records or undefined/);
  assertFailsClosed(() => [revokedProxy({})], /invalid recipient record/);
  assertFailsClosed(
    () => [{ id: 'safe-1', family: 'words', formatVersion: 1, payload: {} }, revokedProxy({})],
    /invalid recipient record/,
  );
  assertFailsClosed(
    () => [{ id: 'safe-1', family: 'words', formatVersion: 1, payload: { nested: revokedProxy({}) } }],
    /not strict JSON data/,
  );
  assertFailsClosed(
    () => [{ id: 'safe-1', family: 'words', formatVersion: 1, payload: { items: [revokedProxy([])] } }],
    /not strict JSON data/,
  );
});

test('recipient records are rebuilt from descriptor values read once, so later mutation of the hook record cannot change the projection', () => {
  const record = { id: 'safe-1', family: 'words', formatVersion: 1, payload: { visibleChars: 7 } };
  const projected = project({ measurements: canonical(['m-1']), hook: () => [record] });
  record.id = 'SECRET-id';
  record.payload.visibleChars = 999;
  assert.deepEqual(projected, [{ id: 'safe-1', family: 'words', formatVersion: 1, payload: { visibleChars: 7 } }]);
  assert.notEqual(projected[0], record);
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
