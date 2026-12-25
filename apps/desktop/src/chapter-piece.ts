/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { type ChapterPiece, type PaintedInk, shiftTo } from '@fairuz/contracts';
import { areaOfPicture, fitWide } from '@fairuz/contracts/in-page';
import type { BookWindow } from './book-window.ts';

/**
 * Ink on running text, for the tutor's picture. What says so in its first line runs in the
 * page, and can use nothing from outside itself.
 */

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Place {
  x: number;
  y: number;
}

/** In the page: lays the chapter out as wide as it was, in the pixels of the screen it was on. */
async function layOut(
  fit: typeof fitWide,
  { width, density }: Pick<ChapterPiece, 'width' | 'density'>,
): Promise<{ height: number; left: number; right: number }> {
  const frame = document.querySelector('iframe')!;
  const zoom = density / devicePixelRatio;
  frame.style.width = `${width}px`;
  frame.style.setProperty('zoom', String(zoom));
  frame.style.transform = `scale(${1 / zoom})`;
  const inside = frame.contentDocument!;
  const root = inside.documentElement;
  // Fonts are only asked for once something is laid out in them.
  root.getBoundingClientRect();
  await inside.fonts.ready;
  fit(inside);
  const { height } = root.getBoundingClientRect();
  frame.style.height = `${Math.ceil(height)}px`;
  const { left, right } = inside.body.getBoundingClientRect();
  return { height, left, right };
}

/**
 * In the page: where letters and pictures are, in the frame if there is one. Letters are counted
 * without spaces, as in a `TextPlace`.
 */
function find(
  areaOf: typeof areaOfPicture,
  wanted: {
    letters: Array<number | null>;
    pictures: Array<number | null>;
    piece: Pick<ChapterPiece, 'start' | 'end' | 'pictures'> | null;
  },
): {
  letters: Array<Place | null>;
  pictures: Array<ReturnType<typeof areaOf>>;
  piece: Pick<Box, 'top' | 'bottom'> | null;
} {
  const page = document.querySelector('iframe')?.contentDocument ?? document;
  const nodes: Text[] = [];
  /** How many letters come before each. */
  const starts: number[] = [];
  let count = 0;
  const walk = (parent: Node) => {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const length = (node as Text).data.replace(/\s/g, '').length;
        if (length === 0) continue;
        nodes.push(node as Text);
        starts.push(count);
        count += length;
      } else if (!/^(?:style|script|template)$/i.test(node.nodeName)) walk(node);
    }
  };
  walk(page.body);
  const pointAt = (letter: number): { node: Text; offset: number } | null => {
    let low = 0;
    let high = nodes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (starts[middle]! <= letter) low = middle + 1;
      else high = middle;
    }
    const node = nodes[low - 1];
    if (!node) return null;
    let left = letter - starts[low - 1]!;
    for (let i = 0; i < node.data.length; i++) {
      if (/\s/.test(node.data[i]!)) continue;
      if (left === 0) return { node, offset: i };
      left -= 1;
    }
    return null;
  };
  const rangeOf = (start: number, end: number): Range | null => {
    const [from, to] = [pointAt(start), pointAt(Math.max(start, end - 1))];
    if (!from || !to) return null;
    const range = page.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset + 1);
    return range;
  };
  const drawn = [...page.body.querySelectorAll('img, svg:not(svg svg)')];
  const areaAt = (picture: number) => {
    const element = drawn[picture];
    return element ? areaOf(element) : null;
  };

  // A wide table that scrolls shows the cells that were drawn on.
  for (const letter of wanted.letters) {
    const range = letter === null ? null : rangeOf(letter, letter + 1);
    const table = range?.startContainer.parentElement?.closest('[data-fairuz-wide="scrolls"]');
    if (!range || !table) continue;
    const [at, room] = [range.getBoundingClientRect(), table.getBoundingClientRect()];
    const isAway = at.left < room.left || at.right > room.right;
    if (isAway) table.scrollLeft += at.left - room.left - room.width / 2;
  }

  let piece: { top: number; bottom: number } | null = null;
  const add = (top: number, bottom: number) => {
    piece ??= { top, bottom };
    piece.top = Math.min(piece.top, top);
    piece.bottom = Math.max(piece.bottom, bottom);
  };
  if (wanted.piece) {
    const { start, end, pictures } = wanted.piece;
    const lines = end > start ? rangeOf(start, end)?.getClientRects() : null;
    for (const { width, height, top, bottom } of lines ?? []) {
      if (width > 0 && height > 0) add(top, bottom);
    }
    for (let i = pictures[0]; i < pictures[1]; i++) {
      const area = areaAt(i);
      if (!area) continue;
      add(area.y, area.y + area.height);
    }
  }
  return {
    letters: wanted.letters.map((letter) => {
      const box = letter === null ? null : rangeOf(letter, letter + 1)?.getBoundingClientRect();
      return box ? { x: box.x, y: box.y } : null;
    }),
    pictures: wanted.pictures.map((picture) => (picture === null ? null : areaAt(picture))),
    piece,
  };
}

/** Ink that is where it belongs: the corner of what it was drawn on, and how wide that is. */
export interface InkInPlace extends Pick<PaintedInk, 'paths' | 'bounds'> {
  x: number;
  y: number;
  unit: number;
}

/** In the page: puts ink over it, where none of the book's styles reach, and has it painted. */
async function draw(ink: readonly InkInPlace[]): Promise<void> {
  // A book can have something of that name, but no frame.
  const over = document.querySelector('iframe')?.parentElement ?? document.documentElement;
  for (const { x, y, unit, paths } of ink) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 1000 1000');
    const style = {
      position: 'absolute',
      left: `${x}px`,
      top: `${y}px`,
      width: `${unit}px`,
      height: `${unit}px`,
      overflow: 'visible',
      'z-index': '2147483647',
    };
    svg.style.setProperty('all', 'initial', 'important');
    for (const [name, value] of Object.entries(style)) {
      svg.style.setProperty(name, value, 'important');
    }
    svg.innerHTML = paths;
    over.append(svg);
  }
  // Else a picture could be taken from just before.
  for (let i = 0; i < 2; i++) await new Promise((next) => requestAnimationFrame(next));
}

/** In the page: moves the chapter so that a piece of it is what the window shows. */
function show({ left, top, scale }: { left: number; top: number; scale: number }): void {
  const chapter = document.querySelector<HTMLElement>('#chapter')!;
  chapter.style.transform = `scale(${scale}) translate(${-left}px, ${-top}px)`;
}

/** Where each drawing belongs, now that everything has its place. What is on nothing is left out. */
export function inPlace(
  ink: readonly PaintedInk[],
  found: Pick<ReturnType<typeof find>, 'letters' | 'pictures'>,
  unit: number,
): InkInPlace[] {
  return ink.flatMap(({ picture, near, paths, bounds }, i) => {
    if (picture !== null) {
      const area = found.pictures[i];
      return area ? [{ paths, bounds, x: area.x, y: area.y, unit: area.width }] : [];
    }
    const letter = found.letters[i];
    const now = letter ? { x: letter.x / unit, y: letter.y / unit } : null;
    const { x, y } = shiftTo(near, now) ?? { x: 0, y: 0 };
    return [{ paths, bounds, x: x * unit, y: y * unit, unit }];
  });
}

/** Ink that goes on past the piece is shown whole, if it is not longer than this, in pixels. */
const MOST_BEYOND = 400;

/**
 * What to show of a chapter: from the first line asked for to the last with some room, and of its
 * width the column, and the ink as far beside it as it goes. What a book hides far to the side, or
 * a wide table that scrolls, does not make it wider.
 */
export function pieceWith(
  piece: Pick<Box, 'top' | 'bottom'> | null,
  ink: readonly InkInPlace[],
  { height, left, right, room }: { height: number; left: number; right: number; room: number },
): Box {
  const lines = piece ?? { top: 0, bottom: height };
  const shown = { left, right, top: lines.top - room, bottom: lines.bottom + room };
  for (const { x, y, unit, bounds } of ink) {
    const [top, bottom] = [y + (bounds.top * unit) / 1000, y + (bounds.bottom * unit) / 1000];
    if (bottom < lines.top - room || top > lines.bottom + room) continue;
    shown.left = Math.min(shown.left, x + (bounds.left * unit) / 1000);
    shown.right = Math.max(shown.right, x + (bounds.right * unit) / 1000);
    shown.top = Math.min(shown.top, Math.max(top, lines.top - MOST_BEYOND));
    shown.bottom = Math.max(shown.bottom, Math.min(bottom, lines.bottom + MOST_BEYOND));
  }
  return { ...shown, top: Math.max(0, shown.top), bottom: Math.min(height, shown.bottom) };
}

const wantedOf = (ink: readonly PaintedInk[]) => ({
  letters: ink.map(({ near }) => near?.at ?? null),
  pictures: ink.map(({ picture }) => picture),
});

/** Draws ink over what the page shows by itself: only what is on a picture has a place there. */
export async function drawOnPictures(
  { call }: Pick<BookWindow, 'call'>,
  ink: readonly PaintedInk[],
): Promise<void> {
  const onPictures = ink.filter(({ picture }) => picture !== null);
  if (onPictures.length === 0) return;
  const found = await call(find, areaOfPicture, { ...wantedOf(onPictures), piece: null });
  await call(draw, inPlace(onPictures, found, 1));
}

/** Lays a chapter out in the frame, and shows a piece of it. Returns how large that is. */
export async function showPiece(
  { call }: Pick<BookWindow, 'call'>,
  chapter: ChapterPiece,
  ink: readonly PaintedInk[],
  scaleOf: (width: number, height: number) => number,
): Promise<{ width: number; height: number }> {
  const { width, density, unit, start, end, pictures, room } = chapter;
  const laid = await call(layOut, fitWide, { width, density });
  const piece = { start, end, pictures };
  const found = await call(find, areaOfPicture, { ...wantedOf(ink), piece });
  const placed = inPlace(ink, found, unit);
  const { left, top, right, bottom } = pieceWith(found.piece, placed, { ...laid, room });
  const scale = scaleOf(right - left, bottom - top);
  await call(draw, placed);
  await call(show, { left, top, scale });
  return { width: (right - left) * scale, height: (bottom - top) * scale };
}
