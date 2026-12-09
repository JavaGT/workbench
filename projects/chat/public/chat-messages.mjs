// chat-messages.mjs — send, scroll, and chat-list decisions for the chat
// page, kept out of index.html so they can be tested without a browser or a
// running server. The page supplies the transport (fetch POST) and the DOM
// elements; this module owns what happens to the draft when the transport
// answers, whether a poll render may move the reader's scroll position, and
// how chat-list rows are built and marked active.

/**
 * Attempt one message send through `postMessage(chatId, body)`, which resolves
 * to a Response-like `{ ok, status? }`.
 *
 * Returns `{ ok: true }` only when the transport confirms the send. A thrown
 * transport error or a non-ok response both become `{ ok: false, error }` —
 * a failed send is never reported as success.
 */
export async function sendMessage({ chatId, body }, postMessage) {
  try {
    const res = await postMessage(chatId, body);
    if (!res?.ok) {
      const status = res?.status ? ` (HTTP ${res.status})` : '';
      return { ok: false, error: `the server rejected the message${status}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message ?? 'the send request failed' };
  }
}

/**
 * Submit the composer draft: read `input`, attempt the send, and only clear
 * the draft after a confirmed send. On failure the draft text stays in the
 * input untouched and `errorEl` shows why.
 *
 * `onSent` runs after a confirmed send (the page re-renders the message
 * list). An empty draft or no open chat is a no-op: nothing is sent, cleared,
 * or reported. While a send is pending, further submits are ignored the same
 * way: the draft is deliberately kept until the send confirms, so a rapid
 * second Enter would otherwise re-read the same body and POST a duplicate.
 * The in-flight flag clears when the send settles — success or failure — so
 * a later submit (including a retry after failure) sends normally.
 */
let draftSendInFlight = false;

export async function submitDraft({ input, errorEl, chatId, postMessage, onSent }) {
  const body = input.value.trim();
  if (!body || !chatId) return { ok: false, skipped: true };
  if (draftSendInFlight) return { ok: false, skipped: true };
  draftSendInFlight = true;
  try {
    const result = await sendMessage({ chatId, body }, postMessage);
    if (result.ok) {
      input.value = '';
      errorEl.textContent = '';
      await onSent?.();
    } else {
      errorEl.textContent = `could not send: ${result.error}`;
    }
    return result;
  } finally {
    draftSendInFlight = false;
  }
}

/** Distance from the bottom (px) within which a reader counts as "at the bottom". */
export const NEAR_BOTTOM_THRESHOLD_PX = 80;

/**
 * Is the reader near the bottom of `view` ({ scrollTop, clientHeight,
 * scrollHeight })? Capture this BEFORE re-rendering the list — rebuilding the
 * DOM resets the scroll metrics this reads.
 */
export function isNearBottom(view, thresholdPx = NEAR_BOTTOM_THRESHOLD_PX) {
  return view.scrollHeight - (view.scrollTop + view.clientHeight) <= thresholdPx;
}

/**
 * Record every row id in `seen` (mutated) and report whether any row was new.
 * Re-delivered history — rows already in `seen` — is not an append.
 */
export function markSeen(rows, seen) {
  let appended = false;
  for (const row of rows) {
    if (!seen.has(row.id)) appended = true;
    seen.add(row.id);
  }
  return appended;
}

/**
 * A poll render may move the scroll position only when new messages arrived
 * AND the reader was already near the bottom. A reader scrolled up reading
 * history is never yanked to the bottom by arriving messages.
 */
export function shouldStickToBottom({ appended, wasNearBottom }) {
  return appended && wasNearBottom;
}

/** Stick `box` to its bottom iff `shouldStickToBottom` allows it. */
export function stickToBottomOnAppend(box, { appended, wasNearBottom }) {
  if (shouldStickToBottom({ appended, wasNearBottom })) box.scrollTop = box.scrollHeight;
}

// --- chat list rows (issue #244) ---

/** Paint one row's active state: highlight class plus `aria-current`. */
function paintActiveChatRow(row, isActive) {
  row.classList.toggle('active', isActive);
  if (isActive) row.setAttribute('aria-current', 'page');
  else row.removeAttribute('aria-current');
}

/**
 * Mark the row for `activeId` in `list` as the open chat — highlight plus
 * `aria-current="page"` — and clear every other row. Ids compare as strings
 * because they round-trip through `dataset`. A nullish `activeId` (nothing
 * open yet) clears all rows.
 *
 * This is the in-place refresh `openChat` runs after a list rebuild: the
 * previous hand-rolled toggle cleared every highlight and restored none, so
 * at rest no chat looked open.
 */
export function setActiveChat(list, activeId) {
  for (const row of list.children) {
    if (!row.classList?.contains('chat')) continue;
    paintActiveChatRow(row, activeId != null && row.dataset.chatId === String(activeId));
  }
}

/**
 * Build one chat-list row as a real <button>: native focusability and
 * Enter/Space activation come from the element, so no tabindex or key
 * handler is needed. Page CSS resets the button chrome (border, background,
 * font) so the row looks exactly like the old clickable div. Text goes in
 * through text nodes, never innerHTML, so titles/owners cannot inject markup.
 */
function buildChatRow(doc, chat, activeId, onOpen) {
  const row = doc.createElement('button');
  row.type = 'button';
  row.className = 'chat';
  row.dataset.chatId = chat.id;
  row.appendChild(doc.createTextNode(chat.title));
  row.appendChild(doc.createElement('br'));
  const owner = doc.createElement('small');
  owner.textContent = `owner @${chat.owner}`;
  row.appendChild(owner);
  paintActiveChatRow(row, activeId != null && String(chat.id) === String(activeId));
  row.addEventListener('click', () => onOpen(chat.id));
  return row;
}

/**
 * Rebuild `list` with one button row per chat in `rows`, marking `activeId`
 * (if any) as the open chat. Activating a row calls `onOpen(chat.id)`. An
 * empty list shows the "no chats yet" placeholder.
 */
export function renderChatList({ list, rows, activeId, onOpen }) {
  const doc = list.ownerDocument;
  list.replaceChildren();
  if (!rows.length) {
    const empty = doc.createElement('p');
    empty.style.color = 'var(--muted)';
    empty.textContent = 'no chats yet';
    list.appendChild(empty);
    return;
  }
  for (const chat of rows) list.appendChild(buildChatRow(doc, chat, activeId, onOpen));
}
