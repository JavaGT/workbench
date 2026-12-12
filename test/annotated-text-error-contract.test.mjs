import assert from 'node:assert/strict';
import test from 'node:test';
import { ValidationError as RootValidationError } from '../build/index.mjs';
import { ValidationError as SubpathValidationError } from '../build/annotated-text-public.mjs';
import { ValidationError as StrategyValidationError } from '../build/field-strategy.mjs';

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

test('every server error code is carried in typed .failure.code (A-F3)', () => {
  for (const code of ['position-stale', 'position-redacted', 'position-invalid', 'position-token-unavailable', 'position-no-longer-visible', 'authoring-stream-unavailable', 'authoring-lease-unavailable', 'annotated-text-admission-refused', 'annotated-text-region-limit', 'annotated-text-stale']) {
    assert.equal(new RootValidationError('x', { code }).failure.code, code);
  }
});
