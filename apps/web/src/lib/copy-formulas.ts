import { fragmentToQuoteText, stepNumber, texOf } from './side-chat.ts';

/**
 * What `node` sits in that is only copied whole: an item drawn as a token, whose name is kept on it,
 * or an equation, whose TeX source is at its start. The outermost, as each may have a formula in it.
 */
function wholeAround(node: Node): Element | null {
  const el = node instanceof Element ? node : node.parentElement;
  for (const whole of ['[data-fairuz-label]', '.katex-display', '.katex']) {
    const around = el?.closest(whole);
    if (around) return around;
  }
  return null;
}

/**
 * From the first of the words in a range to the last. One made with a triple click goes on to the
 * start of the next paragraph, which may be a formula or a step that nobody selected.
 */
function aroundWords(range: Range): Range {
  const { startContainer, startOffset, endContainer, endOffset } = range;
  const around = range.cloneRange();
  const texts = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  let isFirst = true;
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (!range.intersectsNode(text)) continue;
    const from = text === startContainer ? startOffset : 0;
    const to = text === endContainer ? endOffset : text.length;
    if (!text.data.slice(from, to).trim()) continue;
    if (isFirst) around.setStart(text, from);
    around.setEnd(text, to);
    isFirst = false;
  }
  return around;
}

/** The words of a range, without cutting an equation or an item in half. */
export function selectedRange(range: Range): Range {
  const widened = aroundWords(range);
  const first = wholeAround(widened.startContainer);
  const last = wholeAround(widened.endContainer);
  if (first) widened.setStartBefore(first);
  if (last) widened.setEndAfter(last);
  return widened;
}

const LISTS_AND_TABLES = new Set(['OL', 'UL', 'TABLE']);
const TABLE_PARTS = new Set(['THEAD', 'TBODY', 'TR']);

/** The words of a range: steps in their list, with the numbers they have, and cells in their table. */
export function wordsIn(range: Range): DocumentFragment {
  const words = range.cloneContents();
  const common = range.commonAncestorContainer;
  const inside = common instanceof Element ? common : common.parentElement;
  let part = inside;
  while (part && (LISTS_AND_TABLES.has(part.tagName) || TABLE_PARTS.has(part.tagName))) {
    const around = part.cloneNode() as Element;
    around.append(words);
    words.append(around);
    part = TABLE_PARTS.has(part.tagName) ? part.parentElement : null;
  }
  // Not from 1 when the steps before them are not selected.
  const steps = [...(inside?.querySelectorAll('ol > li') ?? [])].filter((step) =>
    range.intersectsNode(step),
  );
  words.querySelectorAll('ol > li').forEach((copy, i) => {
    const step = steps[i];
    const list = copy.parentElement as HTMLOListElement;
    if (step && list.firstElementChild === copy) list.start = stepNumber(step);
  });
  return words;
}

/** As HTML, with formulas as notes keep them: pasted there, they are formulas again. */
function toHtml(words: DocumentFragment): string {
  for (const formula of words.querySelectorAll('.katex-display, .katex')) {
    const tex = texOf(formula);
    // Inside a display equation that is done already.
    if (tex === null || !words.contains(formula)) continue;
    const isDisplay = formula.classList.contains('katex-display');
    const kept = document.createElement(isDisplay ? 'div' : 'span');
    kept.setAttribute(isDisplay ? 'data-block-math' : 'data-inline-math', 'true');
    kept.setAttribute('data-latex', tex);
    kept.textContent = isDisplay ? `$$${tex}$$` : `$${tex}$`;
    formula.replaceWith(kept);
  }
  // A reply has them around a display equation, where they don't show.
  for (const paragraph of words.querySelectorAll('p:empty')) paragraph.remove();
  const box = document.createElement('div');
  box.append(words);
  return box.innerHTML;
}

/**
 * Words copied with a formula among them have it as TeX, where the browser would copy each sign it
 * is drawn with. Once per page.
 */
export function copyFormulasAsTex(): void {
  document.addEventListener('copy', (event) => {
    const selection = document.getSelection();
    // Editors have copied by themselves.
    if (event.defaultPrevented || !selection?.rangeCount || selection.isCollapsed) return;
    const words = wordsIn(selectedRange(selection.getRangeAt(0)));
    // Of a link the browser would copy the drawn name. A token has its name there to be copied.
    const isDrawn = words.querySelector('.fairuz-link .katex') !== null;
    // An item in a message is copied as its name, whatever it is drawn with.
    for (const token of words.querySelectorAll<HTMLElement>('[data-fairuz-label]')) {
      token.replaceWith(token.dataset.fairuzLabel ?? '');
    }
    if (!isDrawn && !words.querySelector('.katex')) return;
    event.clipboardData?.setData('text/plain', fragmentToQuoteText(words, { plain: true }));
    event.clipboardData?.setData('text/html', toHtml(words));
    event.preventDefault();
  });
}
