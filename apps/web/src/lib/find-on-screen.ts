import { firstWhere, FoldedText, MOST_FOUND, type WordPoint } from '@fairuz/contracts';
import { selectedInField } from './field-words.ts';
import {
  BLOCKS,
  bringIntoView,
  rangeOf,
  readText,
  scrollerOf,
  type TextRead,
} from './text-matches.ts';

/** Named in `app.css`. */
const FOUND = 'found';
const FOUND_NOW = 'found-now';

export interface FoundOnScreen {
  total: number;
  /** There are more than that. */
  more: boolean;
  /** Place of the match shown among them all, from 1; 0 without one. */
  position: number;
}

export const NOTHING_FOUND: FoundOnScreen = { total: 0, more: false, position: 0 };

interface Match {
  /** Where in the text it begins. */
  start: number;
  range: Range;
}

/** Where a search starts: at a place in the text, or at what is that far down the page. */
type Start = { place: number } | { top: number };

/**
 * The search of a text as it is on the screen, such as a note. Matches are tinted without
 * touching the page. They follow it when it changes, which never moves the view.
 */
export class ScreenSearch {
  private readonly root: Element;
  private readonly scroller: Element | null;
  private readonly onFound: (found: FoundOnScreen) => void;
  private readonly observer = new MutationObserver(() => this.follow());
  private read: TextRead;
  /** Each paragraph as it is compared, by what it says: only those that change are folded again. */
  private paragraphs = new Map<string, Paragraph>();
  private needle = '';
  private matches: readonly Match[] = [];
  private more = false;
  /** The match shown; -1 without one. */
  private index = -1;
  /** Where that is in the text, also once it was written over. The next one comes after it. */
  private place = 0;
  /** Other words are looked for from there again, not from where the ones before led. */
  private start: Start;
  /** Where the view was left. When it is somewhere else, they have scrolled. */
  private top: number;

  constructor(root: Element, onFound: (found: FoundOnScreen) => void) {
    this.root = root;
    this.scroller = scrollerOf(root);
    this.onFound = onFound;
    this.read = readText(root, { formulas: 'seen' });
    this.top = this.scroller?.scrollTop ?? 0;
    this.start = { top: this.top };
    this.observer.observe(root, { childList: true, characterData: true, subtree: true });
  }

  /** The match shown, if there is one. */
  get shown(): Range | null {
    return this.matches[this.index]?.range ?? null;
  }

  startAt(selected: Range): void {
    this.start = { place: placeIn(this.read, selected.startContainer, selected.startOffset) };
    this.top = this.scroller?.scrollTop ?? 0;
  }

  /** Looks for a query as `foldQuery` gives it, and shows the nearest match. */
  look(needle: string): void {
    this.needle = needle;
    const top = this.scroller?.scrollTop ?? 0;
    if (top !== this.top) this.start = { top };
    this.find();
    const nearest = this.firstFrom(this.start);
    this.show(nearest < this.matches.length ? nearest : 0);
  }

  step(direction: 1 | -1): void {
    const { length } = this.matches;
    if (length === 0) return;
    const isShown = this.index >= 0;
    const next = isShown ? this.index + 1 : this.firstFrom({ place: this.place });
    const last = isShown ? this.index - 1 : next - 1;
    this.show(((direction > 0 ? next : last) + length) % length);
    this.start = { place: this.place };
  }

  end(): void {
    this.observer.disconnect();
    this.replaceMatches([]);
  }

  private show(index: number): void {
    const match = this.matches[index];
    this.setShown(match ? index : -1);
    if (match) {
      this.place = match.start;
      if (this.scroller) bringIntoView(match.range, this.scroller);
    }
    this.top = this.scroller?.scrollTop ?? 0;
    this.tell();
  }

  /** The text has changed: by the learner, by the tutor, or a diagram was drawn. */
  private follow(): void {
    const before = this.read.text;
    this.read = readText(this.root, { formulas: 'seen' });
    const moved = placesAfter(before, this.read.text);
    this.place = moved(this.place);
    if ('place' in this.start) this.start = { place: moved(this.start.place) };
    this.find();
    const index = this.firstFrom({ place: this.place });
    this.setShown(this.matches[index]?.start === this.place ? index : -1);
    this.tell();
  }

  private tell(): void {
    this.onFound({ total: this.matches.length, more: this.more, position: this.index + 1 });
  }

  /** The first match from there on; as many as there are, when there is none. */
  private firstFrom(start: Start): number {
    if ('place' in start) return firstWhere(this.matches, (match) => match.start >= start.place);
    const view = this.scroller;
    if (!view) return 0;
    const top = view.getBoundingClientRect().top + start.top - view.scrollTop;
    return firstWhere(this.matches, ({ range }) => range.getBoundingClientRect().bottom > top);
  }

  private find(): void {
    const { text, pieces, starts } = this.read;
    const { needle, paragraphs } = this;
    const found: { start: number; end: number }[] = [];
    this.paragraphs = new Map();
    for (let i = 0; needle && i < starts.length && found.length <= MOST_FOUND; i++) {
      const start = starts[i]!;
      const words = text.slice(start, starts[i + 1]);
      if (!words.trim()) continue;
      const paragraph = paragraphs.get(words) ?? new Paragraph(words);
      this.paragraphs.set(words, paragraph);
      for (const place of paragraph.find(needle)) {
        found.push({ start: start + place.start, end: start + place.end });
      }
    }
    this.more = found.length > MOST_FOUND;
    this.replaceMatches(
      found
        .slice(0, MOST_FOUND)
        .map((place) => ({ start: place.start, range: rangeOf(pieces, place) })),
    );
  }

  private replaceMatches(matches: readonly Match[]): void {
    this.setShown(-1);
    const tinted = highlightNamed(FOUND, 0);
    for (const { range } of this.matches) tinted.delete(range);
    for (const { range } of matches) tinted.add(range);
    this.matches = matches;
  }

  private setShown(index: number): void {
    const tinted = highlightNamed(FOUND_NOW, 1);
    if (this.shown) tinted.delete(this.shown);
    this.index = index;
    if (this.shown) tinted.add(this.shown);
  }
}

/** A highlight belongs to the whole window, so all searches that are open share these. */
function highlightNamed(name: string, priority: number): Highlight {
  let one = CSS.highlights.get(name);
  if (!one) {
    one = new Highlight();
    one.priority = priority;
    CSS.highlights.set(name, one);
  }
  return one;
}

/** A paragraph, an entry of a list or a cell, which can tell where in it something is. */
class Paragraph {
  private readonly text: string;
  private readonly folded: FoldedText;
  /** Where each word begins, once something was found. */
  private starts: number[] | null = null;

  constructor(text: string) {
    this.text = text;
    this.folded = new FoldedText(text);
  }

  *find(needle: string): Generator<{ start: number; end: number }> {
    for (const { start, end } of this.folded.find(needle)) {
      yield { start: this.placeOf(start), end: this.placeOf(end) };
    }
  }

  private placeOf({ word, at }: WordPoint): number {
    if (!this.starts) {
      let from = 0;
      this.starts = this.folded.words.map((one) => {
        const start = this.text.indexOf(one, from);
        from = start + one.length;
        return start;
      });
    }
    return this.starts[word]! + at;
  }
}

/** Where a point of the page is in the text that was read from it. */
function placeIn({ text, pieces }: TextRead, node: Node, offset: number): number {
  const own = pieces.find((piece) => piece.node === node);
  if (own) return own.start + offset;
  const point = document.createRange();
  point.setStart(node, offset);
  const next = pieces[firstWhere(pieces, (piece) => point.comparePoint(piece.node, 0) >= 0)];
  return next?.start ?? text.length;
}

/**
 * Where the places of a text are once it was changed, taking what differs for one change. What was
 * written over is where that change begins.
 */
export function placesAfter(before: string, after: string): (place: number) => number {
  const shorter = Math.min(before.length, after.length);
  let first = 0;
  while (first < shorter && before.charCodeAt(first) === after.charCodeAt(first)) first += 1;
  let last = 0;
  const fromEnd = (text: string) => text.charCodeAt(text.length - 1 - last);
  while (last < shorter - first && fromEnd(before) === fromEnd(after)) last += 1;
  return (place) => {
    if (place < first) return place;
    if (place >= before.length - last) return place + after.length - before.length;
    return first;
  };
}

/** Selected text up to this long is taken for something to look for. */
export const LONGEST_SELECTED = 60;

/** A picture or a diagram that was clicked, rather than the words in it. */
function isOneBlock({ startContainer, startOffset, endContainer, endOffset }: Range): boolean {
  if (startContainer !== endContainer || endOffset - startOffset !== 1) return false;
  const selected = startContainer.childNodes[startOffset];
  return selected instanceof Element && selected.matches(BLOCKS);
}

/** What is selected in a text and can be looked for: a few words of one paragraph. */
export function selectedIn(root: Element): { words: string; range: Range } | null {
  const selection = document.getSelection();
  const range =
    selectedInField(document.activeElement) ??
    (selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null);
  if (!range || range.collapsed || !root.contains(range.commonAncestorContainer)) return null;
  if (isOneBlock(range)) return null;
  const read = readText(root, { formulas: 'seen' });
  const end = placeIn(read, range.endContainer, range.endOffset);
  // Three clicks on a paragraph select up to the start of the next one.
  const selected = read.text.slice(0, end).trimEnd();
  const words = selected.slice(placeIn(read, range.startContainer, range.startOffset)).trimStart();
  const start = selected.length - words.length;
  const isInOne = !read.starts.some((at) => at > start && at < selected.length);
  return words && words.length <= LONGEST_SELECTED && isInOne ? { words, range } : null;
}
