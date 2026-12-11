// Demo-local helpers for the annotated-doc comment panel.
// Extracted from the inline script so index.html stays slim. Keeps the
// Playwright-stable DOM (class names, aria-labels, button text, empty message,
// quote truncation) identical to the previous inline implementation; a sliced
// quote also carries its full text in a title attribute (#259).
// Annotation highlight and select delegate to the editor binding helpers
// (setAnnotationHighlight / selectAnnotation); only color mixing stays
// demo-local here, walking the DOM for --annotation-color.

export async function awaitSettlement(result, { failMessage, unreconciledMessage } = {}) {
  if (result?.ok === false) throw (result.failure ?? new Error(failMessage ?? 'operation failed'));
  if (result?.settlement?.wait) {
    const settlement = await result.settlement.wait();
    if (settlement?.status !== 'reconciled') throw new Error(unreconciledMessage ?? failMessage ?? 'operation was not reconciled');
  }
  return result;
}

export function mixedAnnotationColor(colors) {
  const channels = colors.map((color) => [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16),
  ]);
  return `rgb(${[0, 1, 2].map((channel) => Math.round(channels.reduce((total, color) => total + color[channel], 0) / channels.length)).join(', ')})`;
}

// A recipient range is either UTF-16 offsets (redacted recipients) or
// anchored structural endpoints (fully-visible recipients). Hosts read
// offsets, so resolve endpoints through the session family with the public
// endpoint projector; an unresolvable range yields null, never a guess.
export function documentRangeOffsets(range, family, projectEndpointToOffset) {
  if (!range || typeof range !== 'object') return null;
  if (Number.isSafeInteger(range.start) && Number.isSafeInteger(range.end)) {
    return range.start <= range.end ? { start: range.start, end: range.end } : null;
  }
  if (!family || typeof projectEndpointToOffset !== 'function') return null;
  try {
    const start = projectEndpointToOffset(family, range.start);
    const end = projectEndpointToOffset(family, range.end);
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end
      ? { start, end }
      : null;
  } catch {
    return null;
  }
}

export function fullAnnotationQuote(document, annotationId, { family, projectEndpointToOffset } = {}) {
  // The demo's blockless session document carries one absolute range per
  // annotation over the continuous document text.
  const ranges = (document.ranges ?? [])
    .filter((range) => range.annotationId === annotationId)
    .map((range) => documentRangeOffsets(range, family, projectEndpointToOffset))
    .filter(Boolean)
    .sort((left, right) => left.start - right.start);
  return ranges
    .map((range) => (document.text ?? '').slice(range.start, range.end))
    .join('');
}

function sliceAnnotationQuote(quote) {
  return quote.length > 72 ? `${quote.slice(0, 69)}...` : quote;
}

export function annotationQuote(document, annotationId, options) {
  return sliceAnnotationQuote(fullAnnotationQuote(document, annotationId, options));
}

// True when the snapshot carries a comment annotation whose thread body/author
// have not been loaded yet — e.g. a comment that arrived over the live session
// from another client, or the optimistic placeholder of a local add before its
// thread row exists. The page refreshes threads whenever this flips true.
export function needsCommentThreadRefresh(snapshot, threads = []) {
  const loaded = new Set((threads ?? []).map((thread) => thread.annotationId));
  return (snapshot?.annotations ?? []).some(
    (annotation) => annotation.family === 'comment' && !loaded.has(annotation.id),
  );
}

export function commentIdsKeyFor(document) {
  return (document?.annotations ?? [])
    .filter((annotation) => annotation.family === 'comment')
    .map((annotation) => annotation.id)
    .join('\u0000');
}

// Dedupe state for live-render thread refreshes (#259): the page re-renders
// after every fetch, so the gate records which comment-id set a fetch already
// started for and refuses to start a duplicate. The key is recorded only when
// a fetch actually starts — recording it earlier would consume a comment that
// arrives mid-fetch without ever fetching its thread (#369).
export function createCommentThreadRefreshGate() {
  let startedKey = '';
  return {
    tryStart(key, { inFlight = false, needsRefresh = false } = {}) {
      if (key === startedKey || inFlight || !needsRefresh) return false;
      startedKey = key;
      return true;
    },
    reset() {
      startedKey = '';
    },
  };
}

export function createCommentPanel({
  editorEl,
  annotationsEl,
  emptyEl,
  codesEl,
  codesEmptyEl,
  getEditorBinding, // () => binding | null
  getFamily = () => null,
  projectEndpointToOffset = null,
}) {
  function setActiveAnnotation(annotationId, active) {
    getEditorBinding()?.setAnnotationHighlight?.(annotationId, active);
  }

  function selectAnnotation(annotationId) {
    getEditorBinding()?.selectAnnotation?.(annotationId);
  }

  // The card quote is sliced for display; when it was sliced, the element's
  // title carries the full quote so the text stays recoverable on hover
  // without changing the stable card DOM (#259).
  function annotationQuoteElement(snapshot, annotationId) {
    const fullQuote = fullAnnotationQuote(snapshot, annotationId, {
      family: getFamily(),
      projectEndpointToOffset,
    });
    const quote = document.createElement('p');
    quote.textContent = sliceAnnotationQuote(fullQuote) || 'Attached text is not visible.';
    if (fullQuote.length > 72) quote.title = fullQuote;
    return quote;
  }

  function renderAnnotationColors(snapshot, codebook = []) {
    // A comment colors its own range; a code annotation borrows its range
    // color from the codebook entry it references (the central source).
    const codeById = new Map((codebook ?? []).map((code) => [code.id, code]));
    const colors = new Map((snapshot?.annotations ?? [])
      .map((annotation) => {
        if (annotation.family === 'comment') {
          return /^#[0-9a-f]{6}$/i.test(annotation.fields.color)
            ? [annotation.id, annotation.fields.color]
            : null;
        }
        if (annotation.family === 'code') {
          const code = codeById.get(annotation.fields?.code);
          return code && /^#[0-9a-f]{6}$/i.test(code.color)
            ? [annotation.id, code.color]
            : null;
        }
        return null;
      })
      .filter(Boolean));
    for (const span of editorEl.querySelectorAll('[data-annotation-ids]')) {
      const visibleColors = (span.dataset.annotationIds?.split(' ') ?? []).map((id) => colors.get(id)).filter(Boolean);
      if (visibleColors.length) span.style.setProperty('--annotation-color', mixedAnnotationColor(visibleColors));
      else span.style.removeProperty('--annotation-color');
    }
  }

  function renderAnnotations(snapshot, { onRemove, onResolve, threads = [] } = {}) {
    const annotations = (snapshot?.annotations ?? [])
      .filter((annotation) => annotation.family === 'comment');
    const threadByAnnotation = new Map(threads.map((thread) => [thread.annotationId, thread]));
    annotationsEl.replaceChildren();
    emptyEl.classList.toggle('hidden', annotations.length > 0);
    for (const [index, annotation] of annotations.entries()) {
      const resolved = annotation.fields.resolved === true;
      const card = document.createElement('article');
      card.className = `annotation-card${resolved ? ' resolved' : ''}`;
      card.dataset.annotationId = annotation.id;
      card.tabIndex = 0;
      card.setAttribute('aria-label', `Locate comment ${index + 1}`);
      const title = document.createElement('strong');
      const color = document.createElement('span');
      color.className = 'annotation-color';
      color.style.backgroundColor = annotation.fields.color;
      color.setAttribute('aria-hidden', 'true');
      title.append(color, `Comment ${index + 1}`);
      const quote = annotationQuoteElement(snapshot, annotation.id);
      const thread = threadByAnnotation.get(annotation.id);
      if (thread) {
        const body = document.createElement('p');
        body.className = 'annotation-body';
        body.textContent = thread.body;
        const author = document.createElement('small');
        author.textContent = `by ${thread.author}`;
        card.append(body, author);
      } else {
        // The thread row has not loaded yet (foreign live comment, or a local
        // add still settling): keep the card's label/quote context and say the
        // comment text is loading instead of rendering blank metadata.
        const loading = document.createElement('p');
        loading.className = 'annotation-body';
        loading.textContent = 'Comment loading…';
        card.append(loading);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Delete';
      remove.setAttribute('aria-label', `Delete comment ${index + 1}`);
      card.addEventListener('mouseenter', () => setActiveAnnotation(annotation.id, true));
      card.addEventListener('mouseleave', () => setActiveAnnotation(annotation.id, false));
      card.addEventListener('focusin', () => setActiveAnnotation(annotation.id, true));
      card.addEventListener('focusout', () => setActiveAnnotation(annotation.id, false));
      card.addEventListener('click', (event) => {
        if (event.target.closest('button')) return;
        selectAnnotation(annotation.id);
      });
      card.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        selectAnnotation(annotation.id);
      });
      remove.onclick = () => onRemove?.(annotation.id, remove);
      card.append(title, quote);
      const actions = document.createElement('div');
      actions.className = 'annotation-actions';
      if (onResolve) {
        const resolve = document.createElement('button');
        resolve.type = 'button';
        resolve.dataset.action = 'resolve';
        resolve.textContent = resolved ? 'Reopen' : 'Resolve';
        resolve.setAttribute('aria-label', `${resolved ? 'Reopen' : 'Resolve'} comment ${index + 1}`);
        resolve.onclick = () => onResolve(annotation.id, resolve);
        actions.append(resolve);
      }
      if (onRemove) actions.append(remove);
      if (actions.childElementCount > 0) card.append(actions);
      annotationsEl.append(card);
    }
  }

  // Applied `code` annotations: each card shows the codebook entry's name and
  // color (resolved by the central Code row id), not a per-annotation value.
  function renderCodes(snapshot, { codebook = [], onRemove } = {}) {
    const codeById = new Map((codebook ?? []).map((code) => [code.id, code]));
    const annotations = (snapshot?.annotations ?? [])
      .filter((annotation) => annotation.family === 'code');
    codesEl.replaceChildren();
    codesEmptyEl.classList.toggle('hidden', annotations.length > 0);
    for (const [index, annotation] of annotations.entries()) {
      const code = codeById.get(annotation.fields?.code);
      const card = document.createElement('article');
      card.className = 'code-card';
      card.dataset.annotationId = annotation.id;
      card.tabIndex = 0;
      card.setAttribute('aria-label', `Locate code ${index + 1}`);
      const title = document.createElement('strong');
      const color = document.createElement('span');
      color.className = 'annotation-color';
      color.style.backgroundColor = code?.color ?? '#d1d5db';
      color.setAttribute('aria-hidden', 'true');
      title.append(color, code?.name ?? 'Unknown code');
      const quote = annotationQuoteElement(snapshot, annotation.id);
      card.append(title, quote);
      card.addEventListener('mouseenter', () => setActiveAnnotation(annotation.id, true));
      card.addEventListener('mouseleave', () => setActiveAnnotation(annotation.id, false));
      card.addEventListener('focusin', () => setActiveAnnotation(annotation.id, true));
      card.addEventListener('focusout', () => setActiveAnnotation(annotation.id, false));
      card.addEventListener('click', (event) => {
        if (event.target.closest('button')) return;
        selectAnnotation(annotation.id);
      });
      card.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        selectAnnotation(annotation.id);
      });
      if (onRemove) {
        const actions = document.createElement('div');
        actions.className = 'annotation-actions';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.setAttribute('aria-label', `Delete code ${index + 1}`);
        remove.onclick = () => onRemove(annotation.id, remove);
        actions.append(remove);
        card.append(actions);
      }
      codesEl.append(card);
    }
  }

  return {
    setActiveAnnotation,
    selectAnnotation,
    renderAnnotationColors,
    renderAnnotations,
    renderCodes,
  };
}
