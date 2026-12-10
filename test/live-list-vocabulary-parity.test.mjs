// LiveList fold-vocabulary parity: the browser client's HANDLED_* sets must
// cover every native event name the server emits, and contain no dead names.
// Server vocabulary is DERIVED from typed field handles (map/ordered/log
// native handles) plus the lifecycle EventKind verbs — not hand-copied.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { entity, text, ref, map, list, log, grant, read, scope, everyone } from '../build/index.mjs';
import { EventKind, fieldSet } from '../build/event-handle.mjs';
import { HANDLED_CRUD_VERBS, HANDLED_FIELD_OPS } from '../public/workbench-client-core.mjs';
import { LiveList } from '../public/workbench-client.mjs';

test('server-emitted native field ops are all foldable by the client', () => {
  const Doc = entity('VocabParityDoc', {
    tags: map(ref('Tag'), { role: ['viewer', 'editor'], default: {} }),
    items: list(text()),
    entries: log(),
    body: text.crdt(),
    grant: () => [scope(everyone()).can(() => grant(read))],
  });
  const serverOps = new Set([
    Doc.tags.added.nativeName,
    Doc.tags.roleChanged.nativeName,
    Doc.tags.removed.nativeName,
    Doc.items.inserted.nativeName,
    Doc.items.moved.nativeName,
    Doc.items.reordered.nativeName,
    Doc.items.removed.nativeName,
    Doc.entries.appended.nativeName,
  ]);
  // 'applied' is emitted by the commit pipeline for annotated-text native
  // ops (entity/crud.ts) and has no field-handle property to derive from.
  serverOps.add('applied');
  // Ephemeral field-set cells (issue #68): the fieldSet event kind's native
  // name is 'set' (event-handle native() grammar), folded by the client.
  serverOps.add(fieldSet('VocabParityDoc', 'body').type.split('.').pop());

  for (const op of serverOps) {
    assert.ok(HANDLED_FIELD_OPS.has(op), `server emits '${op}' but client HANDLED_FIELD_OPS lacks it`);
  }
  // No dead vocabulary: every client name is server-emitted. (A dead name
  // like the old 'changed' — server emits 'roleChanged' — means the real
  // op silently degrades to snapshot resync on every browser client.)
  assert.deepEqual([...HANDLED_FIELD_OPS].sort(), [...serverOps].sort());
});

test('CRUD verbs match the lifecycle EventKind vocabulary', () => {
  assert.deepEqual(
    [...HANDLED_CRUD_VERBS].sort(),
    [EventKind.created, EventKind.updated, EventKind.removed].sort(),
  );
});

test('canFold accepts roleChanged and rejects the dead changed name', () => {
  const list = Object.create(LiveList.prototype);
  assert.equal(list.canFold('VocabParityDoc.tags.roleChanged'), true);
  assert.equal(list.canFold('VocabParityDoc.tags.added'), true);
  assert.equal(list.canFold('VocabParityDoc.tags.changed'), false, "'changed' is not a server-emitted native name");
  assert.equal(list.canFold('VocabParityDoc.created'), true);
  assert.equal(list.canFold('VocabParityDoc.exploded'), false);
});
