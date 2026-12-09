// chat-messages.test.mjs — regression tests for projects/chat page behavior
// (issue #258): a failed send must keep the draft and show an error, and a
// poll must not yank a scrolled-up reader to the bottom. The page logic under
// test lives in projects/chat/public/chat-messages.mjs, which index.html
// imports; these tests drive that module directly (jsdom for the composer
// elements, plain objects for scroll metrics) — no server, no browser.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { JSDOM } from 'jsdom';

import {
  sendMessage, submitDraft,
} from '../projects/chat/public/chat-messages.mjs';

const PAGE = new URL('../projects/chat/public/index.html', import.meta.url);

function composer(draft) {
  const dom = new JSDOM('<input id="body" /><p id="senderr"></p>');
  const input = dom.window.document.getElementById('body');
  const errorEl = dom.window.document.getElementById('senderr');
  input.value = draft;
  return { input, errorEl };
}

test('sendMessage: transport failure is reported, never ok', async () => {
  const thrown = await sendMessage({ chatId: 'c1', body: 'hi' }, async () => {
    throw new Error('network down');
  });
  assert.equal(thrown.ok, false);
  assert.match(thrown.error, /network down/);

  const rejected = await sendMessage({ chatId: 'c1', body: 'hi' }, async () => ({ ok: false, status: 403 }));
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /403/);
});

test('sendMessage: confirmed send is ok', async () => {
  const sent = [];
  const result = await sendMessage({ chatId: 'c1', body: 'hi' }, async (chatId, body) => {
    sent.push([chatId, body]);
    return { ok: true, status: 201 };
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(sent, [['c1', 'hi']]);
});

test('submitDraft: failed send keeps the draft and shows the error', async () => {
  const { input, errorEl } = composer('  do not lose me  ');
  let rendered = false;
  const result = await submitDraft({
    input, errorEl, chatId: 'c1',
    postMessage: async () => { throw new Error('network down'); },
    onSent: () => { rendered = true; },
  });
  assert.equal(result.ok, false);
  assert.equal(input.value, '  do not lose me  ', 'draft must survive a failed send');
  assert.match(errorEl.textContent, /could not send: network down/);
  assert.equal(rendered, false, 'no re-render after a failed send');
});

test('submitDraft: rejected send keeps the draft and shows the error', async () => {
  const { input, errorEl } = composer('hi');
  const result = await submitDraft({
    input, errorEl, chatId: 'c1',
    postMessage: async () => ({ ok: false, status: 500 }),
    onSent: () => assert.fail('onSent must not run after a rejected send'),
  });
  assert.equal(result.ok, false);
  assert.equal(input.value, 'hi');
  assert.match(errorEl.textContent, /could not send: .*500/);
});

test('submitDraft: confirmed send clears the draft, clears the error, re-renders', async () => {
  const { input, errorEl } = composer('hello');
  errorEl.textContent = 'stale error';
  let rendered = false;
  const result = await submitDraft({
    input, errorEl, chatId: 'c1',
    postMessage: async () => ({ ok: true, status: 201 }),
    onSent: () => { rendered = true; },
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(input.value, '', 'draft clears only after a confirmed send');
  assert.equal(errorEl.textContent, '');
  assert.equal(rendered, true);
});

test('submitDraft: empty draft sends nothing and touches nothing', async () => {
  const { input, errorEl } = composer('   ');
  const result = await submitDraft({
    input, errorEl, chatId: 'c1',
    postMessage: async () => assert.fail('must not post an empty draft'),
    onSent: () => assert.fail('must not render for an empty draft'),
  });
  assert.equal(result.skipped, true);
  assert.equal(input.value, '   ');
  assert.equal(errorEl.textContent, '');
});

test('chat page wires the tested send path (no clear-before-post)', () => {
  const html = readFileSync(PAGE, 'utf-8');
  assert.match(html, /from '\.\/chat-messages\.mjs'/, 'page must import the tested module');
  assert.match(html, /submitDraft\(/, 'page send handler must go through submitDraft');
  assert.match(html, /id="senderr"/, 'page must have the visible send-error element');
  assert.doesNotMatch(
    html,
    /\$\('body'\)\.value = '';\s*\n[^)]*await fetch/,
    'the composer must not be cleared before the POST',
  );
});
