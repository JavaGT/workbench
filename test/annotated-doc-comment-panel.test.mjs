// annotated-doc-comment-panel.test.mjs — regression tests for the
// annotated-doc demo comment panel (issue #259): long quotes keep a full-text
// recovery surface, a comment whose thread has not loaded yet renders a
// loading fallback instead of blank metadata, and the page refreshes comment
// threads on live session renders (foreign comments included), not only on a
// local add. The panel logic under test lives in
// projects/annotated-doc/public/comment-panel.mjs, which index.html imports;
// these tests drive that module directly under jsdom — no server, no browser.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { JSDOM } from 'jsdom';

import {
  annotationQuote,
  createCommentPanel,
  fullAnnotationQuote,
  needsCommentThreadRefresh,
} from '../projects/annotated-doc/public/comment-panel.mjs';

const PAGE = new URL('../projects/annotated-doc/public/index.html', import.meta.url);

function panelFixture() {
  const dom = new JSDOM(
    '<!doctype html><body>'
    + '<div id="editor"></div>'
    + '<div id="annotations"></div><p id="annotations-empty"></p>'
    + '<div id="codes"></div><p id="codes-empty"></p>'
    + '</body>',
  );
  globalThis.document = dom.window.document;
  const panel = createCommentPanel({
    editorEl: dom.window.document.getElementById('editor'),
    annotationsEl: dom.window.document.getElementById('annotations'),
    emptyEl: dom.window.document.getElementById('annotations-empty'),
    codesEl: dom.window.document.getElementById('codes'),
    codesEmptyEl: dom.window.document.getElementById('codes-empty'),
    getEditorBinding: () => null,
  });
  return { panel, document: dom.window.document };
}

function snapshotWith(annotations, ranges, text) {
  return { annotations, ranges, text };
}

// The quote is the card's classless <p>; the thread body is <p class="annotation-body">.
function quoteOf(card) {
  return card.querySelector('p:not(.annotation-body)');
}

test('annotationQuote truncates at 72 chars; fullAnnotationQuote keeps the whole quote', () => {
  const text = 'x'.repeat(100);
  const snapshot = snapshotWith(
    [{ id: 'c1', family: 'comment', fields: { color: '#fef08a' } }],
    [{ annotationId: 'c1', start: 0, end: 100 }],
    text,
  );
  assert.equal(annotationQuote(snapshot, 'c1'), `${'x'.repeat(69)}...`);
  assert.equal(fullAnnotationQuote(snapshot, 'c1'), text);
  assert.equal(annotationQuote(snapshot, 'missing'), '');
  assert.equal(fullAnnotationQuote(snapshot, 'missing'), '');
});

test('a long comment quote carries the full quote in its title', () => {
  const { panel, document } = panelFixture();
  const text = 'hello '.repeat(30); // 180 chars, sliced in the card
  const snapshot = snapshotWith(
    [{ id: 'c1', family: 'comment', fields: { color: '#fef08a', resolved: false } }],
    [{ annotationId: 'c1', start: 0, end: text.length }],
    text,
  );
  panel.renderAnnotations(snapshot, {
    threads: [{ annotationId: 'c1', body: 'a body', author: 'demo' }],
  });
  const quote = quoteOf(document.querySelector('.annotation-card'));
  assert.equal(quote.textContent, `${text.slice(0, 69)}...`);
  assert.equal(quote.title, text, 'sliced quote must expose the full text via title');
});

test('a short comment quote has no title (nothing was sliced)', () => {
  const { panel, document } = panelFixture();
  const snapshot = snapshotWith(
    [{ id: 'c1', family: 'comment', fields: { color: '#fef08a', resolved: false } }],
    [{ annotationId: 'c1', start: 0, end: 5 }],
    'short',
  );
  panel.renderAnnotations(snapshot, {
    threads: [{ annotationId: 'c1', body: 'a body', author: 'demo' }],
  });
  const quote = quoteOf(document.querySelector('.annotation-card'));
  assert.equal(quote.textContent, 'short');
  assert.equal(quote.title, '');
});

test('a long applied-code quote carries the full quote in its title', () => {
  const { panel, document } = panelFixture();
  const text = 'y'.repeat(90);
  const snapshot = snapshotWith(
    [{ id: 'k1', family: 'code', fields: { code: 'code-1' } }],
    [{ annotationId: 'k1', start: 0, end: text.length }],
    text,
  );
  panel.renderCodes(snapshot, { codebook: [{ id: 'code-1', name: 'Question', color: '#bbf7d0' }] });
  const quote = document.querySelector('.code-card p');
  assert.equal(quote.textContent, `${'y'.repeat(69)}...`);
  assert.equal(quote.title, text, 'sliced code quote must expose the full text via title');
});

test('a comment whose thread has not loaded renders a loading fallback, not blank metadata', () => {
  const { panel, document } = panelFixture();
  const snapshot = snapshotWith(
    [{ id: 'c1', family: 'comment', fields: { color: '#fef08a', resolved: false } }],
    [{ annotationId: 'c1', start: 0, end: 5 }],
    'short',
  );
  panel.renderAnnotations(snapshot, { threads: [] });
  const card = document.querySelector('.annotation-card');
  assert.ok(card, 'card still renders');
  assert.match(card.querySelector('strong').textContent, /Comment 1/, 'label fallback present');
  assert.match(card.textContent, /loading/i, 'loading-context fallback present');
  assert.doesNotMatch(card.textContent, /by undefined/);
});

test('a comment with a loaded thread renders its body and author, with no fallback', () => {
  const { panel, document } = panelFixture();
  const snapshot = snapshotWith(
    [{ id: 'c1', family: 'comment', fields: { color: '#fef08a', resolved: false } }],
    [{ annotationId: 'c1', start: 0, end: 5 }],
    'short',
  );
  panel.renderAnnotations(snapshot, {
    threads: [{ annotationId: 'c1', body: 'the body', author: 'demo' }],
  });
  const card = document.querySelector('.annotation-card');
  assert.match(card.textContent, /the body/);
  assert.match(card.textContent, /by demo/);
  assert.doesNotMatch(card.textContent, /loading/i);
});

test('needsCommentThreadRefresh detects comment annotations with no loaded thread', () => {
  const comment = { id: 'c1', family: 'comment', fields: {} };
  const code = { id: 'k1', family: 'code', fields: {} };
  const withComment = snapshotWith([comment], [], '');
  assert.equal(needsCommentThreadRefresh(withComment, []), true, 'unknown comment thread needs a refresh');
  assert.equal(
    needsCommentThreadRefresh(withComment, [{ annotationId: 'c1' }]),
    false,
    'loaded comment thread needs no refresh',
  );
  assert.equal(needsCommentThreadRefresh(snapshotWith([code], [], ''), []), false, 'code annotations never refresh threads');
  assert.equal(needsCommentThreadRefresh(snapshotWith([], [], ''), []), false);
  assert.equal(needsCommentThreadRefresh(null, []), false);
  assert.equal(needsCommentThreadRefresh(undefined, undefined), false);
});

test('annotated-doc page refreshes comment threads from the live session render path', () => {
  const html = readFileSync(PAGE, 'utf-8');
  assert.match(html, /from '\/comment-panel\.mjs'/, 'page must import the tested panel module');
  assert.match(html, /session\.subscribe\(renderSession\)/, 'live session renders go through renderSession');
  assert.match(html, /needsCommentThreadRefresh\(/, 'render path must ask whether threads are missing');
  // Definition plus at least two call sites: the local add and the live
  // (foreign-event) refresh path.
  const refreshSites = html.match(/refreshCommentThreads\(\)/g) ?? [];
  assert.ok(refreshSites.length >= 3, `expected definition + local + live refresh sites, found ${refreshSites.length}`);
});
