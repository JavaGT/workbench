// chat-messages.test.mjs — regression tests for projects/chat page behavior
// (issue #258): a failed send must keep the draft and show an error, and a
// poll must not yank a scrolled-up reader to the bottom. Also issue #244:
// chat rows are keyboard-operable buttons, the open chat keeps its highlight
// and aria-current, the "+" button has an accessible name, and the page's
// text/border colors meet contrast thresholds. The page logic under test
// lives in projects/chat/public/chat-messages.mjs, which index.html imports;
// these tests drive that module directly (jsdom for the composer and chat
// list elements, plain objects for scroll metrics) — no server, no browser.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { JSDOM } from 'jsdom';

import {
  isNearBottom, markSeen, renderChatList, sendMessage, setActiveChat, shouldStickToBottom,
  stickToBottomOnAppend, submitDraft,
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

test('submitDraft: a second submit while a send is pending does not POST again', async () => {
  const { input, errorEl } = composer('hello');
  errorEl.textContent = 'stale error';
  const calls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const postMessage = async (chatId, body) => {
    calls.push([chatId, body]);
    await gate;
    return { ok: true, status: 201 };
  };
  let rendered = 0;
  const args = () => ({ input, errorEl, chatId: 'c1', postMessage, onSent: () => { rendered += 1; } });

  const first = submitDraft(args());
  const secondPromise = submitDraft(args());
  // Let both calls run to their first await, then check before releasing the
  // gate: awaiting the second submit here would deadlock against an
  // unguarded implementation, whose second POST waits on the same gate.
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.deepEqual(calls, [['c1', 'hello']], 'pending send must not POST twice');
  assert.equal(input.value, 'hello', 'draft stays put while the first send is pending');
  assert.equal(rendered, 0, 'skipped submit must not re-render');

  release();
  const second = await secondPromise;
  assert.equal(second.skipped, true, 're-entry while pending is ignored');
  assert.equal(second.ok, false);
  assert.deepEqual(await first, { ok: true });
  assert.equal(input.value, '', 'draft clears after the confirmed send settles');
  assert.equal(errorEl.textContent, '');
  assert.equal(rendered, 1);

  // After settle a new draft sends normally.
  input.value = 'again';
  assert.deepEqual(await submitDraft(args()), { ok: true });
  assert.deepEqual(calls, [['c1', 'hello'], ['c1', 'again']]);
  assert.equal(input.value, '');
  assert.equal(rendered, 2);
});

test('submitDraft: after a failed send settles, a retry sends normally', async () => {
  const { input, errorEl } = composer('retry me');
  const calls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let attempts = 0;
  const postMessage = async (chatId, body) => {
    calls.push([chatId, body]);
    attempts += 1;
    if (attempts === 1) {
      await gate;
      return { ok: false, status: 500 };
    }
    return { ok: true, status: 201 };
  };
  const args = () => ({ input, errorEl, chatId: 'c1', postMessage, onSent: () => {} });

  const first = submitDraft(args());
  const whilePendingPromise = submitDraft(args());
  // As above: tick to the first await, check, then release — never await the
  // second submit against the gate itself.
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(calls.length, 1, 're-entry while pending must not POST again');
  release();
  const whilePending = await whilePendingPromise;
  assert.equal(whilePending.skipped, true, 're-entry while pending is ignored even when the send will fail');
  const failed = await first;
  assert.equal(failed.ok, false);
  assert.equal(input.value, 'retry me', 'draft survives the failed send');
  assert.match(errorEl.textContent, /could not send: .*500/);

  const retry = await submitDraft(args());
  assert.deepEqual(retry, { ok: true }, 'retry after failure must send');
  assert.deepEqual(calls, [['c1', 'retry me'], ['c1', 'retry me']]);
  assert.equal(input.value, '', 'draft clears after the confirmed retry');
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

// --- chat list accessibility (issue #244) ---

function pageDocument() {
  const html = readFileSync(PAGE, 'utf-8');
  const dom = new JSDOM(html);
  return dom.window.document;
}

function chatList() {
  const dom = new JSDOM('<div id="chatlist"></div>');
  return dom.window.document.getElementById('chatlist');
}

const CHATS = [
  { id: 'c1', title: 'Alpha', owner: 'amy' },
  { id: 'c2', title: 'Beta', owner: 'bo' },
];

test('chat rows are real buttons a keyboard can reach and activate', () => {
  const list = chatList();
  const opened = [];
  renderChatList({ list, rows: CHATS, activeId: null, onOpen: (id) => opened.push(id) });
  const rows = [...list.querySelectorAll('.chat')];
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.tagName, 'BUTTON', 'row must be a real <button>, not a clickable div');
    assert.equal(row.type, 'button');
    assert.equal(row.tabIndex, 0, 'row must be in the keyboard tab order');
  }
  assert.match(rows[0].textContent, /Alpha/);
  assert.match(rows[0].textContent, /owner @amy/);
  rows[1].click();
  assert.deepEqual(opened, ['c2'], 'activating the row (click, Enter, or Space) opens that chat');
});

test('active chat row keeps its highlight and aria-current across re-renders', () => {
  const list = chatList();
  const onOpen = () => {};
  const state = () => [...list.querySelectorAll('.chat')]
    .map((el) => [el.dataset.chatId, el.classList.contains('active'), el.getAttribute('aria-current')]);

  renderChatList({ list, rows: CHATS, activeId: 'c2', onOpen });
  assert.deepEqual(state(), [['c1', false, null], ['c2', true, 'page']]);

  // loadChats re-renders the list on every refresh; the highlight must survive.
  renderChatList({ list, rows: CHATS, activeId: 'c2', onOpen });
  assert.deepEqual(state(), [['c1', false, null], ['c2', true, 'page']], 'highlight survives a list refresh');

  // openChat re-marks the open chat in place. Regression: the old toggle
  // cleared every highlight, so no row stayed marked at rest.
  setActiveChat(list, 'c1');
  assert.deepEqual(state(), [['c1', true, 'page'], ['c2', false, null]]);
  setActiveChat(list, 'c2');
  assert.deepEqual(state(), [['c1', false, null], ['c2', true, 'page']]);
});

test('#senderr is an alert so send failures are announced', () => {
  const senderr = pageDocument().getElementById('senderr');
  assert.ok(senderr, 'page must have #senderr');
  assert.equal(senderr.getAttribute('role'), 'alert');
});

test('create "+" button has an accessible name', () => {
  const create = pageDocument().getElementById('create');
  assert.equal(create.getAttribute('aria-label'), 'New chat');
});

test('chat page pins a light color scheme over its all-light palette', () => {
  const css = pageDocument().querySelector('style').textContent;
  assert.match(css, /color-scheme:\s*light\s*;/, 'page must declare color-scheme: light only');
  assert.doesNotMatch(css, /color-scheme:[^;]*dark/, 'no dark scheme over an all-light palette');
});

function luminance(hex) {
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  const channels = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const linear = channels.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function cssToken(css, name) {
  const match = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{3,8})`));
  assert.ok(match, `page CSS must define ${name}`);
  return match[1];
}

test('chat page text and input-border colors meet contrast thresholds', () => {
  const css = pageDocument().querySelector('style').textContent;
  const muted = cssToken(css, '--muted');
  const border = cssToken(css, '--border');
  const panel = cssToken(css, '--panel');
  const bg = cssToken(css, '--bg');
  const activeBg = css.match(/#chats \.chat\.active \{\s*background:\s*(#[0-9a-fA-F]{3,8})/)[1];

  for (const background of [panel, bg, activeBg]) {
    const ratio = contrastRatio(muted, background);
    assert.ok(ratio >= 4.5, `--muted ${muted} on ${background} is ${ratio.toFixed(2)}:1, must be >= 4.5:1`);
  }
  const borderRatio = contrastRatio(border, panel);
  assert.ok(borderRatio >= 3, `--border ${border} on ${panel} is ${borderRatio.toFixed(2)}:1, must be >= 3:1`);

  // Controls must use the passing border token, not the decorative hairline.
  for (const rule of ['#newchat input', 'button', '#send input', '#login', '#login input']) {
    const body = css.match(new RegExp(`${rule.replaceAll(' ', '\\s+')} \\{([^}]*)\\}`))?.[1] ?? '';
    assert.match(body, /border:[^;]*var\(--border\)/, `${rule} must border with var(--border)`);
  }
  assert.doesNotMatch(css, /#(?:999|777)(?:[^0-9a-fA-F]|$)/i, 'no sub-threshold #999/#777 text colors remain');
});

test('chat page renders rows and re-marks the open chat through the tested module', () => {
  const html = readFileSync(PAGE, 'utf-8');
  assert.match(html, /renderChatList\(\{/, 'page must render the chat list through the tested module');
  assert.match(html, /setActiveChat\(\$\('chatlist'\), chatId\)/, 'openChat must re-mark the open row in place');
  assert.doesNotMatch(
    html,
    /toggle\('active', el\.onclick && false\)/,
    'regression: openChat must not clear every highlight',
  );
});
