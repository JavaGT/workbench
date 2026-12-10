// Generated CRUD Action grammar (#195): one owner recognizes
// `Entity.create|update|remove`. The kernel conditional-history gate and
// the application-HTTP adapter previously parsed these independently (and
// disagreed on dotted types); both now read this grammar.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseGeneratedCrudActionType, GENERATED_CRUD_VERBS } from '../build/generated-crud-action.mjs';

test('generated CRUD action types parse to entity + verb', () => {
  assert.deepEqual(parseGeneratedCrudActionType('Note.create'), { entityName: 'Note', verb: 'create' });
  assert.deepEqual(parseGeneratedCrudActionType('Note.update'), { entityName: 'Note', verb: 'update' });
  assert.deepEqual(parseGeneratedCrudActionType('Note.remove'), { entityName: 'Note', verb: 'remove' });
  assert.deepEqual([...GENERATED_CRUD_VERBS], ['create', 'update', 'remove']);
});

test('past-tense Event types and other dotted grammars do not parse as CRUD actions', () => {
  // Event handles (`Entity.created` …) are committed facts, not Actions.
  assert.equal(parseGeneratedCrudActionType('Note.created'), null);
  assert.equal(parseGeneratedCrudActionType('Note.updated'), null);
  assert.equal(parseGeneratedCrudActionType('Note.removed'), null);
  // Field/annotation grammars are three-segment and never CRUD actions —
  // the kernel's old split('.') parser misread `Note.update.extra` as an
  // update, while the HTTP parser's lastIndexOf misread a dotted entity.
  assert.equal(parseGeneratedCrudActionType('Note.update.extra'), null);
  assert.equal(parseGeneratedCrudActionType('Note.title.set'), null);
  assert.equal(parseGeneratedCrudActionType('Note.title.operation'), null);
  assert.equal(parseGeneratedCrudActionType('a.b.create'), null);
});

test('malformed and non-string input parses to null', () => {
  assert.equal(parseGeneratedCrudActionType(''), null);
  assert.equal(parseGeneratedCrudActionType('Note'), null);
  assert.equal(parseGeneratedCrudActionType('.create'), null);
  assert.equal(parseGeneratedCrudActionType('Note.'), null);
  assert.equal(parseGeneratedCrudActionType('Note.delete'), null);
  assert.equal(parseGeneratedCrudActionType('Note.Create'), null);
  assert.equal(parseGeneratedCrudActionType(undefined), null);
  assert.equal(parseGeneratedCrudActionType(null), null);
  assert.equal(parseGeneratedCrudActionType(42), null);
});
