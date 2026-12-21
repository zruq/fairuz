/**
 * Browsers and LibreOffice write which character each bracket stands for: “(” where one opens, even
 * in right-to-left text, where it is drawn as “)”. PDFium takes every PDF for one that says what is
 * drawn, and turns the brackets of right-to-left text once more: “(نص)” comes out as “)نص(”.
 */
const WRITES_WHAT_IS_READ = /^(?:Skia\/PDF|LibreOffice)\b/;

const COUNTERPART = new Map(
  ['()', '[]', '{}', '«»', '‹›', '<>', '≤≥'].flatMap(([open = '', close = '']) => [
    [open, close],
    [close, open],
  ]),
);

/** By `scx`: the “ـ” of “هـ” belongs to several scripts, and so to none by `Script`. */
const RTL_LETTER = /[\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Syriac}\p{scx=Thaana}]/u;

/** The way a character is written; null for one that goes along with those around it. */
function directionOf(char: string): 'rtl' | 'ltr' | null {
  if (!/\p{L}/u.test(char)) return null;
  return RTL_LETTER.test(char) ? 'rtl' : 'ltr';
}

/** The way a line is read: that of most runs of letters in it. */
function directionOfLine(line: readonly string[]): 'rtl' | 'ltr' {
  const runs = { rtl: 0, ltr: 0 };
  let last: string | null = null;
  for (const char of line) {
    const direction = directionOf(char);
    if (direction && direction !== last) runs[direction] += 1;
    last = direction;
  }
  return runs.rtl > 0 && runs.rtl >= runs.ltr ? 'rtl' : 'ltr';
}

/**
 * The same characters, in the order PDFium gives them, with the brackets it should not have turned
 * the right way round. `producer` is the program the PDF says it was made by.
 */
export function turnBracketsIn(chars: readonly string[], producer: string): string[] {
  const turned = [...chars];
  if (!WRITES_WHAT_IS_READ.test(producer)) return turned;
  for (let start = 0; start < chars.length;) {
    const next = chars.indexOf('\n', start);
    const end = next < 0 ? chars.length : next;
    // It turns those that come after a right-to-left letter, whatever comes between.
    let direction = directionOfLine(chars.slice(start, end));
    for (let i = start; i < end; i++) {
      direction = directionOf(chars[i]!) ?? direction;
      if (direction === 'rtl') turned[i] = COUNTERPART.get(chars[i]!) ?? chars[i]!;
    }
    start = end + 1;
  }
  return turned;
}

export function turnBrackets(text: string, producer: string): string {
  return RTL_LETTER.test(text) ? turnBracketsIn(text.split(''), producer).join('') : text;
}
