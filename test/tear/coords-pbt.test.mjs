// Tear property tests for the annotated-text coordinate grammar
// (Deliver-loop recipient projection): wire <-> display mapping over
// redaction markers, UTF-16 scalar alignment, single-edit diff ranges,
// and marker projection through edits.
//
// Contracts are the module's documented ones (public/
// workbench-annotated-text-redaction-coords.mjs header): markers are
// zero-width, sorted by start; a placeholder interior is not a legal caret;
// scalar bounds never split a surrogate pair; changedRange is the single
// scalar-aligned edit between two texts; projected markers stay a valid
// marker list (zero-width, ordered) and inputs are never mutated.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/node';

import {
  changedRange,
  classifyDisplayOffset,
  displayToWirePosition,
  placeholderDisplayWidth,
  projectRedactionsOverEdit,
  scalarEnd,
  scalarStart,
  wireToDisplayPosition,
} from '../../public/workbench-annotated-text-redaction-coords.mjs';

const placeholderGen = gen.stringOf(gen.constantFrom('█', '[x]', '░░'), { minLength: 1, maxLength: 2 });
const markerGen = gen.array(
  gen.record({ start: gen.int({ min: 0, max: 14 }), placeholder: placeholderGen }),
  { minLength: 0, maxLength: 4 },
);
const tailGen = gen.int({ min: 0, max: 6 });

function normalizeMarkers(drawn, tail) {
  const byStart = new Map();
  for (const m of drawn) if (!byStart.has(m.start)) byStart.set(m.start, m);
  const markers = [...byStart.values()]
    .sort((a, b) => a.start - b.start)
    .map((m) => Object.freeze({ start: m.start, end: m.start, placeholder: m.placeholder }));
  const wireLength = (markers.length ? markers[markers.length - 1].start : 0) + tail;
  return { markers: Object.freeze(markers), wireLength };
}

const documentGen = markerGen.map((drawn) => ({ drawn }));
const isBoundary = (text, pos) =>
  !(pos > 0 && pos < text.length
    && text.charCodeAt(pos) >= 0xdc00 && text.charCodeAt(pos) <= 0xdfff
    && text.charCodeAt(pos - 1) >= 0xd800 && text.charCodeAt(pos - 1) <= 0xdbff);

propTest(
  'wire and display positions round-trip at every legal caret',
  property(documentGen, tailGen, ({ drawn }, tail) => {
    const { markers, wireLength } = normalizeMarkers(drawn, tail);
    const starts = new Set(markers.map((m) => m.start));
    const before = JSON.stringify(markers);
    for (let offset = 0; offset <= wireLength; offset += 1) {
      for (const affinity of [undefined, 'left', 'right']) {
        const value = affinity === undefined ? { offset } : { offset, affinity };
        const display = wireToDisplayPosition(value, markers);
        if (starts.has(offset)) {
          // At a marker the round trip lands back on the marker with the
          // affinity that chose the edge.
          const back = displayToWirePosition(display, markers);
          assert.equal(back.offset, offset);
          assert.equal(back.affinity, affinity === 'right' ? 'right' : 'left');
        } else {
          assert.deepEqual(displayToWirePosition(display, markers), value);
          assert.equal(classifyDisplayOffset(display.offset, markers).kind, 'plain');
        }
      }
    }
    assert.equal(JSON.stringify(markers), before, 'markers mutated');
  }),
);

propTest(
  'placeholder interiors are illegal carets and classify as interior',
  property(documentGen, tailGen, ({ drawn }, tail) => {
    const { markers } = normalizeMarkers(drawn, tail);
    let displayed = 0;
    for (const marker of markers) {
      const left = marker.start + displayed;
      const width = marker.placeholder.length;
      assert.deepEqual(classifyDisplayOffset(left, markers), { kind: 'left', offset: left, affinity: 'left' });
      assert.deepEqual(classifyDisplayOffset(left + width, markers), { kind: 'right', offset: left + width, affinity: 'right' });
      for (let offset = left + 1; offset < left + width; offset += 1) {
        assert.equal(classifyDisplayOffset(offset, markers).kind, 'interior');
        assert.throws(
          () => displayToWirePosition({ offset }, markers),
          (err) => err instanceof TypeError && err.code === 'position-redacted',
        );
      }
      displayed += width;
    }
    assert.equal(placeholderDisplayWidth(markers), displayed);
  }),
);

const textGen = gen.stringOf(gen.constantFrom('a', 'b', 'é', '😀', '𝄞', ' '), { minLength: 0, maxLength: 8 });

propTest(
  'scalar bounds land on scalar edges, bracket the offset, and are idempotent',
  property(textGen, gen.int({ min: 0, max: 24 }), (text, drawnOffset) => {
    const offset = Math.min(drawnOffset, text.length);
    const start = scalarStart(text, offset);
    const end = scalarEnd(text, offset);
    assert.ok(isBoundary(text, start), `start ${start} splits a pair in ${JSON.stringify(text)}`);
    assert.ok(isBoundary(text, end), `end ${end} splits a pair in ${JSON.stringify(text)}`);
    assert.ok(start <= offset && offset <= end);
    assert.ok(end - start <= 2); // 2 when the offset sits on a low surrogate
    assert.equal(scalarStart(text, start), start);
    assert.equal(scalarEnd(text, end), end);
  }),
);

propTest(
  'changedRange reconstructs the after text with scalar-aligned bounds',
  property(textGen, textGen, (before, after) => {
    const { from, to, text } = changedRange(before, after);
    assert.equal(before.slice(0, from) + text + before.slice(to), after);
    assert.ok(isBoundary(before, from) && isBoundary(before, to));
    assert.ok(isBoundary(after, from) && isBoundary(after, from + text.length));
    assert.ok(from <= to && to <= before.length);
  }),
);

propTest(
  'projecting markers through an edit keeps them zero-width, ordered, and unmutated',
  property(
    documentGen,
    gen.int({ min: 0, max: 16 }),
    gen.int({ min: 0, max: 4 }),
    gen.stringOf(gen.constantFrom('x', 'é', '😀'), { minLength: 0, maxLength: 4 }),
    gen.constantFrom('left', 'right'),
    ({ drawn }, from, span, inserted, affinity) => {
      const { markers } = normalizeMarkers(drawn, 6);
      const before = JSON.stringify(markers);
      const to = from + span;
      const projected = projectRedactionsOverEdit(markers, from, to, inserted, affinity);
      assert.equal(JSON.stringify(markers), before, 'input markers mutated');
      assert.equal(projected.length, markers.length);
      let prev = -1;
      for (const marker of projected) {
        assert.equal(marker.start, marker.end, 'marker stopped being zero-width');
        assert.ok(marker.start >= prev, `markers out of order: ${JSON.stringify(projected)}`);
        assert.ok(marker.start >= 0);
        prev = marker.start;
      }
    },
  ),
);

// Regression (tear-found): a delete covering the first marker left it in
// place while the marker after the range shifted past it, producing an
// unsorted list every display mapping assumes is sorted. Minimal case
// shrunk by tear to markers at 1 and 4, delete [0, 4).
test('projectRedactionsOverEdit keeps markers sorted through a covering delete', () => {
  const markers = Object.freeze([
    Object.freeze({ start: 1, end: 1, placeholder: '█' }),
    Object.freeze({ start: 4, end: 4, placeholder: '█' }),
  ]);
  const projected = projectRedactionsOverEdit(markers, 0, 4, '', 'left');
  assert.deepEqual(projected.map((m) => m.start), [0, 1]);
  assert.deepEqual(markers.map((m) => m.start), [1, 4], 'input mutated');
});
