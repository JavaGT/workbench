// chat-messages.mjs — send + scroll decisions for the chat page, kept out of
// index.html so they can be tested without a browser or a running server.
// The page supplies the transport (fetch POST) and the DOM elements; this
// module owns what happens to the draft when the transport answers and
// whether a poll render may move the reader's scroll position.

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
 * or reported.
 */
export async function submitDraft({ input, errorEl, chatId, postMessage, onSent }) {
  const body = input.value.trim();
  if (!body || !chatId) return { ok: false, skipped: true };
  const result = await sendMessage({ chatId, body }, postMessage);
  if (result.ok) {
    input.value = '';
    errorEl.textContent = '';
    await onSent?.();
  } else {
    errorEl.textContent = `could not send: ${result.error}`;
  }
  return result;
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
