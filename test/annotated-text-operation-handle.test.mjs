import assert from 'node:assert/strict';
import test from 'node:test';
import { annotatedText, annotation, entity, ref, grant, read } from '../build/index.mjs';
import { annotatedTextOperation, compileRegionFieldPolicy, isMintedAnnotatedTextOperationHandle } from '../build/annotated-text-region-operation.mjs';

const Document = entity('OperationHandleDocument', {
  project: ref('Project'),
  owner: ref('User'),
  body: annotatedText({ project: 'project', owner: 'owner', annotations: [annotation('coding')], measurements: [] }),
  grant: grant(read),
});

test('only minted annotatedTextOperation handles compile a region policy (A-F8)', () => {
  const minted = annotatedTextOperation(Document, Document.body);
  assert.equal(isMintedAnnotatedTextOperationHandle(minted), true);
  const forged = { __brand: 'annotatedTextOperation', entity: 'OperationHandleDocument', field: 'body', region: minted.region };
  assert.equal(isMintedAnnotatedTextOperationHandle(forged), false);
  assert.throws(
    () => compileRegionFieldPolicy(forged, new Map(), null),
    /was not created by annotatedTextOperation/,
  );
  // A minted handle passes the brand gate and fails later on declaration lookup.
  assert.throws(
    () => compileRegionFieldPolicy(minted, new Map(), null),
    /is not a registered annotatedText field/,
  );
});
