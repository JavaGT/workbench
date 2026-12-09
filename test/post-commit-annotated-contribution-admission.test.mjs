import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import workbench from '../build/index.mjs';
import { defineSqliteSchema } from '../build/server.mjs';

const schema = defineSqliteSchema({
  name: 'annotated-contribution-admission',
  tables: [],
  externalTables: [{ name: 'PrivateProjection', columns: ['value'] }],
});

const principal = { type: 'user', id: 'editor', attributes: {} };

function contribution(overrides = {}) {
  return {
    kind: 'text.insert',
    opId: ['editor', 'op-1'],
    anchor: ['doc-1', 0],
    text: 'hi',
    scalarCount: 2,
    ...overrides,
  };
}

function privateFact(contributionValue, overrides = {}) {
  return {
    version: 2,
    kind: 'annotated-text.contribution',
    documentId: 'doc-1',
    contribution: contributionValue,
    ...overrides,
  };
}

function compensationFact(contributionValue, overrides = {}) {
  return {
    version: 2,
    kind: 'annotated-text.compensation',
    documentId: 'doc-1',
    linkage: {
      rootActionId: 'origin',
      targetActionId: 'target',
      direction: 'undo',
      outcome: 'applied',
    },
    contribution: contributionValue,
    redo: contributionValue,
    ...overrides,
  };
}

// Dispatch sanitizes validator throws into a generic failure, so assert the
// diagnostic shape available at the seam, never the exact shared message text.
function assertRejected(result, label) {
  assert.equal(result.ok, false, `${label}: ${JSON.stringify(result)}`);
  assert.equal(typeof result.failure?.message, 'string', `${label}: ${JSON.stringify(result)}`);
  assert.ok(result.failure.message.length > 0, `${label}: ${JSON.stringify(result)}`);
}

async function dispatchFact(t, fact, actionId = 'fact') {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE PrivateProjection (value TEXT)');
  const app = workbench({
    db, schema,
    actions: [{
      type: 'annotated.fact',
      authorize: () => true,
      handler: () => ({
        events: [{ type: 'annotated.fact.committed', scope: 'owner:owner', data: {} }],
        privateFact: fact,
      }),
      projections: [{ eventTypes: ['annotated.fact.committed'], apply: () => {} }],
    }],
  });
  await app.start();
  t.after(async () => { await app.shutdown(); db.close(); });
  return app.dispatch({
    actionId,
    scope: 'owner:owner',
    type: 'annotated.fact',
    payload: {},
    principal,
  });
}

// The legacy blockId shape crosses only the v2 shape gate in
// annotatedContribution; this test claims only the post-commit admission seam.
test('annotated contribution admission accepts v2, legacy blockId, and undo compensation facts at the post-commit seam', async (t) => {
  const v2 = await dispatchFact(t, privateFact(contribution()), 'v2-origin');
  assert.equal(v2.ok, true, JSON.stringify(v2));

  const legacy = await dispatchFact(t, privateFact(contribution({ blockId: 'block-1' })), 'legacy-origin');
  assert.equal(legacy.ok, true, JSON.stringify(legacy));

  const compensation = await dispatchFact(t, compensationFact(contribution()), 'compensation');
  assert.equal(compensation.ok, true, JSON.stringify(compensation));

  // Fact-level overlap side effects in the exact shape captureOverlapPreImages
  // writes (#177) — they ride the fact itself, never the contribution.
  const overlap = await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [{ annotationId: 'a1', family: 'timing', fields: {}, projectId: 'p1', ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0 }],
    overlapPatches: [{ annotationId: 'a2', family: 'timing', originalFields: { approximate: false }, newFields: { approximate: true } }],
  }), 'overlap-origin');
  assert.equal(overlap.ok, true, JSON.stringify(overlap));
});

// #179/#368: captureOverlapPreImages writes protectedTargetIds/protectorIds on
// every removal so undo can restore protected-target edges. Facts carrying
// those keys (empty arrays included) must pass admission; wrong-typed values
// stay rejected (see the malformed cases in the rejection test below).
test('overlap-removal facts carrying valid protected-edge keys are admitted, including compensation facts', async (t) => {
  const removal = (edges = {}) => ({
    annotationId: 'a1', family: 'timing', fields: {}, projectId: 'p1', ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0, ...edges,
  });

  const withEdges = await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: ['a2'], protectorIds: ['a0', 'a3'] })],
  }), 'overlap-edges-origin');
  assert.equal(withEdges.ok, true, JSON.stringify(withEdges));

  const emptyEdges = await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: [], protectorIds: [] })],
  }), 'overlap-empty-edges-origin');
  assert.equal(emptyEdges.ok, true, JSON.stringify(emptyEdges));

  const compensation = await dispatchFact(t, compensationFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: ['a2'], protectorIds: ['a0'] })],
  }), 'overlap-edges-compensation');
  assert.equal(compensation.ok, true, JSON.stringify(compensation));
});

// #366 vs #368: capture orders edge ids with SQL ORDER BY (BINARY = UTF-8
// byte order), so admission must compare UTF-8 bytes, not JS UTF-16 units.
// U+FFFD encodes EF BF BD and U+10000 encodes F0 90 80 80, so the BMP id
// sorts first in SQLite even though JS `<` (0xFFFD vs surrogate 0xD800)
// orders the astral id first.
test('overlap-removal edge ids use UTF-8 byte order matching SQL capture', async (t) => {
  const removal = (edges = {}) => ({
    annotationId: 'a1', family: 'timing', fields: {}, projectId: 'p1', ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0, ...edges,
  });
  const bmpFirst = ['\uFFFD', '\u{10000}'];
  const astralFirst = ['\u{10000}', '\uFFFD'];

  const targets = await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: bmpFirst, protectorIds: [] })],
  }), 'overlap-utf8-targets-origin');
  assert.equal(targets.ok, true, JSON.stringify(targets));

  const protectors = await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: [], protectorIds: bmpFirst })],
  }), 'overlap-utf8-protectors-origin');
  assert.equal(protectors.ok, true, JSON.stringify(protectors));

  assertRejected(await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: astralFirst, protectorIds: [] })],
  }), 'overlap-utf8-targets-reversed'), 'utf8 targets reversed');

  assertRejected(await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: [], protectorIds: astralFirst })],
  }), 'overlap-utf8-protectors-reversed'), 'utf8 protectors reversed');

  assertRejected(await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: ['\uFFFD', '\uFFFD'], protectorIds: [] })],
  }), 'overlap-utf8-targets-duplicate'), 'utf8 targets duplicate');

  assertRejected(await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: [], protectorIds: ['\u{10000}', '\u{10000}'] })],
  }), 'overlap-utf8-protectors-duplicate'), 'utf8 protectors duplicate');

  assertRejected(await dispatchFact(t, privateFact(contribution(), {
    overlapRemovals: [removal({ protectedTargetIds: [''], protectorIds: [] })],
  }), 'overlap-utf8-empty-id'), 'empty edge id');
});

test('annotated contribution admission rejects malformed contribution and top-level fact shapes without durable writes', async (t) => {
  const cases = [
    ['invalid kind', privateFact(contribution({ kind: 'text.delete' }))],
    ['missing key', privateFact((() => { const value = contribution(); delete value.text; return value; })())],
    ['extra key', privateFact(contribution({ unexpected: true }))],
    ['zero scalarCount', privateFact(contribution({ scalarCount: 0 }))],
    ['negative scalarCount', privateFact(contribution({ scalarCount: -1 }))],
    ['fractional scalarCount', privateFact(contribution({ scalarCount: 1.5 }))],
    ['null contribution', privateFact(null)],
    ['string contribution', privateFact('hi')],
    ['array contribution', privateFact([])],
    ['malformed overlap removals', privateFact(contribution(), { overlapRemovals: [{}] })],
    ['non-array overlap removals', privateFact(contribution(), { overlapRemovals: 42 })],
    ['overlap removal missing projectId', privateFact(contribution(), {
      overlapRemovals: [{ annotationId: 'a1', family: 'timing', fields: {}, ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0 }],
    })],
    ['overlap removal with extra key', privateFact(contribution(), { overlapRemovals: [{
      annotationId: 'a1', family: 'timing', fields: {}, projectId: 'p1', ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0, extra: true,
    }] })],
    ['overlap removal protectedTargetIds wrong type', privateFact(contribution(), {
      overlapRemovals: [{ annotationId: 'a1', family: 'timing', fields: {}, projectId: 'p1', ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0, protectedTargetIds: 'a2', protectorIds: [] }],
    })],
    ['overlap removal protectorIds non-string element', privateFact(contribution(), {
      overlapRemovals: [{ annotationId: 'a1', family: 'timing', fields: {}, projectId: 'p1', ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0, protectedTargetIds: [], protectorIds: [42] }],
    })],
    ['overlap removal protectedTargetIds unsorted', privateFact(contribution(), {
      overlapRemovals: [{ annotationId: 'a1', family: 'timing', fields: {}, projectId: 'p1', ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0, protectedTargetIds: ['b', 'a'], protectorIds: [] }],
    })],
    ['malformed overlap patches', privateFact(contribution(), { overlapPatches: [{ annotationId: 'a1' }] })],
    ['overlap removals inside contribution', privateFact(contribution({
      overlapRemovals: [{ annotationId: 'a1', family: 'timing', fields: {}, projectId: 'p1', ownerId: 'alice', empty: 'delete', rangeId: 1, ordinal: 0 }],
    }))],
    ['wrong fact version', privateFact(contribution(), { version: 1 })],
    ['empty documentId', privateFact(contribution(), { documentId: '' })],
    ['extra top-level key', privateFact(contribution(), { unexpected: true })],
    // Contract pin (never-admit/never-write): missing contribution names the admitted shape, not either gate alone.
    // exactKeys itself is pinned by the 'extra top-level key' sibling above.
    ['missing contribution', (() => { const fact = privateFact(contribution()); delete fact.contribution; return fact; })()],
  ];

  for (const [name, fact] of cases) {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE PrivateProjection (value TEXT)');
    const app = workbench({
      db, schema,
      actions: [{
        type: 'annotated.fact',
        authorize: () => true,
        handler: () => ({
          events: [{ type: 'annotated.fact.committed', scope: 'owner:owner', data: {} }],
          privateFact: fact,
        }),
        projections: [{ eventTypes: ['annotated.fact.committed'], apply: () => {} }],
      }],
    });
    await app.start();
    t.after(async () => { await app.shutdown(); db.close(); });
    const result = await app.dispatch({
      actionId: `invalid-${name.replaceAll(' ', '-')}`,
      scope: 'owner:owner',
      type: 'annotated.fact',
      payload: {},
      principal,
    });
    assertRejected(result, name);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM _PrivateActionFact').get().count, 0, name);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM _ActionReceipt').get().count, 0, name);
  }
});

test('compensation admission rejects malformed contribution shapes through its shared gate', async (t) => {
  // Valid redo isolates the contribution clause: only validContribution(fact.contribution) can reject this.
  const malformed = compensationFact(contribution({ scalarCount: 0 }), { redo: contribution() });
  const result = await dispatchFact(t, malformed, 'invalid-compensation');
  assertRejected(result, 'invalid-compensation');

  const drifted = await dispatchFact(t, compensationFact(contribution(), { overlapRemovals: 42 }), 'invalid-compensation-overlap');
  assertRejected(drifted, 'invalid-compensation-overlap');
});

test('compensation admission accepts noop linkage without contribution or redo', async (t) => {
  const linkage = { rootActionId: 'origin', targetActionId: 'target', direction: 'undo', outcome: 'noop' };
  const noop = compensationFact(contribution(), { linkage });
  delete noop.contribution;
  delete noop.redo;
  const accepted = await dispatchFact(t, noop, 'noop-compensation');
  assert.equal(accepted.ok, true, JSON.stringify(accepted));

  const withContribution = await dispatchFact(t, compensationFact(contribution(), { linkage }), 'noop-with-contribution');
  assertRejected(withContribution, 'noop with contribution');
});

test('compensation admission accepts redo direction without a redo key and rejects redo-shape violations', async (t) => {
  const redoLinkage = { rootActionId: 'origin', targetActionId: 'target', direction: 'redo', outcome: 'applied' };
  const redoDirection = compensationFact(contribution(), { linkage: redoLinkage });
  delete redoDirection.redo;
  const accepted = await dispatchFact(t, redoDirection, 'redo-compensation');
  assert.equal(accepted.ok, true, JSON.stringify(accepted));

  const withRedo = await dispatchFact(t, compensationFact(contribution(), { linkage: redoLinkage }), 'redo-with-redo');
  assertRejected(withRedo, 'redo direction with redo key');

  const undoNoRedo = compensationFact(contribution());
  delete undoNoRedo.redo;
  assertRejected(await dispatchFact(t, undoNoRedo, 'undo-no-redo'), 'undo without redo key');

  const undoInvalidRedo = compensationFact(contribution());
  undoInvalidRedo.redo = contribution({ scalarCount: 0 });
  assertRejected(await dispatchFact(t, undoInvalidRedo, 'undo-invalid-redo'), 'undo with invalid redo');
});
