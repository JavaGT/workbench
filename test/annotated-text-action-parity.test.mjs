import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { annotatedTextAction as publicBuilder, annotatedTextPosition as publicPosition } from '../public/workbench-annotated-text-action.mjs';
import { annotatedTextAction as builder, annotatedTextPosition } from '../build/annotated-text-action-builder.mjs';
import { annotatedTextPosition as rootPosition } from '../build/index.mjs';
import { annotatedTextAction as serverAction } from '../build/annotated-text-action.mjs';
import { annotatedText, annotation } from '../build/field.mjs';
import { annotatedTextClientHandle, entity, ref, grant, read } from '../build/index.mjs';

const token = (label) => `${label}${'x'.repeat(43)}`.slice(0, 43);

const Document = entity('BuilderParityDocument', {
  project: ref('Project'),
  owner: ref('User'),
  body: annotatedText({ project: 'project', owner: 'owner', annotations: [annotation('coding')], measurements: [] }),
  grant: grant(read),
});

const ClientDocument = annotatedTextClientHandle(Document, Document.body);

const authoring = { version: 1, stream: token('stream'), lease: token('lease'), mutationId: 'm1' };

test('public browser re-export IS the pure builder function reference', () => {
  assert.equal(publicBuilder, builder);
  assert.equal(publicPosition, annotatedTextPosition);
  assert.equal(rootPosition, annotatedTextPosition);
});

test('annotatedTextPosition validates and freezes one v9 position (A-F9)', () => {
  const pos = annotatedTextPosition({ positionToken: token('pos'), offset: 3, affinity: 'left' });
  assert.deepEqual(pos, { positionToken: token('pos'), offset: 3, affinity: 'left' });
  assert.ok(Object.isFrozen(pos));
  assert.throws(() => annotatedTextPosition({ positionToken: 'short', offset: 0, affinity: 'left' }), /must be \{ positionToken, offset, affinity \}/);
  assert.throws(() => annotatedTextPosition({ positionToken: token('pos'), offset: -1, affinity: 'left' }), /must be/);
  assert.throws(() => annotatedTextPosition({ positionToken: token('pos'), offset: 0, affinity: 'middle' }), /must be/);
  assert.throws(() => annotatedTextPosition({ positionToken: token('pos'), offset: 0, affinity: 'left', extra: 1 }), /must be/);
});

test('builder rejects a reversed same-token range at build time (A-F9)', () => {
  assert.throws(() => builder(ClientDocument, ClientDocument.body, {
    kind: 'text.delete', id: 'doc-1', authoring,
    from: annotatedTextPosition({ positionToken: token('same'), offset: 5, affinity: 'left' }),
    to: annotatedTextPosition({ positionToken: token('same'), offset: 2, affinity: 'right' }),
  }), /start offset 5 is after end offset 2/);
  const ok = builder(ClientDocument, ClientDocument.body, {
    kind: 'text.delete', id: 'doc-1', authoring,
    from: { positionToken: token('p1'), offset: 5, affinity: 'left' },
    to: { positionToken: token('p2'), offset: 2, affinity: 'right' },
  });
  assert.equal(ok.payload.edit.kind, 'text.delete');
});

test('server annotatedTextAction matches the pure builder on representative blockless operations', () => {
  const commands = [
    {
      kind: 'text.insert', id: 'doc-1', authoring,
      at: { positionToken: token('pos'), offset: 0, affinity: 'right' }, text: 'hello',
    },
    {
      kind: 'text.delete', id: 'doc-1', authoring,
      from: { positionToken: token('p1'), offset: 0, affinity: 'left' },
      to: { positionToken: token('p2'), offset: 1, affinity: 'right' },
    },
    {
      kind: 'text.replace', id: 'doc-1', authoring,
      from: { positionToken: token('p1'), offset: 0, affinity: 'left' },
      to: { positionToken: token('p2'), offset: 1, affinity: 'right' },
      text: 'x',
    },
    {
      kind: 'annotation.apply', id: 'doc-1', authoring,
      annotation: { id: 'ann-1', family: 'coding', fields: { value: 'x' } },
      from: { positionToken: token('p1'), offset: 0, affinity: 'left' },
      to: { positionToken: token('p2'), offset: 5, affinity: 'right' },
    },
    {
      kind: 'annotation.remove', id: 'doc-1', authoring,
      annotationId: 'ann-1',
    },
    {
      // #174: semantic atomic update — fields only, and fields + range.
      kind: 'annotation.update', id: 'doc-1', authoring,
      annotationId: 'ann-1',
      fields: { value: 'y' },
    },
    {
      kind: 'annotation.update', id: 'doc-1', authoring,
      annotationId: 'ann-1',
      fields: { value: 'z' },
      from: { positionToken: token('p3'), offset: 2, affinity: 'left' },
      to: { positionToken: token('p4'), offset: 7, affinity: 'right' },
    },
  ];
  for (const command of commands) {
    assert.deepEqual(
      serverAction(Document, Document.body, command),
      builder(ClientDocument, ClientDocument.body, command),
      command.kind,
    );
  }
});

test('pure builder serves the package contract (v9, no scope) on the client handle', () => {
  const request = builder(ClientDocument, ClientDocument.body, {
    kind: 'text.insert', id: 'doc-1', authoring,
    at: { positionToken: token('pos'), offset: 0, affinity: 'right' }, text: 'hello',
  });
  assert.equal(request.payload.version, 9);
  assert.equal('scope' in request, false);
  assert.deepEqual(request, serverAction(Document, Document.body, {
    kind: 'text.insert', id: 'doc-1', authoring,
    at: { positionToken: token('pos'), offset: 0, affinity: 'right' }, text: 'hello',
  }));
});

test('pure builder throws on a non-annotatedText field', () => {
  assert.throws(
    () => builder(ClientDocument, ClientDocument.fields.project, {
      kind: 'text.insert', id: 'doc-1', authoring,
      at: { positionToken: token('pos'), offset: 0, affinity: 'right' }, text: 'hello',
    }),
    /field must be an annotatedText field handle|not an annotatedText field/,
  );
});

test('builder has zero import statements (browser serve-safe)', () => {
  const source = readFileSync(fileURLToPath(new URL('../build/annotated-text-action-builder.mjs', import.meta.url)), 'utf8');
  for (const line of source.split('\n')) {
    assert.ok(!line.startsWith('import '), `unexpected import: ${line}`);
  }
});

test('HTTP path constant serves the pure builder', () => {
  // The SDK route family owns the served path; assert the pathname
  // constant there (the barrel comment that used to carry this string
  // is stripped by the emitter and proved nothing).
  const routes = readFileSync(fileURLToPath(new URL('../build/http-routes-sdk.mjs', import.meta.url)), 'utf8');
  assert.match(routes, /\/workbench-annotated-text-action\.mjs/);
});
