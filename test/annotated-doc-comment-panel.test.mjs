// annotated-doc-comment-panel.test.mjs — regression tests for the
// annotated-doc demo comment panel (issue #259): long quotes keep a full-text
// recovery surface, a comment whose thread has not loaded yet renders a
// loading fallback instead of blank metadata, and the page refreshes comment
// threads on live session renders (foreign comments included), not only on a
// local add. The refresh-gate tests pin the mid-fetch arrival race from
// #369. The panel logic under test lives in
// projects/annotated-doc/public/comment-panel.mjs, which index.html imports;
// these tests drive that module directly under jsdom — no server, no browser.
// The trailing static tests pin the host page theme/contrast contract from
// issue #255 (pinned light color-scheme, explicit button text color, and a
// placeholder token that clears 4.5:1), recomputed from the CSS values.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { JSDOM } from 'jsdom';

import {
  annotationQuote,
  commentIdsKeyFor,
  createCommentPanel,
  createCommentThreadRefreshGate,
  documentRangeOffsets,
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

test('anchored endpoint ranges resolve to offsets through the family projector', () => {
  const family = { replica: true };
  const project = (seenFamily, endpoint) => {
    assert.equal(seenFamily, family);
    return endpoint.offset;
  };
  // Stub endpoints carry their offset on a side field for the projector stub.
  const anchored = {
    annotationId: 'c1',
    start: { point: ['point', ['root'], 'right'], basisFrontier: [], offset: 6 },
    end: { point: ['point', ['root'], 'left'], basisFrontier: [], offset: 12 },
  };
  assert.deepEqual(documentRangeOffsets(anchored, family, project), { start: 6, end: 12 });
  assert.equal(documentRangeOffsets(anchored, null, project), null, 'no family, no guess');
  assert.equal(documentRangeOffsets(anchored, family, null), null, 'no projector, no guess');
  assert.deepEqual(
    documentRangeOffsets({ annotationId: 'c1', start: 6, end: 12 }, null, null),
    { start: 6, end: 12 },
    'offset ranges pass through without a family',
  );
  const snapshot = snapshotWith(
    [{ id: 'c1', family: 'comment', fields: { color: '#fef08a' } }],
    [anchored],
    'hello secret world',
  );
  assert.equal(fullAnnotationQuote(snapshot, 'c1', { family, projectEndpointToOffset: project }), 'secret');
  assert.equal(fullAnnotationQuote(snapshot, 'c1'), '', 'unresolved anchored range yields no quote');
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

function commentAnnotation(id) {
  return { id, family: 'comment', fields: { color: '#fef08a', resolved: false } };
}

test('thread-refresh gate starts a fetch for c2 when it arrives during the c1 fetch (#369 race)', () => {
  const gate = createCommentThreadRefreshGate();
  const docC1 = snapshotWith([commentAnnotation('c1')], [], '');
  const docC1C2 = snapshotWith([commentAnnotation('c1'), commentAnnotation('c2')], [], '');
  assert.equal(
    gate.tryStart(commentIdsKeyFor(docC1), { needsRefresh: needsCommentThreadRefresh(docC1, []) }),
    true,
    'first render starts the c1 fetch',
  );
  assert.equal(
    gate.tryStart(commentIdsKeyFor(docC1C2), { inFlight: true, needsRefresh: true }),
    false,
    'render during the flight starts no second fetch',
  );
  // The c1 fetch lands with only c1 loaded; the completion re-check must
  // start a second fetch covering c2 instead of treating its key as done.
  assert.equal(
    gate.tryStart(commentIdsKeyFor(docC1C2), {
      needsRefresh: needsCommentThreadRefresh(docC1C2, [{ annotationId: 'c1' }]),
    }),
    true,
    'completion re-check starts a fetch covering c2',
  );
  assert.equal(
    gate.tryStart(commentIdsKeyFor(docC1C2), { needsRefresh: true }),
    false,
    'the same comment set does not fetch again',
  );
});

test('thread-refresh gate reset after a failed fetch lets the next render retry', () => {
  const gate = createCommentThreadRefreshGate();
  const doc = snapshotWith([commentAnnotation('c1')], [], '');
  const key = commentIdsKeyFor(doc);
  assert.equal(gate.tryStart(key, { needsRefresh: true }), true);
  assert.equal(gate.tryStart(key, { needsRefresh: true }), false, 'no duplicate fetch for the same set');
  gate.reset();
  assert.equal(gate.tryStart(key, { needsRefresh: true }), true, 'reset re-arms the same set for retry');
});

test('thread-refresh gate does not consume the key when no refresh is needed', () => {
  const gate = createCommentThreadRefreshGate();
  const doc = snapshotWith([commentAnnotation('c1')], [], '');
  const key = commentIdsKeyFor(doc);
  assert.equal(gate.tryStart(key, { needsRefresh: false }), false);
  assert.equal(gate.tryStart(key, { needsRefresh: true }), true, 'a later need still starts the fetch');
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

// --- Host theme/contrast contract (#255) ---------------------------------
// Static assertions over index.html: the palette is fixed-light, so the host
// must pin `color-scheme: light` (UA selects/buttons then render light even
// under a dark OS preference), buttons must set an explicit text `color`
// next to their panel `background`, and the empty-editor placeholder must
// use a token clearing 4.5:1 on the editor panel. Ratios are recomputed
// here from the hex values actually declared in the page.

function hexChannels(hex) {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? [...raw].map((ch) => ch + ch).join('') : raw;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
}

function relativeLuminance(hex) {
  const [r, g, b] = hexChannels(hex).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex, bgHex) {
  const [hi, lo] = [relativeLuminance(fgHex), relativeLuminance(bgHex)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

function rootToken(html, name) {
  const found = html.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,8})`));
  assert.ok(found, `expected a --${name} hex token in the host page`);
  return found[1];
}

function resolveCssColor(value, html) {
  const trimmed = value.trim();
  const varFound = trimmed.match(/^var\(--([\w-]+)\)$/);
  if (varFound) return rootToken(html, varFound[1]);
  assert.match(trimmed, /^#[0-9a-fA-F]{3,8}$/, `expected a hex or var() color, got ${trimmed}`);
  return trimmed;
}

function ruleBody(html, pattern) {
  const found = html.match(pattern);
  assert.ok(found, `expected a CSS rule matching ${pattern}`);
  return found[1];
}

test('annotated-doc host pins color-scheme to light over its fixed-light palette (#255)', () => {
  const html = readFileSync(PAGE, 'utf-8');
  assert.match(html, /:root\s*\{[^}]*color-scheme:\s*light\s*;/, 'host must pin color-scheme: light');
  assert.doesNotMatch(html, /color-scheme:\s*light\s+dark/, 'host must not declare dark support over a fixed-light palette');
  assert.doesNotMatch(html, /prefers-color-scheme:\s*dark/, 'no dark token overrides may sneak back in');
});

test('annotated-doc buttons set an explicit text color on the panel background (#255)', () => {
  const html = readFileSync(PAGE, 'utf-8');
  const body = ruleBody(html, /^\s*button\s*\{([^}]*)\}/m);
  assert.match(body, /background:\s*var\(--panel\)/, 'base button rule keeps the panel background');
  const colorDecl = body.match(/(?:^|;)\s*color:\s*([^;]+);/);
  assert.ok(colorDecl, 'base button rule must set color alongside background');
  const fg = resolveCssColor(colorDecl[1], html);
  const bg = rootToken(html, 'panel');
  const ratio = contrastRatio(fg, bg);
  assert.ok(ratio >= 4.5, `button text ${fg} on panel ${bg} must clear 4.5:1, got ${ratio.toFixed(2)}:1`);
});

test('annotated-doc empty-editor placeholder uses --muted at >= 4.5:1 on the editor panel (#255)', () => {
  const html = readFileSync(PAGE, 'utf-8');
  const placeholderBody = ruleBody(html, /#editor:empty::before\s*\{([^}]*)\}/);
  assert.match(placeholderBody, /color:\s*var\(--muted\)/, 'placeholder must use the --muted token');
  const editorBody = ruleBody(html, /#editor\s*\{([^}]*)\}/);
  const bgDecl = editorBody.match(/background:\s*([^;]+);/);
  assert.ok(bgDecl, 'editor rule must declare its background');
  const fg = rootToken(html, 'muted');
  const bg = resolveCssColor(bgDecl[1], html);
  const ratio = contrastRatio(fg, bg);
  assert.ok(ratio >= 4.5, `placeholder ${fg} on editor ${bg} must clear 4.5:1, got ${ratio.toFixed(2)}:1`);
  assert.doesNotMatch(html, /#98a2b3/i, 'the 2.58:1 placeholder grey must not remain anywhere in the host');
});
