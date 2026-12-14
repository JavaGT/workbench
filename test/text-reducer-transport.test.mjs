import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createdTextReducerSeeds, textReducerSeeds } from '../build/text-reducer-transport.mjs';

// This file imports only the transport module, so no field-kind contribution
// is engaged and no text-state codec is registered. That is the lean
// core-only consumer shape: plain fields must seed nothing instead of
// demanding a codec, while a real crdt-text field still fails fast.

const plainEntity = {
  name: 'Note',
  fields: {
    title: { type: 'text' },
    owner: { type: 'text' },
  },
};

const crdtEntity = {
  name: 'Doc',
  fields: {
    body: { kind: 'crdt', type: 'text' },
  },
};

test('textReducerSeeds returns no seeds for an entity without crdt-text fields, even with no codec engaged', () => {
  assert.deepEqual(textReducerSeeds(plainEntity, 'note-1'), []);
  assert.deepEqual(textReducerSeeds(null, 'note-1'), []);
  assert.deepEqual(textReducerSeeds(undefined, 'note-1'), []);
});

test('createdTextReducerSeeds returns undefined for a created event on an entity without crdt-text fields', () => {
  const event = { type: 'Note.created', data: { id: 'note-1' } };
  assert.equal(createdTextReducerSeeds(plainEntity, event), undefined);
});

test('textReducerSeeds still fails fast for a crdt-text field when no codec is engaged', () => {
  assert.throws(() => textReducerSeeds(crdtEntity, 'doc-1'), /text-state codec/);
});

test('textReducerSeeds returns no seeds when the id is nullish, even for a crdt-text field', () => {
  assert.deepEqual(textReducerSeeds(crdtEntity, null), []);
  assert.deepEqual(textReducerSeeds(crdtEntity, undefined), []);
});
