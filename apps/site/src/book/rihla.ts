/**
 * The two lines of the book that the scene is about, in shares of their page: `rihla-12.jpg` and
 * `rihla-13.jpg`. Measured from the print once, and read by hand.
 */
interface Passage {
  /** Its place among the two. */
  page: 0 | 1;
  /** Of the line, from the top. */
  middle: number;
  /** From the right, as they are read, each with its left edge and its width. */
  words: [text: string, x: number, width: number][];
}

/** The one that is asked about. */
export const ASKED: Passage = {
  page: 0,
  middle: 0.9429,
  words: [
    ['منفردا', 0.4435, 0.0814],
    ['عن', 0.3938, 0.0395],
    ['رفيق', 0.3192, 0.0588],
    ['آنس', 0.2458, 0.0667],
    ['بصحبته،', 0.1243, 0.1045],
  ],
};

/** The one its reply leads to. */
export const SOURCE: Passage = {
  page: 1,
  middle: 0.5321,
  words: [
    ['وسنّي', 0.5617, 0.0661],
    ['يومئذ', 0.4641, 0.0804],
    ['ثنتان', 0.3791, 0.0695],
    ['وعشرون', 0.2625, 0.1034],
    ['سنة', 0.1947, 0.0569],
  ],
};

export const textOf = ({ words }: Passage) => words.map(([text]) => text).join(' ');

/** Half a line of print. */
const HALF_LINE = 0.031;
const percent = (share: number) => `${(share * 100).toFixed(2)}%`;

/** Where it stands on its page, for a style. */
export function placeOf({ middle, words }: Passage) {
  const [, x, width] = words[0]!;
  const end = words.at(-1)![1];
  return {
    top: percent(middle - HALF_LINE),
    height: percent(HALF_LINE * 2),
    right: percent(1 - x - width),
    width: percent(x + width - end),
  };
}

/** Where what belongs to it hangs: under its last word. */
export const underOf = ({ middle, words }: Passage) => ({
  top: percent(middle + HALF_LINE),
  left: percent(words.at(-1)![1]),
});
