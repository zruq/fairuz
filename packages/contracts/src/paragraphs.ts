const LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])\s/;
/** Lines of a quote or a table, which belong together. */
const QUOTE_OR_ROW = /^[>|]/;
/** Deeper than any list needs, and not so far that words are out of sight. */
const MOST_INDENT = 12;

/**
 * A text of the tutor's as the learner's editor has to have it, where a single line break parts
 * nothing: one paragraph from the next by a blank line, and lists, lines in them and breaks within a
 * paragraph (`\` at its end) as they are.
 */
export function inParagraphs(text: string): string {
  let written = '';
  let isApart = false;
  let isInList = false;
  let last = '';
  for (const line of text.trim().split(/\r?\n/)) {
    const words = line.trim();
    if (!words) {
      isApart = true;
      continue;
    }
    const isItem = LIST_ITEM.test(words);
    const room = line.slice(0, line.indexOf(words)).replaceAll('\t', '  ').length;
    // Outside of a list, a line further in would be code.
    const indent: number = isInList ? Math.min(room, MOST_INDENT) : 0;
    isInList = isItem || indent > 0;
    const isSameBlock = QUOTE_OR_ROW.test(words) && last[0] === words[0];
    const goesOn = isInList || isSameBlock || written.endsWith('\\');
    const between = !written ? '' : isApart || !goesOn ? '\n\n' : '\n';
    written += `${between}${' '.repeat(indent)}${words}`;
    isApart = false;
    last = words;
  }
  return written;
}
