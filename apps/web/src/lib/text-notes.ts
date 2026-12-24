/** Footnotes of a text: which links lead to one, and what it says. */

/** “1”, “[12]”, “*”, “a.”: what a book puts where a note belongs. */
const NOTE_SIGN = /^[[({]?(?:\d{1,4}|[*†‡§¶]{1,3}|[a-z]|[ivxl]{1,5})[\])}]?\.?$/i;
/** Longer than this it is a chapter, to go to rather than to glance at. */
const LONGEST_NOTE = 4000;
const NOTE_BLOCKS = 'aside, li, dd, tr, p, blockquote, div, section';
const TEXT_BLOCKS = `${NOTE_BLOCKS}, dt, td, th, h1, h2, h3, h4, h5, h6, body`;

const typeOf = (element: Element): string =>
  `${element.getAttribute('epub:type') ?? ''} ${element.getAttribute('role') ?? ''}`;

/** Whether a link stands where a note belongs. One at the start of a note leads back from it. */
export function isNoteSign(link: Element): boolean {
  if (/\bnoteref\b/.test(typeOf(link))) return true;
  if (/\b(?:doc-)?backlink\b/.test(typeOf(link))) return false;
  if (!NOTE_SIGN.test(link.textContent?.trim() ?? '')) return false;
  const block = link.closest(TEXT_BLOCKS);
  if (!block) return false;
  const before = link.ownerDocument.createRange();
  before.setStart(block, 0);
  before.setEndBefore(link);
  return before.toString().trim() !== '';
}

/** The note at the place a link names; null when what is there is not one. */
export function noteAt(target: Element): Element | null {
  if (/^h[1-6]$/i.test(target.nodeName) || target.querySelector('h1, h2, h3')) return null;
  const marked = target.closest('[role~="doc-footnote"], [role~="doc-endnote"]') ?? target;
  let note = marked.matches(NOTE_BLOCKS) ? marked : marked.closest(NOTE_BLOCKS);
  // Only the number so far: what it says is beside it.
  while (note && (note.textContent?.trim().length ?? 0) < 8 && note.parentElement) {
    note = note.parentElement.closest(NOTE_BLOCKS);
  }
  const length = note?.textContent?.trim().length ?? 0;
  return length > 0 && length <= LONGEST_NOTE ? note : null;
}
