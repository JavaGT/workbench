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
  isNearBottom, markSeen, sendMessage, shouldStickToBottom, stickToBottomOnAppend, submitDraft,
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

// --- poll scroll (issue #258, second half) ---

test('isNearBottom: at-bottom and within threshold count, scrolled-up does not', () => {
  const view = (scrollTop) => ({ scrollTop, clientHeight: 200, scrollHeight: 2000 });
  assert.equal(isNearBottom(view(1800)), true, 'exactly at the bottom');
  assert.equal(isNearBottom(view(1750)), true, '50px from the bottom is within the 80px threshold');
  assert.equal(isNearBottom(view(1000)), false, 'scrolled up reading history');
  assert.equal(isNearBottom({ scrollTop: 0, clientHeight: 0, scrollHeight: 0 }), true, 'empty box (first open)');
  assert.equal(isNearBottom(view(1000), 2000), true, 'explicit wider threshold');
});

test('shouldStickToBottom: only appends to a near-bottom reader stick', () => {
  assert.equal(shouldStickToBottom({ appended: true, wasNearBottom: true }), true);
  assert.equal(shouldStickToBottom({ appended: true, wasNearBottom: false }), false);
  assert.equal(shouldStickToBottom({ appended: false, wasNearBottom: true }), false);
  assert.equal(shouldStickToBottom({ appended: false, wasNearBottom: false }), false);
});

test('markSeen: re-delivered history is not an append; a new id is', () => {
  const seen = new Set();
  const history = [{ id: 'm1' }, { id: 'm2' }];
  assert.equal(markSeen(history, seen), true, 'first delivery');
  assert.equal(markSeen(history, seen), false, 'same history re-delivered by a poll');
  assert.equal(markSeen([...history, { id: 'm3' }], seen), true, 'one new message appended');
  assert.equal(markSeen([], seen), false);
});

test('poll append while scrolled up leaves scrollTop unchanged', () => {
  const box = { scrollTop: 100, clientHeight: 200, scrollHeight: 2000 };
  const wasNearBottom = isNearBottom(box);
  stickToBottomOnAppend(box, { appended: true, wasNearBottom });
  assert.equal(box.scrollTop, 100, 'scrolled-up reader must not be yanked to the bottom');
});

test('poll append while at the bottom sticks to the bottom', () => {
  const box = { scrollTop: 1800, clientHeight: 200, scrollHeight: 2000 };
  const wasNearBottom = isNearBottom(box);
  box.scrollHeight = 2200; // the appended message grew the list
  stickToBottomOnAppend(box, { appended: true, wasNearBottom });
  assert.equal(box.scrollTop, 2200);
});

test('poll with no new messages never moves scrollTop', () => {
  const box = { scrollTop: 1800, clientHeight: 200, scrollHeight: 2000 };
  stickToBottomOnAppend(box, { appended: false, wasNearBottom: isNearBottom(box) });
  assert.equal(box.scrollTop, 1800);
});

test('open then poll: history re-delivery and later appends respect a scrolled-up reader', () => {
  // First open: empty box counts as near-bottom, history sticks to bottom.
  const seen = new Set();
  const box = { scrollTop: 0, clientHeight: 0, scrollHeight: 0 };
  assert.equal(markSeen([{ id: 'm1' }, { id: 'm2' }], seen), true);
  stickToBottomOnAppend(box, { appended: true, wasNearBottom: isNearBottom(box) });

  // Reader scrolls up; a poll re-delivers the same history, then a new
  // message arrives. Neither poll may move the reader.
  box.scrollTop = 50; box.clientHeight = 200; box.scrollHeight = 2000;
  const redelivered = markSeen([{ id: 'm1' }, { id: 'm2' }], seen);
  stickToBottomOnAppend(box, { appended: redelivered, wasNearBottom: isNearBottom(box) });
  assert.equal(box.scrollTop, 50);

  const withNew = markSeen([{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }], seen);
  assert.equal(withNew, true);
  stickToBottomOnAppend(box, { appended: withNew, wasNearBottom: isNearBottom(box) });
  assert.equal(box.scrollTop, 50);
});

test('chat page wires the tested scroll path', () => {
  const html = readFileSync(PAGE, 'utf-8');
  assert.match(html, /isNearBottom\(box\)/, 'poll must capture near-bottom before rebuilding');
  assert.match(html, /stickToBottomOnAppend\(box/, 'poll scroll must go through the stick guard');
  assert.match(html, /chatId !== currentChatId/, 'seen set resets only on chat switch');
  assert.doesNotMatch(html, /if \(appended\) box\.scrollTop = box\.scrollHeight;/, 'no unconditional scroll-to-bottom');
});
