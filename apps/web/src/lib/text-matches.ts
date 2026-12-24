import {
  findSearchMatches,
  firstWhere,
  parseSearchQuery,
  type SearchQuery,
} from '@fairuz/contracts';
import { linksAsWords } from './rich-text.ts';
import { scrollToShow } from './scroll-to-show.ts';

/** Named in `app.css`. */
const HIGHLIGHT = 'search-match';
/** Text on either side of these is not one word. */
export const BLOCKS =
  'address, article, blockquote, br, div, dd, dt, figure, h1, h2, h3, h4, h5, h6, hr, li, ol, p, pre, section, table, td, text, th, tr, ul';
/** KaTeX writes each formula twice, neither time as text to read. */
const SKIPPED = '.katex, script, style';
/** Above and below each other in a formula: a fraction, a matrix, the limits of a sum. */
const FORMULA_ROWS =
  ':is(.mfrac, .op-limits, [class^="col-align"]) > .vlist-t > .vlist-r > .vlist > span';
/**
 * What an editor shows beside the text, such as the buttons of a sketch. What is text in it all the
 * same says so with `data-words`: a caption, the name of a link.
 */
const BESIDE_TEXT = '[contenteditable="false"]:not([data-words])';

export interface Piece {
  /** Text, or an element that is taken as a whole. */
  node: Text | Element;
  start: number;
  end: number;
}

export interface TextRead {
  text: string;
  /** What each part of it is from. */
  pieces: Piece[];
  /** Where it begins again: a paragraph, an entry of a list, a cell. A new line alone is no such place. */
  starts: number[];
}

/** The text of an element, with what each part of it is from. */
export function readText(
  root: Element,
  {
    formulas,
    isApart = () => false,
  }: {
    /**
     * `tex`: as the TeX they are written in, between dollar signs. `seen`: the letters and signs that
     * are drawn. Else they are left out.
     */
    formulas?: 'tex' | 'seen';
    /** More elements whose text is not one word with what is beside them. */
    isApart?: (element: Element) => boolean;
  } = {},
): TextRead {
  const pieces: Piece[] = [];
  const starts = [0];
  let text = '';
  const add = (node: Piece['node'], words: string) => {
    pieces.push({ node, start: text.length, end: text.length + words.length });
    text += words;
  };
  const walk = (element: Element, isText: boolean) => {
    for (const node of element.childNodes) {
      if (node instanceof Text) {
        if (isText) add(node, node.data);
        continue;
      }
      if (!(node instanceof Element)) continue;
      if (formulas === 'seen') {
        // It is drawn more than once while it is written.
        if (node.matches('[data-formula-editing]')) continue;
        if (node.matches('.mspace')) {
          add(node, ' ');
          continue;
        }
      }
      const isSkipped = node.matches(SKIPPED);
      // An item drawn as a token keeps its name aside.
      const whole =
        formulas === 'tex'
          ? isSkipped
            ? formulaOf(node)
            : node.getAttribute('data-fairuz-label')
          : null;
      const drawn = isSkipped && formulas === 'seen' ? node.querySelector('.katex-html') : null;
      const isInLine = (whole != null || drawn != null) && !node.closest('.katex-display');
      const apart = isSkipped
        ? !isInLine
        : node.matches(BLOCKS) ||
          (formulas === 'seen' && node.matches(FORMULA_ROWS)) ||
          isApart(node);
      const breakOff = () => {
        text += '\n';
        if (!node.matches('br')) starts.push(text.length);
      };
      if (apart) breakOff();
      if (whole) add(node, whole);
      else if (drawn) walk(drawn, true);
      else if (!isSkipped) {
        walk(node, (isText && !node.matches(BESIDE_TEXT)) || node.matches('[data-words]'));
      }
      if (apart) breakOff();
    }
  };
  walk(root, true);
  return { text, pieces, starts };
}

function formulaOf(element: Element): string | null {
  const tex = element.querySelector('annotation')?.textContent;
  if (!tex) return null;
  const sign = element.closest('.katex-display') ? '$$' : '$';
  return `${sign}${tex}${sign}`;
}

export function rangeOf(
  pieces: readonly Piece[],
  { start, end }: { start: number; end: number },
): Range {
  const range = document.createRange();
  const from = pieces[firstWhere(pieces, (piece) => piece.start > start) - 1];
  const to = pieces[firstWhere(pieces, (piece) => piece.start >= end) - 1];
  if (from?.node instanceof Text) {
    range.setStart(from.node, Math.min(start - from.start, from.node.length));
  } else if (from) range.setStartBefore(from.node);
  if (to?.node instanceof Text) range.setEnd(to.node, Math.min(end - to.start, to.node.length));
  else if (to) range.setEndAfter(to.node);
  return range;
}

/** Where a search fits the text of an element: all its matches, and the one to look at first. */
export function findMatchRanges(
  root: Element,
  query: SearchQuery,
): { ranges: Range[]; best: Range } | null {
  const { text, pieces } = readText(root);
  const matches = findSearchMatches(text, query);
  if (!matches) return null;
  return {
    ranges: matches.ranges.map((range) => rangeOf(pieces, range)),
    best: rangeOf(pieces, matches.best),
  };
}

const wordsIn = (text: string) => [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];

/**
 * Where in a rendered reply the words of a quote (`fragmentToQuoteText`) are. It goes by the words in
 * their order, since marks, fences and line breaks differ. A selection can begin and end inside a
 * word; `isWhole` where it does not.
 */
function placesOf(reply: Element, quote: string): { range: Range; isWhole: boolean }[] {
  const { text, pieces } = readText(reply, { formulas: 'tex' });
  const words = wordsIn(text);
  // Of a link, only what it shows.
  const wanted = wordsIn(linksAsWords(quote)).map(([word]) => word);
  const [first] = wanted;
  const last = wanted.at(-1);
  if (first === undefined || last === undefined) return [];

  const word = (i: number) => words[i]?.[0] ?? '';
  const isOne = wanted.length === 1;
  return words.slice(0, words.length - wanted.length + 1).flatMap((begin, i) => {
    const end = words[i + wanted.length - 1]!;
    const fits = isOne
      ? begin[0].includes(first)
      : begin[0].endsWith(first) &&
        end[0].startsWith(last) &&
        wanted.slice(1, -1).every((each, k) => word(i + 1 + k) === each);
    if (!fits) return [];
    const start = begin.index + (isOne ? begin[0].indexOf(first) : begin[0].length - first.length);
    return {
      range: rangeOf(pieces, {
        start,
        end: isOne ? start + first.length : end.index + last.length,
      }),
      isWhole: begin[0] === first && end[0] === last,
    };
  });
}

/** Which of the places with the words of a quote was selected, from 1; undefined for the first. */
export function placeInReply(reply: Element, quote: string, selected: Range): string | undefined {
  const places = placesOf(reply, quote);
  const at = places.findIndex(
    ({ range }) =>
      range.compareBoundaryPoints(Range.START_TO_END, selected) > 0 &&
      range.compareBoundaryPoints(Range.END_TO_START, selected) < 0,
  );
  return at > 0 || (at === 0 && !places[0]?.isWhole) ? `${at + 1}` : undefined;
}

/** Where a quote is from: the place it names, else the first with its words, whole ones before parts. */
export function findQuoted(reply: Element, quote: string, place?: string): Range | null {
  const places = placesOf(reply, quote);
  const found =
    (place ? places[Number(place) - 1] : undefined) ??
    places.find(({ isWhole }) => isWhole) ??
    places[0];
  return found?.range ?? null;
}

export function scrollerOf(element: Element): Element | null {
  for (let el: Element | null = element; el; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

/** Scrolls to a place, also sideways in what is wider than the page around it: code, a table. */
export function bringIntoView(place: Range, scroller: Element): void {
  const { startContainer } = place;
  let around = startContainer instanceof Element ? startContainer : startContainer.parentElement;
  for (; around && around !== scroller; around = around.parentElement) {
    if (around.scrollWidth <= around.clientWidth) continue;
    if (getComputedStyle(around).overflowX === 'visible') continue;
    const { left, width } = place.getBoundingClientRect();
    const target = { start: left - around.getBoundingClientRect().left, size: width };
    around.scrollBy({ left: scrollToShow(target, around.clientWidth) });
  }
  const area = place.getBoundingClientRect();
  const target = { start: area.top - scroller.getBoundingClientRect().top, size: area.height };
  // The message box of a chat lies over the end of it.
  const covered = Number.parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0;
  scroller.scrollBy({ top: scrollToShow(target, scroller.clientHeight - covered) });
}

let shown: { root: Element; end: () => void } | null = null;

/**
 * Tints what a search fits in `root` and brings it into view, until the learner clicks or types
 * there. False when nothing fits. The page itself is not changed, so an editor can be tinted.
 */
export function showMatches(root: Element, typed: string): boolean {
  const found = findMatchRanges(root, parseSearchQuery(typed));
  if (!found) return false;
  shown?.end();
  CSS.highlights.set(HIGHLIGHT, new Highlight(...found.ranges));
  const end = () => {
    root.removeEventListener('pointerdown', end);
    root.removeEventListener('beforeinput', end);
    CSS.highlights.delete(HIGHLIGHT);
    shown = null;
  };
  root.addEventListener('pointerdown', end);
  root.addEventListener('beforeinput', end);
  shown = { root, end };

  const scroller = scrollerOf(root);
  if (scroller) bringIntoView(found.best, scroller);
  return true;
}

/** Ends the tint of `showMatches`, when it is in `root`. */
export function endShownMatches(root: Element): void {
  if (shown?.root === root) shown.end();
}
