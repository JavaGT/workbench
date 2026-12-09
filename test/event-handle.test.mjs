import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import {
  EventKind, created, updated, removed, fieldSet, native, parseEventType, lifecycleVerb, event, action, createServer, generateFrameworkDDL } from '../build/internal.mjs';

test('event handle constructors derive stable persisted event types', () => {
  const createdHandle = created('Project');
  assert.deepEqual(createdHandle, {
    brand: 'event-handle',
    entity: 'Project',
    kind: EventKind.created,
    type: 'Project.created',
  });
  assert.equal(String(createdHandle), 'Project.created');
  assert.deepEqual(updated('Project'), {
    brand: 'event-handle',
    entity: 'Project',
    kind: EventKind.updated,
    type: 'Project.updated',
  });
  assert.deepEqual(removed('Project'), {
    brand: 'event-handle',
    entity: 'Project',
    kind: EventKind.removed,
    type: 'Project.removed',
  });
  assert.deepEqual(fieldSet('Project', 'updated'), {
    brand: 'event-handle',
    entity: 'Project',
    kind: EventKind.fieldSet,
    field: 'updated',
    type: 'Project.updated.set',
  });
  assert.deepEqual(native('Project', 'updated', 'removed'), {
    brand: 'event-handle',
    entity: 'Project',
    kind: EventKind.native,
    field: 'updated',
    nativeName: 'removed',
    type: 'Project.updated.removed',
  });
});

test('parseEventType round-trips existing entity event strings into handles', () => {
  for (const type of [
    'Project.created',
    'Project.updated',
    'Project.removed',
    'Project.updated.set',
    'Project.updated.removed',
  ]) {
    const handle = parseEventType(type);
    assert.equal(handle.type, type);
    assert.ok(Object.isFrozen(handle));
  }
  assert.equal(parseEventType('Project.updated.set').kind, EventKind.fieldSet);
  assert.equal(parseEventType('Project.updated.removed').kind, EventKind.native);
});

test('malformed entity event types fail closed', () => {
  assert.throws(() => parseEventType('Project.published'), /invalid event type/);
  assert.throws(() => parseEventType('Project'), /invalid event type/);
  assert.throws(() => parseEventType('Project.field.name.extra'), /invalid event type/);
});

test('parseEventType handles carry brand, shape, toString, and stay frozen', () => {
  const lifecycle = parseEventType('Project.created');
  assert.deepEqual(Object.keys(lifecycle).sort(), ['brand', 'entity', 'kind', 'type']);
  assert.equal(lifecycle.brand, 'event-handle');
  assert.equal(lifecycle.entity, 'Project');
  assert.equal(lifecycle.kind, EventKind.created);
  assert.equal('field' in lifecycle, false);
  assert.equal('nativeName' in lifecycle, false);
  assert.equal(String(lifecycle), 'Project.created');
  assert.equal(lifecycle.toString(), 'Project.created');
  assert.equal(Object.prototype.propertyIsEnumerable.call(lifecycle, 'toString'), false);
  assert.ok(Object.isFrozen(lifecycle));
  assert.throws(() => { lifecycle.kind = EventKind.removed; }, TypeError);

  const field = parseEventType('Project.title.set');
  assert.deepEqual(Object.keys(field).sort(), ['brand', 'entity', 'field', 'kind', 'type']);
  assert.equal(field.kind, EventKind.fieldSet);
  assert.equal(field.field, 'title');
  assert.equal('nativeName' in field, false);
  assert.ok(Object.isFrozen(field));

  const nativeHandle = parseEventType('Project.title.removed');
  assert.deepEqual(
    Object.keys(nativeHandle).sort(),
    ['brand', 'entity', 'field', 'kind', 'nativeName', 'type'],
  );
  assert.equal(nativeHandle.kind, EventKind.native);
  assert.equal(nativeHandle.field, 'title');
  assert.equal(nativeHandle.nativeName, 'removed');
  assert.equal(String(nativeHandle), 'Project.title.removed');
  assert.ok(Object.isFrozen(nativeHandle));
});

test('parseEventType validation errors are unchanged for every invalid class', () => {
  assert.throws(() => parseEventType(42), /event type must be a string, got number/);
  assert.throws(() => parseEventType(null), /event type must be a string, got object/);
  assert.throws(() => parseEventType(undefined), /event type must be a string, got undefined/);
  assert.throws(() => parseEventType({}), /event type must be a string, got object/);
  assert.throws(() => parseEventType(''), /invalid event type ''/);
  assert.throws(() => parseEventType('Project.title'), /invalid event type 'Project\.title'/);
  assert.throws(() => parseEventType('Project.published'), /invalid event type 'Project\.published'/);
  assert.throws(() => parseEventType('.created'), /event entity must be a non-empty dot-free string/);
  assert.throws(() => parseEventType('Project..set'), /event field must be a non-empty dot-free string/);
  assert.throws(() => parseEventType('Project.title.'), /event native name must be a non-empty dot-free string/);
  // Repeating an invalid type still throws identically (failures are not cached as successes).
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.throws(() => parseEventType('Project.published'), /invalid event type 'Project\.published'/);
  }
});

test('lifecycleVerb maps parsed handles by kind', () => {
  assert.equal(lifecycleVerb(parseEventType('Project.created')), 'create');
  assert.equal(lifecycleVerb(parseEventType('Project.updated')), 'update');
  assert.equal(lifecycleVerb(parseEventType('Project.removed')), 'remove');
  assert.equal(lifecycleVerb(parseEventType('Project.title.set')), undefined);
  assert.equal(lifecycleVerb(parseEventType('Project.title.removed')), 'update');
});

test('parseEventType stays correct after more distinct types than the cache capacity', () => {
  const first = parseEventType('CacheProbe0.created');
  for (let index = 0; index < 1100; index += 1) {
    assert.equal(parseEventType(`CacheProbe${index}.created`).type, `CacheProbe${index}.created`);
  }
  // Early entries may have been evicted (capacity 1024); re-parsing must still
  // return a correct frozen handle. Correctness only: identity is not pinned.
  const reparsedFirst = parseEventType('CacheProbe0.created');
  assert.equal(reparsedFirst.type, 'CacheProbe0.created');
  assert.equal(reparsedFirst.entity, 'CacheProbe0');
  assert.equal(reparsedFirst.kind, EventKind.created);
  assert.equal(reparsedFirst.brand, 'event-handle');
  assert.ok(Object.isFrozen(reparsedFirst));
  assert.deepEqual(reparsedFirst, first);
  const reparsedField = parseEventType('Project.title.set');
  assert.equal(reparsedField.kind, EventKind.fieldSet);
  assert.equal(reparsedField.field, 'title');
  assert.throws(() => parseEventType('Project.published'), /invalid event type/);
  assert.throws(() => parseEventType(42), /event type must be a string, got number/);
});

test('pipeline event(handle, reduce) preserves handle and string type', () => {
  const handle = updated('Project');
  const declaration = event(handle, (state) => state);
  assert.equal(declaration.brand, 'event');
  assert.equal(declaration.handle, handle);
  assert.equal(declaration.type, 'Project.updated');
});

test('pipeline event(string, reduce) remains generic compatibility only', () => {
  const declaration = event('post.published', (state) => state);
  assert.equal(declaration.brand, 'event');
  assert.equal(declaration.handle, undefined);
  assert.equal(declaration.type, 'post.published');
  assert.equal(lifecycleVerb(declaration.handle), undefined);
});

test('durable row replay preserves generic post.published without parsing', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);
  const Publish = action('post.publish');
  let calls = 0;
  const server = createServer({
    handlers: {
      'post.publish': ({ payload }) => {
        calls += 1;
        return [{ type: 'post.published', scope: `Post:${payload.id}`, data: { id: payload.id } }];
      },
    },
    authorize: () => true,
    db,
  });

  await server.dispatch({ actionId: 'a1', type: Publish.type, payload: { id: 'p1' }, principal: { id: 'u1' } });
  const replayed = await server.dispatch({ actionId: 'a1', type: Publish.type, payload: { id: 'p1' }, principal: { id: 'u1' } });

  assert.equal(calls, 1);
  assert.equal(replayed.events[0].type, 'post.published');
  assert.equal(replayed.events[0].handle, undefined);
});

test('durable entity event strings replay with non-enumerable handles', async () => {
  const db = new DatabaseSync(':memory:');
  for (const sql of generateFrameworkDDL()) db.exec(sql);
  const Create = action('Project.create');
  const server = createServer({
    handlers: {
      'Project.create': () => [{ type: 'Project.created', scope: 'Project:p1', data: { id: 'p1' } }],
    },
    authorize: () => true,
    db,
  });

  await server.dispatch({ actionId: 'a1', type: Create.type, payload: {}, principal: { id: 'u1' } });
  const replayed = await server.dispatch({ actionId: 'a1', type: Create.type, payload: {}, principal: { id: 'u1' } });

  assert.equal(replayed.events[0].type, 'Project.created');
  assert.equal(replayed.events[0].handle.kind, EventKind.created);
  assert.equal(Object.prototype.propertyIsEnumerable.call(replayed.events[0], 'handle'), false);
});
