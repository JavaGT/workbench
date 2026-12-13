import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as coords from '../public/workbench-annotated-text-coords.mjs';
import * as redactionCoords from '../public/workbench-annotated-text-redaction-coords.mjs';

// The coordinate grammar's public surface: exactly these 8 functions. Scope
// imports this aggregator instead of copying the predicates, so the re-exports
// must stay in lockstep with their source modules.
const EXPECTED = Object.freeze([
  'wireToDisplayPosition', 'displayToWirePosition', 'classifyDisplayOffset',
  'selectionCrossesDisplayRedaction', 'placeholderDisplayWidth',
  'scalarStart', 'scalarEnd', 'changedRange',
]);

test('annotated-text-coords re-exports exactly the 8 coordinate-grammar functions', () => {
  assert.deepEqual(Object.keys(coords).sort(), [...EXPECTED].sort());
  for (const name of EXPECTED) assert.equal(typeof coords[name], 'function', name);
});

test('annotated-text-coords re-exports resolve from their source modules', () => {
  for (const name of EXPECTED) {
    assert.equal(coords[name], redactionCoords[name], `${name} must be the redaction-coords binding`);
  }
});

// The editor exports the same bindings, so identity checks alone miss the extra download.
test('annotated-text-coords depends only on the coordinate helpers', () => {
  const source = readFileSync(new URL('../public/workbench-annotated-text-coords.mjs', import.meta.url), 'utf8');
  const imports = Array.from(source.matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g), match => match[1]);
  assert.deepEqual([...new Set(imports)], ['./workbench-annotated-text-redaction-coords.mjs']);
});

test('annotated-text-coords functions behave as the grammar they re-export', () => {
  const redactions = [{ start: 2, end: 2, placeholder: '[-]' }];
  assert.deepEqual(coords.wireToDisplayPosition({ offset: 2, affinity: 'right' }, redactions), { offset: 5, affinity: 'right' });
  assert.deepEqual(coords.displayToWirePosition({ offset: 5, affinity: 'right' }, redactions), { offset: 2, affinity: 'right' });
  assert.deepEqual(coords.classifyDisplayOffset(3, redactions), { kind: 'interior', offset: 3 });
  assert.equal(coords.selectionCrossesDisplayRedaction(1, 3, redactions), true);
  assert.equal(coords.placeholderDisplayWidth(redactions), 3);
  assert.equal(coords.scalarStart('a💥b', 2), 1);
  assert.equal(coords.scalarEnd('a💥b', 2), 3);
  assert.deepEqual(coords.changedRange('a💥b', 'a💥c'), { from: 3, to: 4, text: 'c' });
});
