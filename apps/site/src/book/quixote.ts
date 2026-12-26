import type { ImageMetadata } from 'astro';
import quixote7 from '../pictures/quixote-7.jpg';
import quixote9 from '../pictures/quixote-9.jpg';
import quixote12 from '../pictures/quixote-12.jpg';

/** A page with a marked passage, in shares of the page. Measured from the print once. */
interface Marked {
  scan: ImageMetadata;
  /** Its words. */
  text: string;
  /** Each line of it: its top, and where it starts and ends. */
  lines: [top: number, from: number, to: number][];
  /** Where the lines of the page start. */
  margin: number;
}

/** From one line of print to the next. */
const LINE = 0.0207;

export const MARKED: Marked[] = [
  {
    scan: quixote7,
    text: 'taking that which his horse chose, for in this he believed lay the essence of adventures.',
    lines: [
      [0.791, 0.073, 0.92],
      [0.8117, 0.073, 0.426],
    ],
    margin: 0.073,
  },
  {
    scan: quixote9,
    text: 'a drove of pigs (for, without any apology, that is what they are called)',
    lines: [
      [0.7146, 0.626, 0.924],
      [0.7352, 0.081, 0.753],
    ],
    margin: 0.081,
  },
  {
    scan: quixote12,
    text: 'for it is all one to me whether I am given eight reals in small change or a piece of eight',
    lines: [
      [0.6721, 0.055, 0.901],
      [0.6928, 0.055, 0.511],
    ],
    margin: 0.055,
  },
];

const percent = (share: number) => `${(share * 100).toFixed(2)}%`;
const topOf = ({ lines }: Marked) => lines[0]![0];
/** The lower edge of the passage. */
export const endOf = ({ lines }: Marked) => lines.at(-1)![0] + LINE;

/** Around all of its lines, over the whole width of the page. */
export const boxOf = (marked: Marked) => ({
  top: percent(topOf(marked)),
  height: percent(endOf(marked) - topOf(marked)),
});

/** Each line in that box. */
export function linesOf(marked: Marked) {
  const height = endOf(marked) - topOf(marked);
  return marked.lines.map(([top, from, to]) => ({
    top: percent((top - topOf(marked)) / height),
    height: percent(LINE / height),
    left: percent(from),
    width: percent(to - from),
  }));
}

/** Beside its first line, and under its last. */
export const stoneOf = (marked: Marked) => ({
  '--margin': percent(marked.margin),
  height: percent(LINE / (endOf(marked) - topOf(marked))),
});
export const noteOf = (marked: Marked) => ({
  '--margin': percent(marked.margin),
  top: percent(endOf(marked)),
});

/** Lines of the first two chapters, as they are printed, for a wall of quotes. The first was kept last. */
export const QUOTES = [
  ['pigs', MARKED[1]!.text, 9],
  ['village', 'In a village of La Mancha, the name of which I have no desire to call to mind', 1],
  ['wits', 'with little sleep and much reading his brains got so dry that he lost his wits', 3],
  [
    'love',
    'a knight-errant without love was like a tree without leaves or fruit, or a body without a soul',
    6,
  ],
  ['arms', 'the burden and pressure of arms cannot be borne without support to the inside', 12],
  [
    'star',
    'welcome as a star guiding him to the portals, if not the palaces, of his redemption',
    9,
  ],
  ['horse', MARKED[0]!.text.replace(/\.$/, ''), 7],
] as const;
