// Tear property tests for the Scope handle and Event handle grammars
// (Commit/Deliver identity grammar; CONTEXT.md: Event handle derives the
// persisted event string, Scope handle derives the persisted scope string).
//
// Contracts under check, for every generated input:
// - Build then parse is the identity on the persisted string, and the parsed
//   handle agrees with the built handle field for field.
// - Malformed input fails closed in both directions: the constructors reject
//   exactly the segments the parsers reject, and tryParse never disagrees
//   with parseScopeKey about whether a key is valid.
// - lifecycleVerb follows the kind table (created/updated/removed map to
//   create/update/remove, native field events map to update, fieldSet and
//   foreign handles map to undefined).

import assert from 'node:assert/strict';

import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/node';

import {
  EventKind,
  created,
  fieldSet,
  isScopeHandle,
  lifecycleVerb,
  native,
  parseEventType,
  parseScopeKey,
  removed,
  scopeOf,
  tryParseScopeKey,
  updated,
} from '../../build/internal.mjs';

// Segments are built from a small alphabet that includes the separators, so
// collisions, empties, and near-miss shapes occur often.
const segChar = gen.constantFrom('a', 'b', 'X', '0', '_', '-', ':', '.', ' ', 'é');
const segment = gen.stringOf(segChar, { minLength: 0, maxLength: 6 });
const scopeEntity = segment.filter((s) => s.length > 0 && !s.includes('.') && !s.includes(':'));
const scopeId = segment.filter((s) => s.length > 0);

propTest(
  'scope handles round-trip for every generated entity and id',
  property(scopeEntity, scopeId, (entity, id) => {
    const handle = scopeOf(entity, id);
    assert.equal(handle.key, `${entity}:${id}`);
    assert.equal(String(handle), handle.key);
    assert.ok(Object.isFrozen(handle));
    assert.ok(isScopeHandle(handle));
    assert.deepEqual(parseScopeKey(handle.key), handle);
    assert.deepEqual(tryParseScopeKey(handle.key), handle);
  }),
);

propTest(
  'scopeOf rejects exactly the entities and ids the grammar forbids',
  property(segment, segment, (entity, id) => {
    const entityBad = entity.length === 0 || entity.includes('.') || entity.includes(':');
    const idBad = id.length === 0;
    if (entityBad || idBad) {
      assert.throws(() => scopeOf(entity, id));
    } else {
      assert.equal(scopeOf(entity, id).entity, entity);
    }
  }),
);

propTest(
  'tryParseScopeKey agrees with parseScopeKey on every generated key, valid or not',
  property(segment, segment, segChar, (left, right, joiner) => {
    const key = `${left}${joiner === '.' || joiner === ' ' ? ':' : joiner}${right}`;
    const parsed = tryParseScopeKey(key);
    if (parsed === null) {
      assert.throws(() => parseScopeKey(key));
    } else {
      assert.ok(isScopeHandle(parsed));
      assert.equal(parsed.key, key);
      assert.deepEqual(parseScopeKey(key), parsed);
      // The entity half of a parsed key obeys the constructor grammar.
      assert.ok(parsed.entity.length > 0 && !parsed.entity.includes('.') && !parsed.entity.includes(':'));
    }
    // Non-string keys fail closed through both doors.
    assert.equal(tryParseScopeKey(undefined), null);
    assert.throws(() => parseScopeKey(42));
  }),
);

const eventEntity = segment.filter((s) => s.length > 0 && !s.includes('.'));
const eventField = eventEntity;
const nativeName = gen.constantFrom('set', 'removed', 'moved', 'x', 'a:b', '');

propTest(
  'event handles round-trip through their persisted type string',
  property(eventEntity, eventField, nativeName, (entity, field, name) => {
    const lifecycle = [
      [created(entity), EventKind.created],
      [updated(entity), EventKind.updated],
      [removed(entity), EventKind.removed],
    ];
    for (const [handle, kind] of lifecycle) {
      const parsed = parseEventType(handle.type);
      assert.equal(parsed.type, handle.type);
      assert.equal(parsed.kind, kind);
      assert.equal(parsed.entity, entity);
      assert.deepEqual(parsed, handle);
    }
    if (name === '') {
      assert.throws(() => native(entity, field, name));
      assert.throws(() => parseEventType(`${entity}.${field}.`));
      return;
    }
    const setHandle = fieldSet(entity, field);
    assert.equal(setHandle.kind, EventKind.fieldSet);
    assert.deepEqual(parseEventType(setHandle.type), setHandle);
    const nativeHandle = native(entity, field, name);
    const parsedNative = parseEventType(nativeHandle.type);
    assert.deepEqual(parsedNative, nativeHandle);
    assert.equal(parsedNative.type, `${entity}.${field}.${name}`);
  }),
);

propTest(
  'lifecycleVerb follows the kind table for every generated event shape',
  property(eventEntity, eventField, nativeName, (entity, field, name) => {
    assert.equal(lifecycleVerb(created(entity)), 'create');
    assert.equal(lifecycleVerb(updated(entity)), 'update');
    assert.equal(lifecycleVerb(removed(entity)), 'remove');
    assert.equal(lifecycleVerb(fieldSet(entity, field)), undefined);
    if (name !== '' && name !== 'set') {
      assert.equal(lifecycleVerb(native(entity, field, name)), 'update');
    }
    // Foreign values never invent a verb.
    assert.equal(lifecycleVerb(undefined), undefined);
    assert.equal(lifecycleVerb(null), undefined);
    assert.equal(lifecycleVerb({ brand: 'scope-handle' }), undefined);
  }),
);

propTest(
  'event constructors reject dot-empty segments and parsers reject the same strings',
  property(segment, segment, segment, (entity, field, name) => {
    const bad = (s) => s.length === 0 || s.includes('.');
    const type = `${entity}.${field}.${name}`;
    if (name === 'set' && !bad(entity) && !bad(field)) {
      assert.equal(parseEventType(type).kind, EventKind.fieldSet);
      return;
    }
    if (!bad(entity) && !bad(field) && !bad(name)) {
      assert.equal(parseEventType(type).type, type);
    } else {
      assert.throws(() => parseEventType(type));
      assert.throws(() => created(entity) && (bad(field) ? fieldSet(entity, field) : native(entity, field, name)));
    }
  }),
);
