import { searchWords } from '@fairuz/contracts';
import { setImmediate as pause } from 'node:timers/promises';
import { FOREIGN_LETTER } from './scripts.ts';

/**
 * Sorts the pages of a file by how their text looks. A file can be several in one, so that a
 * good page says nothing about one with other letters; pages of one kind stand for each other.
 */

/** How much of a page is looked at. */
export const PAGE_START_CHARS = 1500;
/** With less text than this, a page may have more in its pictures. */
const LITTLE_TEXT = 100;
/** What a website or a scanner puts on every page is shorter than this... */
const STAMP_MAX_CHARS = 300;
/** ...and is on at least so many of them. */
const STAMPED_PAGES = 3;
/** Pages of one language are 0.9 alike and more, whatever they are about; scrambled ones below 0.6. */
const ALIKE = 0.8;
/** Each page is compared with each kind, so there is an end to both, also in a file made for it. */
const MOST_KINDS = 64;
const MOST_LETTERS = 60;
const PAGES_BEFORE_PAUSE = 100;
/** Stands for every letter of a script that is not read: such pages are of one kind. */
const FOREIGN = 'foreign';

type Letters = Map<string, number>;

/** How often each letter is there, and whether most of them are of a script that is not read. */
function lettersOf(text: string): { letters: Letters; isForeign: boolean } {
  const counts: Letters = new Map();
  let known = 0;
  for (const char of text.toLowerCase()) {
    if (/\s/u.test(char)) continue;
    const isForeign = FOREIGN_LETTER.test(char);
    if (!isForeign && /\p{L}/u.test(char)) known++;
    const letter = isForeign ? FOREIGN : char;
    counts.set(letter, (counts.get(letter) ?? 0) + 1);
  }
  const most = [...counts].sort(([, a], [, b]) => b - a).slice(0, MOST_LETTERS);
  const length = Math.hypot(...most.map(([, count]) => count)) || 1;
  return {
    letters: new Map(most.map(([letter, count]) => [letter, count / length])),
    isForeign: (counts.get(FOREIGN) ?? 0) > known,
  };
}

function likeness(a: Letters, b: Letters): number {
  let sum = 0;
  for (const [letter, share] of a) sum += share * (b.get(letter) ?? 0);
  return sum;
}

export interface PageKind {
  pageNums: number[];
  /** Those with enough text to go by, where there are any. */
  withText: number[];
  /** Mostly in a script that is not read, so that nothing seen on it can say its text is wrong. */
  isForeign: boolean;
}

export class PageSorter {
  private readonly kinds: Array<PageKind & { letters: Letters }> = [];
  private readonly short: Array<{ pageNum: number; letters: Letters; isForeign: boolean }> = [];
  private readonly stamps = new Map<string, number[]>();
  /** Pages whose pictures may say more than their text. */
  private readonly littleText = new Set<number>();

  add(pageNum: number, start: string, length: number): void {
    if (length < STAMP_MAX_CHARS) {
      const words = searchWords(start).filter(({ text }) => !/^\p{N}+$/u.test(text));
      const stamp = words.map(({ text }) => text).join(' ');
      const pages = this.stamps.get(stamp);
      if (pages) pages.push(pageNum);
      // Without a word it is no stamp: it can be a wrong text made of signs.
      else if (stamp) this.stamps.set(stamp, [pageNum]);
    }
    const { letters, isForeign } = lettersOf(start);
    if (length < LITTLE_TEXT) {
      this.littleText.add(pageNum);
      this.short.push({ pageNum, letters, isForeign });
      return;
    }
    const [best, how] = this.closest(letters);
    if (best && (how >= ALIKE || this.kinds.length >= MOST_KINDS)) {
      best.pageNums.push(pageNum);
      best.withText.push(pageNum);
    } else this.kinds.push({ pageNums: [pageNum], withText: [pageNum], isForeign, letters });
  }

  private closest(letters: Letters): [PageKind | null, number] {
    let best: PageKind | null = null;
    let how = -1;
    for (const kind of this.kinds) {
      const alike = likeness(letters, kind.letters);
      if (alike > how) [best, how] = [kind, alike];
    }
    return [best, how];
  }

  /** The largest kind first. Pages with nothing but a stamp are of none. */
  async sorted(): Promise<{
    kinds: PageKind[];
    stamped: Set<number>;
    littleText: Set<number>;
  }> {
    const stamped = new Set(
      [...this.stamps.values()].filter((pages) => pages.length >= STAMPED_PAGES).flat(),
    );
    // A few words do not say what a page is like: it goes with the pages it is most like.
    // In a file without longer pages they are all of one kind, and stand for each other.
    const areAllShort = this.kinds.length === 0;
    for (const [i, { pageNum, letters, isForeign }] of this.short.entries()) {
      if (i % PAGES_BEFORE_PAUSE === PAGES_BEFORE_PAUSE - 1) await pause();
      const [best] = this.closest(letters);
      if (best) best.pageNums.push(pageNum);
      else this.kinds.push({ pageNums: [pageNum], withText: [pageNum], isForeign, letters });
      if (best && areAllShort && letters.size > 0) best.withText.push(pageNum);
    }
    const kinds = this.kinds
      .map(({ pageNums, withText, isForeign }) => ({
        pageNums: pageNums.filter((page) => !stamped.has(page)),
        withText: withText.filter((page) => !stamped.has(page)),
        isForeign,
      }))
      .filter(({ pageNums }) => pageNums.length > 0)
      .sort((a, b) => b.pageNums.length - a.pageNums.length);
    return { kinds, stamped, littleText: this.littleText };
  }
}
