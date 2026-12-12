import assert from 'node:assert/strict';
import test from 'node:test';
import { ValidationError as RootValidationError } from '../build/index.mjs';
import { ValidationError as SubpathValidationError } from '../build/annotated-text-public.mjs';
import { ValidationError as StrategyValidationError } from '../build/field-strategy.mjs';
import { parseRegionEditDescriptor } from '../build/annotated-text-region-descriptor.mjs';

test('ValidationError is one runtime class on the root and annotated-text entries (A-F3)', () => {
  assert.equal(RootValidationError, StrategyValidationError);
  assert.equal(SubpathValidationError, StrategyValidationError);
  const coded = new RootValidationError('annotated-text authoring basis is stale', { code: 'position-stale' });
  assert.ok(coded instanceof Error);
  assert.equal(coded.name, 'ValidationError');
  assert.deepEqual(coded.failure, { code: 'position-stale' });
  const plain = new RootValidationError('plain failure');
  assert.equal(plain.failure, undefined);
});

test('actual region-descriptor producer failure classifies as annotated-text-no-operation', () => {
  const digest = 'a'.repeat(64);
  assert.throws(
    () => parseRegionEditDescriptor({
      version: 10, kind: 'region.edit', id: 'doc-1',
      basis: { version: 1, id: 'doc-1', frontier: [] },
      from: 3, to: 3, replacement: '',
      coveredTextDigest: digest, affectedClosureDigest: digest,
      expectedCoveredAnnotationIds: [], transitions: [],
    }),
    (error) => error instanceof StrategyValidationError && error.failure?.code === 'annotated-text-no-operation',
  );
});

test('every server error code is carried in typed .failure.code (A-F3)', () => {
  for (const code of ['position-stale', 'position-redacted', 'position-invalid', 'position-token-unavailable', 'position-no-longer-visible', 'authoring-stream-unavailable', 'authoring-lease-unavailable', 'annotated-text-admission-refused', 'annotated-text-no-operation', 'annotated-text-region-limit', 'annotated-text-stale']) {
    assert.equal(new RootValidationError('x', { code }).failure.code, code);
  }
});
