// Client `paste()` — annotation-aware paste dispatch.
// session.paste({ at, text, annotation: { family, fields } }) must:
//  1. project the pasted text optimistically (same as an insert);
//  2. dispatch ONE `annotation.paste` edit (never a plain text.insert, never
//     coalesced into a typing burst — the burst combiner would drop the
//     annotation sidecar);
//  3. fail closed on empty text / missing family without dispatching.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { JSDOM } from 'jsdom';

import { annotatedText, annotation, entity, ref } from '../build/index.mjs';
import workbench, {
  durableHistory, everyone, executeDDL, executeFrameworkDDL, grant, read, scope, write,
} from '../build/internal.mjs';
import { tryBuildAnnotatedTextFoldEnvelopes } from '../build/annotated-text-fold-envelope.mjs';
import { projectAnnotatedTextSnapshot } from '../build/annotated-text-snapshot.mjs';
import { ensureStream, ensureLease, hashClientNonce } from '../build/annotated-text-authoring-stream.mjs';
import {
  importTextToFamily, textFamilyCheckpoint, applyTextOperation, materializeText,
  restoreTextFamily, textOperationForOffsetEdit,
} from '../public/workbench-annotated-text-continuous.mjs';
import { resolveRangeOffsets } from '../public/workbench-annotated-text-snapshot.mjs';
import { bindAnnotatedTextEditor, createAnnotatedTextHttpSession, materializeAnnotatedTextSnapshot } from '../public/workbench-annotated-browser.mjs';
import { text as textField } from '../build/field.mjs';
import { withAuthoringBinding } from './annotated-text-authoring-fixture.mjs';

const Document = entity('PasteClientDoc', {
  project: ref('Project'), owner: ref('User'),
  body: annotatedText({ project: 'project', owner: 'owner', annotations: [annotation('note')] }),
});

function token(label) {
  return `${label}${'x'.repeat(43)}`.slice(0, 43);
}

function authoringEnvelope(cursor, family) {
  return {
    version: 1, stream: token('stream'), lease: token('lease'), snapshot: token(`snapshot${cursor}`),
    acknowledgementFence: cursor, positionFrames: [{ positionToken: token(`position${cursor}`) }],
    ...(family ? { family } : {}),
  };
}

function seedHelloWorld() {
  return importTextToFamily('d1', 'a'.repeat(32), 'hello world');
}

/** Recursively find the first object with kind === `wanted`. */
function findEditKind(value, wanted) {
  if (!value || typeof value !== 'object') return null;
  if (value.kind === wanted) return value;
  for (const entry of Object.values(value)) {
    const found = findEditKind(entry, wanted);
    if (found) return found;
  }
  return null;
}

/** Recursively find the first object with kind === 'annotation.paste'. */
function findPasteEdit(value) {
  return findEditKind(value, 'annotation.paste');
}

async function bootSession(options = {}) {
  void options;
  const baseFamily = seedHelloWorld();
  const sources = [];
  const posts = [];
  const mints = [];
  let number = 0;
  const session = createAnnotatedTextHttpSession({
    baseUrl: 'https://example.test/live-delivery',
    context: { entity: Document, field: Document.body, documentId: 'd1' },
    historySession: 'tab-a',
    createActionId: () => { const id = `action-${mints.length}`; mints.push(id); return id; },
    fetchImpl: async (url, fetchOptions) => {
      if (fetchOptions?.method === 'POST') {
        if (url.includes('/authoring/ack')) return { ok: true, status: 200, json: async () => ({ ok: true }) };
        posts.push(typeof fetchOptions.body === 'string' ? fetchOptions.body : JSON.stringify(fetchOptions.body));
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      const cursor = ++number;
      return {
        ok: true, status: 200,
        json: async () => ({
          kind: 'snapshot',
          snapshot: {
            body: {
              kind: 'workbench.annotatedText.recipient', version: 2,
              text: 'hello world', ranges: [], annotations: [], orphans: [], measurements: [],
            },
          },
          cursor,
          authoring: authoringEnvelope(cursor, textFamilyCheckpoint(baseFamily)),
        }),
      };
    },
    eventSourceFactory: () => {
      const source = { close() {}, onmessage: null, onerror: null };
      sources.push(source);
      return source;
    },
  });
  await session.ready;
  return { session, sources, posts, mints, baseFamily };
}

test('paste projects text optimistically and dispatches one annotation.paste edit', async (t) => {
  const { session, posts } = await bootSession();
  t.after(() => session.close());

  const pending = session.paste({
    at: { offset: 6, affinity: 'right' },
    text: 'zz',
    annotation: { family: 'note', fields: {} },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(session.document.text, 'hello zzworld');

  assert.equal(posts.length, 1);
  const edit = findPasteEdit(JSON.parse(posts[0]));
  assert.ok(edit, 'dispatched action carries an annotation.paste edit');
  assert.equal(edit.text, 'zz');
  assert.equal(edit.annotation.family, 'note');
  assert.deepEqual(edit.at.offset, 6);
  session.close();
  await pending;
});

test('paste never coalesces into an open typing burst', async (t) => {
  const { session, sources, posts, mints, baseFamily } = await bootSession();
  // Harden against mid-test assertion throws: pending ops reject at close.
  let typing = null;
  let pasting = null;
  t.after(async () => { session.close(); await Promise.allSettled([typing, pasting]); });

  // A mutationId-less insert opens a typing burst (no dispatch yet: the idle
  // window is 75ms by default).
  typing = session.insert({ at: { offset: 5, affinity: 'right' }, text: '!' });
  typing.catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(posts.length, 0, 'burst holds the insert');
  assert.equal(mints.length, 1, 'burst minted its action identity');

  // The paste must flush the burst instead of merging into it: the burst
  // combiner only carries { at, text } and would drop the annotation sidecar.
  pasting = session.paste({
    at: { offset: 6, affinity: 'right' },
    text: 'zz',
    annotation: { family: 'note', fields: {} },
  });
  pasting.catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(posts.length, 1, 'paste flushed the burst into its own dispatch');
  const burstEdit = findEditKind(JSON.parse(posts[0]), 'text.insert');
  assert.ok(burstEdit, 'flushed burst dispatches as text.insert');
  assert.equal(burstEdit.text, '!', 'burst text is unextended by the paste');
  assert.equal(mints.length, 2, 'paste minted its own action identity');

  // Settle the burst with its OWN fold echo (matched by action identity):
  // the queued paste must then dispatch as its own annotation.paste op.
  // (A foreign edit here would correctly fail the paste closed — offsets
  // captured against the old base can't be trusted — so the echo must
  // reflect the burst's own insert.)
  const ownEchoInsert = textOperationForOffsetEdit(
    baseFamily, { kind: 'text.insert', at: { offset: 5, affinity: 'right' }, text: '!' }, 'b'.repeat(32), 2,
  );
  const nextFamily = applyTextOperation(baseFamily, ownEchoInsert);
  sources[0].onmessage({ data: JSON.stringify([{
    type: 'event', entity: 'Project', id: 'p1', seq: 2, seqSpan: [2, 2],
    event: { type: 'PasteClientDoc.body.operated', scope: 'Project:p1', seq: 2, actionId: mints[0] },
    fold: {
      kind: 'annotatedText', version: 5, field: 'body', baseCursor: 1, fence: 2,
      text: { reducer: 'workbench.text', operations: [ownEchoInsert] },
      projection: { text: materializeText(nextFamily) },
      dispositions: [],
      familyElementCount: Object.keys(nextFamily.checkpoint.elements).length,
      authoring: {
        acknowledgementFence: 2,
        stream: token('stream'), lease: token('lease'), snapshot: token('snapshot2'),
        positionFrames: [{ positionToken: token('position2') }],
      },
    },
  }]) });
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(posts.length, 2, 'paste dispatched after the burst settled');
  const pasteEdit = findPasteEdit(JSON.parse(posts[1]));
  assert.ok(pasteEdit, 'second dispatch carries the annotation.paste edit');
  assert.equal(pasteEdit.text, 'zz');
  assert.equal(pasteEdit.annotation.family, 'note');
});

test('paste fails closed on empty text or missing family without dispatching', async (t) => {
  const { session, posts } = await bootSession();
  t.after(() => session.close());

  const empty = await session.paste({ at: { offset: 6, affinity: 'right' }, text: '', annotation: { family: 'note' } });
  assert.equal(empty.ok, false);
  const noFamily = await session.paste({ at: { offset: 6, affinity: 'right' }, text: 'zz', annotation: {} });
  assert.equal(noFamily.ok, false);
  const noPosition = await session.paste({ at: { offset: -1, affinity: 'right' }, text: 'zz', annotation: { family: 'note' } });
  assert.equal(noPosition.ok, false);
  assert.equal(posts.length, 0, 'no dispatch for invalid paste input');
  assert.equal(session.document.text, 'hello world');
});

// The shipped editor is the authoring surface users actually paste into:
// copying an annotated run and pasting it elsewhere in the document must
// dispatch ONE `annotation.paste` through the session (never the plain
// buffered replace path), and the confirmed delivery must converge the
// editor to a fresh annotation carrying the copied fields under a fresh id.
test('editor copy then paste dispatches annotation.paste and converges to the fresh annotation', async (t) => {
  const PasteDoc = entity('PasteEditorDoc', {
    project: ref('Project'),
    owner: ref('User', { role: 'owner' }),
    body: annotatedText({
      project: 'project',
      owner: 'owner',
      annotations: [annotation('note', { fields: { label: textField() } })],
    }),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  const PasteProject = entity('Project', {
    owner: ref('User', { role: 'owner' }),
    grant: [scope(() => everyone()).can(() => grant(read, write))],
  });
  const db = new DatabaseSync(':memory:');
  executeFrameworkDDL(db);
  db.exec('CREATE TABLE User (id TEXT PRIMARY KEY)');
  db.exec("INSERT INTO User (id) VALUES ('u1')");
  executeDDL(PasteProject, db);
  db.exec("INSERT INTO Project (id, owner) VALUES ('p1', 'u1')");
  executeDDL(PasteDoc, db);
  const app = workbench({
    db,
    entities: [PasteProject, PasteDoc],
    history: durableHistory({ authorize: () => true, actions: {} }),
  });
  await app.start();
  await app.ready;
  t.after(async () => { await app.shutdown(); db.close(); });
  const created = await app.dispatch({
    actionId: 'create', type: 'PasteEditorDoc.create',
    payload: { id: 'd1', project: 'p1', owner: 'u1', body: { version: 1, blocks: [{ text: 'hello world' }] } },
    principal: { id: 'u1' },
  });
  assert.equal(created.ok, true, created.failure?.message);

  const bind = () => withAuthoringBinding({
    db, entity: PasteDoc, Document: PasteDoc,
    row: db.prepare('SELECT * FROM PasteEditorDoc WHERE id = ?').get('d1'),
    principal: { id: 'u1' }, fieldName: 'body', descriptor: PasteDoc.fields.body,
  });
  const auth = await bind();
  const applied = await app.dispatch({
    actionId: 'seed-apply', principal: { id: 'u1' }, scope: 'Project:p1',
    type: 'PasteEditorDoc.body.operation',
    payload: {
      version: 9, id: 'd1',
      authoring: { version: 1, stream: auth.streamToken, lease: auth.leaseToken, mutationId: 'seed-apply' },
      edit: {
        kind: 'annotation.apply',
        annotation: { id: 'c1', family: 'note', fields: { label: 'important' } },
        from: { positionToken: auth.documentPositionToken, offset: 6, affinity: 'left' },
        to: { positionToken: auth.documentPositionToken, offset: 11, affinity: 'right' },
      },
    },
  });
  assert.equal(applied.ok, true, applied.failure?.message);

  const sources = [];
  const dispatched = [];
  let clientNonce;
  let bootstrapCursor;
  let releaseEcho;
  let pasteActionNumber = 0;
  const echoHeld = new Promise((resolve) => { releaseEcho = resolve; });
  const session = createAnnotatedTextHttpSession({
    baseUrl: 'https://example.test/live-delivery',
    context: { entity: PasteDoc, field: PasteDoc.body, documentId: 'd1' },
    historySession: 'tab-a', createActionId: () => `paste-action-${pasteActionNumber += 1}`,
    fetchImpl: async (url, options) => {
      if (options?.method === 'POST') {
        if (url.includes('/authoring/ack')) {
          return { ok: true, status: 200, json: async () => ({ ok: true, acknowledgedThrough: bootstrapCursor }) };
        }
        const body = JSON.parse(options.body);
        dispatched.push(body);
        const result = await app.dispatch({
          actionId: body.actionId, type: body.type, payload: body.payload,
          scope: 'Project:p1', principal: { id: 'u1' },
        });
        assert.equal(result.ok, true, result.failure?.message);
        await echoHeld;
        return { ok: true, status: 200, json: async () => ({ ok: true, actionId: result.resultData.actionId, confirmedThrough: result.resultData.confirmedThrough }) };
      }
      clientNonce = new URL(url).searchParams.get('authoringClient');
      const row = db.prepare('SELECT * FROM PasteEditorDoc WHERE id = ?').get('d1');
      const prefix = 'PasteEditorDoc_body';
      const stream = ensureStream({ db, prefix, documentId: 'd1', principalType: 'principal', principalId: 'u1' });
      const lease = ensureLease({ db, prefix, streamId: stream.id, clientNonceHash: hashClientNonce(clientNonce) });
      const fence = db.prepare('SELECT lastSeq FROM _Cursor WHERE scope = ?').get('Project:p1')?.lastSeq ?? 0;
      const snapshot = await projectAnnotatedTextSnapshot({
        db, entity: PasteDoc, row, principal: { id: 'u1' },
        fieldName: 'body', descriptor: PasteDoc.fields.body,
        authoring: { streamToken: stream.id, leaseToken: lease.id, leaseId: stream.id, clientNonceHash: hashClientNonce(clientNonce), fence },
      });
      bootstrapCursor = snapshot.authoring.acknowledgementFence;
      const { authoring, ...snapshotBody } = snapshot;
      return { ok: true, status: 200, json: async () => ({ kind: 'snapshot', snapshot: { body: snapshotBody }, cursor: bootstrapCursor, authoring }) };
    },
    eventSourceFactory: () => {
      const source = { close() {}, onmessage: null, onerror: null };
      sources.push(source);
      return source;
    },
  });
  t.after(() => session.close());
  await session.ready;
  assert.equal(session.document.text, 'hello world');
  assert.deepEqual(session.document.annotations, [{ id: 'c1', family: 'note', fields: { label: 'important' }, owner: 'u1' }]);

  const dom = new JSDOM('<div id="editor"></div>');
  const element = dom.window.document.getElementById('editor');
  const errors = [];
  const binding = bindAnnotatedTextEditor({ element, session, onError: (error) => errors.push(error) });
  t.after(() => binding.close());
  assert.equal(element.querySelector('[data-annotation-families~="note"]')?.textContent, 'world');

  const selectOffsets = (from, to) => {
    const span = element.querySelector('[data-block-id="b"]');
    const walker = span.ownerDocument.createTreeWalker(span, 4);
    let acc = 0;
    let node;
    let start = null;
    let end = null;
    while ((node = walker.nextNode())) {
      const next = acc + node.data.length;
      if (start === null && from <= next) start = [node, from - acc];
      if (end === null && to <= next) end = [node, to - acc];
      acc = next;
    }
    const range = dom.window.document.createRange();
    range.setStart(start[0], start[1]);
    range.setEnd(end[0], end[1]);
    const selection = dom.window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  };

  const waitFor = async (check, label) => {
    for (let i = 0; i < 100; i += 1) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`timed out waiting for ${label}`);
  };

  const operatedCount = () => db.prepare("SELECT count(*) AS n FROM _Log WHERE eventType = 'PasteEditorDoc.body.operated'").get().n;

  const settleLatest = async () => {
    const latestEvents = db.prepare("SELECT * FROM _Log WHERE eventType = 'PasteEditorDoc.body.operated' ORDER BY seq").all();
    const latestEvent = latestEvents[latestEvents.length - 1];
    const foldDocumentNow = {
      entity: PasteDoc, fieldName: 'body', descriptor: PasteDoc.fields.body,
      documentId: 'd1', clientNonce,
    };
    const latestEnvelope = await tryBuildAnnotatedTextFoldEnvelopes(
      { event: { ...latestEvent, data: JSON.parse(latestEvent.eventData) }, scope: 'Project:p1', principal: { id: 'u1' }, db, document: foldDocumentNow },
      { db, document: foldDocumentNow },
    );
    sources[0].onmessage({ data: JSON.stringify(latestEnvelope) });
    releaseEcho();
  };

  // Copy the annotated run: the editor captures the one covering annotation
  // (family + copied fields, never the source annotation id) beside the
  // plain text the browser itself writes.
  selectOffsets(6, 11);
  const clipboard = {
    data: {},
    setData(type, value) { this.data[type] = value; },
    getData(type) { return this.data[type] ?? ''; },
  };
  const copyEvent = new dom.window.Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(copyEvent, 'clipboardData', { value: clipboard });
  element.dispatchEvent(copyEvent);
  assert.deepEqual(
    JSON.parse(clipboard.data['application/x-workbench-annotated-text-annotation']),
    { text: 'world', annotation: { family: 'note', fields: { label: 'important' } } },
  );

  // Paste at the document start: ONE annotation.paste dispatch through the
  // session, optimistic text, caret after the pasted run.
  selectOffsets(0, 0);
  const pasteEvent = new dom.window.InputEvent('beforeinput', {
    bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: null,
  });
  Object.defineProperty(pasteEvent, 'dataTransfer', {
    value: { getData: (type) => (type === 'text/plain' ? 'world' : (clipboard.data[type] ?? '')) },
  });
  element.dispatchEvent(pasteEvent);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(dispatched.length, 1, 'paste dispatched exactly once');
  const edit = findPasteEdit(dispatched[0]);
  assert.ok(edit, 'dispatched action carries an annotation.paste edit');
  assert.equal(edit.text, 'world');
  assert.equal(edit.at.offset, 0);
  assert.deepEqual(edit.annotation, { family: 'note', fields: { label: 'important' } });
  assert.equal(findEditKind(dispatched[0], 'text.insert'), null, 'paste never falls back to a plain insert');
  assert.equal(session.document.text, 'worldhello world');
  assert.equal(binding.getSelection()?.from.offset, 5, 'caret sits after the pasted run');

  // Deliver the REAL envelope the server builds for the committed paste
  // event, then release the held receipt so settlement resolves through it.
  const events = db.prepare("SELECT * FROM _Log WHERE eventType = 'PasteEditorDoc.body.operated' ORDER BY seq").all();
  const committedEvent = events[events.length - 1];
  const foldDocument = {
    entity: PasteDoc, fieldName: 'body', descriptor: PasteDoc.fields.body,
    documentId: 'd1', clientNonce,
  };
  const envelope = await tryBuildAnnotatedTextFoldEnvelopes(
    { event: { ...committedEvent, data: JSON.parse(committedEvent.eventData) }, scope: 'Project:p1', principal: { id: 'u1' }, db, document: foldDocument },
    { db, document: foldDocument },
  );
  sources[0].onmessage({ data: JSON.stringify(envelope) });
  releaseEcho();
  await new Promise((resolve) => setTimeout(resolve, 60));

  // Converged: exactly a fresh authorized snapshot — the pasted run carries
  // a FRESH annotation id with the copied fields, over the pasted range.
  const row = db.prepare('SELECT * FROM PasteEditorDoc WHERE id = ?').get('d1');
  const freshRecipient = await projectAnnotatedTextSnapshot({
    db, entity: PasteDoc, row, principal: { id: 'u1' },
    fieldName: 'body', descriptor: PasteDoc.fields.body, mintBasis: false,
  });
  const freshFamily = restoreTextFamily(JSON.parse(
    db.prepare('SELECT family_checkpoint FROM PasteEditorDoc_body_state WHERE document_id = ?').get('d1').family_checkpoint,
  ));
  const fresh = materializeAnnotatedTextSnapshot(freshRecipient, PasteDoc.body, { family: freshFamily });
  assert.equal(session.document.text, fresh.text);
  assert.deepEqual(session.document.ranges, fresh.ranges);
  assert.deepEqual(session.document.annotations, fresh.annotations);
  assert.deepEqual(session.document.orphans, fresh.orphans);
  assert.deepEqual(session.document.measurements, fresh.measurements);
  const pasted = session.document.annotations.find((candidate) => candidate.id !== 'c1');
  assert.ok(pasted, 'a fresh annotation landed for the pasted run');
  assert.equal(pasted.family, 'note');
  assert.deepEqual(pasted.fields, { label: 'important' });
  const pastedRange = session.document.ranges.find((range) => range.annotationId === pasted.id);
  assert.deepEqual(resolveRangeOffsets(pastedRange, session.family), { annotationId: pasted.id, start: 0, end: 5 });
  const marked = [...element.querySelectorAll('[data-annotation-families~="note"]')].map((node) => node.textContent).sort();
  assert.deepEqual(marked, ['world', 'world']);

  // Cross-app stale-capture case (adversarial review P2 on #367): copy the
  // annotated run (the binding captures it), then paste a READABLE plain
  // "world" whose dataTransfer carries no custom payload — the clipboard was
  // overwritten outside this binding, so the current clipboard is
  // authoritative and the stale capture must not annotate the paste.
  const annotationsBeforePlain = structuredClone(session.document.annotations);
  selectOffsets(0, 5);
  const recopyEvent = new dom.window.Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(recopyEvent, 'clipboardData', { value: clipboard });
  element.dispatchEvent(recopyEvent);
  assert.deepEqual(
    JSON.parse(clipboard.data['application/x-workbench-annotated-text-annotation']),
    { text: 'world', annotation: { family: 'note', fields: { label: 'important' } } },
  );
  selectOffsets(16, 16);
  const plainPasteEvent = new dom.window.InputEvent('beforeinput', {
    bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: null,
  });
  Object.defineProperty(plainPasteEvent, 'dataTransfer', {
    value: {
      types: ['text/plain'],
      getData: (type) => (type === 'text/plain' ? 'world' : ''),
    },
  });
  const plainEventsBefore = operatedCount();
  element.dispatchEvent(plainPasteEvent);
  await waitFor(() => dispatched.length >= 2, 'plain paste dispatch');
  assert.equal(findPasteEdit(dispatched[1]), null, 'readable plain paste never dispatches annotation.paste from the stale capture');
  await waitFor(() => operatedCount() > plainEventsBefore, 'plain paste commit');
  await settleLatest();
  await waitFor(() => session.document.text === 'worldhello worldworld', 'plain paste convergence');
  assert.deepEqual(session.document.annotations, annotationsBeforePlain, 'plain paste creates no annotation');
  await waitFor(() => element.getAttribute('aria-busy') === 'false', 'editor idle after plain paste');

  // Fallback case: the paste carries no readable dataTransfer at all
  // (jsdom-style absent transfer, text rides on event.data), so the
  // in-binding copy capture still applies and annotates the paste.
  selectOffsets(0, 5);
  const fallbackCopyEvent = new dom.window.Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(fallbackCopyEvent, 'clipboardData', { value: clipboard });
  element.dispatchEvent(fallbackCopyEvent);
  const annotationIdsBeforeFallback = new Set(session.document.annotations.map((candidate) => candidate.id));
  selectOffsets(21, 21);
  const fallbackPasteEvent = new dom.window.InputEvent('beforeinput', {
    bubbles: true, cancelable: true, inputType: 'insertFromPaste', data: 'world',
  });
  Object.defineProperty(fallbackPasteEvent, 'dataTransfer', { value: null });
  const fallbackEventsBefore = operatedCount();
  element.dispatchEvent(fallbackPasteEvent);
  await waitFor(() => dispatched.length >= 3, 'fallback paste dispatch');
  const fallbackEdit = findPasteEdit(dispatched[2]);
  assert.ok(fallbackEdit, 'unreadable-transfer paste still dispatches annotation.paste from the capture');
  assert.equal(fallbackEdit.text, 'world');
  assert.equal(fallbackEdit.at.offset, 21);
  assert.deepEqual(fallbackEdit.annotation, { family: 'note', fields: { label: 'important' } });
  assert.equal('id' in fallbackEdit.annotation, false, 'capture never carries the source annotation id');
  await waitFor(() => operatedCount() > fallbackEventsBefore, 'fallback paste commit');
  await settleLatest();
  await waitFor(() => session.document.text === 'worldhello worldworldworld' && session.document.annotations.length === 3, 'fallback paste convergence');
  const fallbackPasted = session.document.annotations.find((candidate) => !annotationIdsBeforeFallback.has(candidate.id));
  assert.ok(fallbackPasted, 'fallback paste landed a fresh annotation');
  assert.deepEqual(fallbackPasted.fields, { label: 'important' });
  const fallbackRange = session.document.ranges.find((range) => range.annotationId === fallbackPasted.id);
  assert.deepEqual(resolveRangeOffsets(fallbackRange, session.family), { annotationId: fallbackPasted.id, start: 21, end: 26 });
  const markedAfterFallback = [...element.querySelectorAll('[data-annotation-families~="note"]')].map((node) => node.textContent).sort();
  assert.deepEqual(markedAfterFallback, ['world', 'world', 'world']);
  assert.deepEqual(errors, []);
});
