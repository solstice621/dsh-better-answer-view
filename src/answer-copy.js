import { parseInlineReferences } from './inline-reference.js';

// Each mounted card publishes only the text of its current revision. Keep
// standalone copies, inherited sessions and independently selected revisions apart.
export const copyScope = (sessionId, turn) => JSON.stringify([sessionId, turn]);
const cards = new Map();
const listeners = new Map();

let version = 0;
export const copyVersion = () => version;

function changed(scope) {
  version++;
  for (const listener of listeners.get(scope) || []) listener();
}

export function subscribeCards(scope, listener) {
  if (!listeners.has(scope)) listeners.set(scope, new Set());
  const group = listeners.get(scope);
  group.add(listener);
  return () => {
    group.delete(listener);
    if (!group.size) listeners.delete(scope);
  };
}

export function mountCopyCard(element, scope, receipt, preview = false) {
  const card = {element, scope, id: receipt.id, text: null, preview};
  cards.set(element, card);
  changed(scope);
  return {
    update(text) {
      if (card.text === text) return;
      card.text = text;
      changed(scope);
    },
    fallback(text) { if (card.text === null) this.update(text); },
    dispose() {
      cards.delete(element);
      changed(scope);
    }
  };
}

export function findCopyCard(scope, id) {
  let preview;
  for (const card of cards.values()) {
    if (card.scope !== scope || card.id !== id) continue;
    if (!card.preview) return card;
    preview = card;
  }
  return preview;
}

// Use settled assistant steps from the host turn, in transcript order. Tool
// arguments/results and reasoning are never part of a public answer.
export function wholeAnswerText(steps, answer, readCard) {
  const views = new Map((answer?.views || []).map(view => [view.id, view]));
  const owners = new Map(answer?.inlineOwners || []);
  const used = new Set();
  const sections = [];
  function include(view) {
    used.add(view.id);
    return readCard(view) || view.summary || view.title;
  }
  for (const step of steps) {
    let text = '';
    for (const block of step.blocks) {
      if (block.kind !== 'text') continue;
      for (const part of parseInlineReferences(block.text)) {
        if (part.kind === 'text') { text += part.text; continue; }
        const view = views.get(part.id);
        if (!view) { text += `:::web-answer ${part.id}\n:::\n`; continue; }
        if ((owners.has(part.id) && owners.get(part.id) !== step.step) || used.has(part.id)) continue;
        text += `\n\n${include(view)}\n\n`;
      }
    }
    if (text.trim()) sections.push(text.replace(/^\n+|\n+$/g, ''));
  }
  for (const view of views.values()) if (!used.has(view.id)) sections.push(include(view));
  return sections.join('\n\n');
}

// Chromium omits child documents when it serializes a parent selection.
// Stringify the original native ranges between cards (preserves Markdown
// layout and clipped endpoints), substituting just the selected card bodies.
function copySelection(event) {
  const doc = event.currentTarget;
  const selection = doc.getSelection();
  if (event.defaultPrevented || !event.clipboardData || !selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  if (event.target?.closest?.('input,textarea,[contenteditable="true"]')) return;
  const range = selection.getRangeAt(0).cloneRange();
  const selected = [...cards.values()].filter(({element, preview}) =>
    !preview && element.ownerDocument === doc && range.intersectsNode(element.querySelector('.wa-frame') || element));
  if (!selected.length) return;
  selected.sort((a, b) => a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  const {anchorNode, anchorOffset, focusNode, focusOffset} = selection;
  const remaining = range.cloneRange();
  const chunks = [];
  function addRange(part) {
    if (part.collapsed) return;
    selection.removeAllRanges();
    selection.addRange(part);
    const text = selection.toString();
    if (text.trim()) chunks.push(text);
  }
  try {
    for (const card of selected) {
      const element = card.element;
      if (!element.contains(remaining.startContainer)) {
        const before = remaining.cloneRange();
        before.setEndBefore(element);
        addRange(before);
      }
      chunks.push(card.text ?? '（卡片正在加载）');
      if (element.contains(remaining.endContainer)) { remaining.collapse(false); break; }
      remaining.setStartAfter(element);
    }
    addRange(remaining);
    event.clipboardData.setData('text/plain', chunks.join('\n\n'));
    event.preventDefault();
  } finally {
    selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
  }
}

export function installSelectionCopy(doc) {
  doc.addEventListener('copy', copySelection);
  return () => doc.removeEventListener('copy', copySelection);
}
