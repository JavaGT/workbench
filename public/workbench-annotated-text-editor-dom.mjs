// DOM walks over the rendered annotated-text editor root span: text-node
// iteration, DOM point -> display offset mapping, and wire-document
// reconstruction from the painted DOM. Leaf module of the editor binding
// (./workbench-annotated-text-editor.mjs); it owns no session, selection, or
// render state, so the walks stay reusable without importing the binding.

// The blockless document renders as ONE contentEditable root span. The root
// holds interval marker spans (annotation runs) and redaction placeholders
// plus plain text nodes, so a selection point maps to the display offset by
// walking the root's text in document order rather than assuming one direct
// text child.
export const BLOCK_ID = 'b';

export function rootSpan(element) {
  return [...element.children].find((child) => child.dataset.blockId === BLOCK_ID) ?? null;
}

// NodeFilter.SHOW_TEXT is 4 per spec; jsdom does not expose a global
// NodeFilter, so use the numeric constant to walk text nodes in any host.
const SHOW_TEXT = 4;

export function textWalker(root) {
  return root.ownerDocument.createTreeWalker(root, SHOW_TEXT);
}

function textLengthBefore(span, target) {
  let total = 0;
  const walker = textWalker(span);
  while (walker.nextNode()) {
    const current = walker.currentNode;
    if (current === target) return total;
    if (target.contains(current)) break;
    total += current.data.length;
  }
  return total;
}

export function pointInSpan(span, node, offset) {
  if (node === span) {
    if (offset === 0) return 0;
    if (offset === span.childNodes.length) return (span.textContent ?? '').length;
    return null;
  }
  if (!span.contains(node)) return null;
  if (node.nodeType === 3) {
    if (offset < 0 || offset > node.data.length) return null;
    return textLengthBefore(span, node) + offset;
  }
  if (offset < 0 || offset > node.childNodes.length) return null;
  let local = textLengthBefore(span, node);
  for (let index = 0; index < offset; index += 1) local += (node.childNodes[index]?.textContent ?? '').length;
  return local;
}

/** Resolve a DOM point to its display offset inside the one root span, or null when the point is not in the span. */
export function displayPoint(element, node, offset) {
  let span = node.nodeType === 3 ? node.parentElement : node;
  while (span && span !== element && span.parentElement !== element) span = span.parentElement;
  if (!span || span.dataset.blockId !== BLOCK_ID) return null;
  const local = pointInSpan(span, node, offset);
  if (local === null || local < 0 || local > (span.textContent ?? '').length) return null;
  return local;
}

/** Resolve a display offset to the DOM point (node + offset) carrying it, or null outside the root span. */
export function displayPointFor(element, displayOffset) {
  const span = rootSpan(element);
  if (!span) return null;
  const displayLength = (span.textContent ?? '').length;
  let target = null;
  let nodeOffset = 0;
  let remaining = Math.max(0, Math.min(displayOffset, displayLength));
  const walker = textWalker(span);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (remaining <= node.data.length) {
      target = node;
      nodeOffset = remaining;
      break;
    }
    remaining -= node.data.length;
  }
  if (target === null) {
    target = span;
    nodeOffset = 0;
  }
  return { node: target, offset: nodeOffset };
}

/**
 * Reconstruct the wire document (text + zero-width markers) from the rendered
 * DOM. Real text nodes concatenate; `[data-restricted]` placeholder spans
 * record a zero-width marker at their wire position. The editor's optimistic
 * drafts are built on the wire text, so placeholder columns never enter the
 * draft, and a placeholder shifts with adjacent typing instead of swallowing
 * the caret. Annotation marker spans wrap real text and contribute normally.
 */
export function wireDocumentOf(span) {
  let wire = '';
  const redactions = [];
  const walker = textWalker(span);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement?.hasAttribute('data-restricted')) {
      redactions.push({ start: wire.length, end: wire.length, placeholder: node.data });
      continue;
    }
    wire += node.data;
  }
  return { text: wire, redactions };
}
