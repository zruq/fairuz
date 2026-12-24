import {
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Selected } from './latex-edit.ts';
import { type LatexReading, PLACE_SELECTOR, placeFor, placeOfClass } from './latex-reading.ts';
import { partAt, wholeSelection } from './latex-source.ts';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Spot extends Box {
  at: number;
  mark: Element;
}

export interface Point {
  x: number;
  y: number;
}

/** What is drawn between two marks: letters, roots and lines, without the empty space around them. */
function inkBetween(first: Element, last: Element): DOMRect | null {
  const isInOrder = first.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING;
  const [start, end] = isInOrder ? [first, last] : [last, first];
  const range = document.createRange();
  range.setStartAfter(start);
  range.setEndBefore(end);
  const walker = document.createTreeWalker(range.commonAncestorContainer);
  const letters = document.createRange();
  let box: DOMRect | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    let rect: DOMRect;
    if (node instanceof Text) {
      if (!node.data.replace(/\u200B/g, '')) continue;
      letters.selectNodeContents(node);
      rect = letters.getBoundingClientRect();
    } else if (node instanceof SVGSVGElement || (node as Element).matches('.frac-line')) {
      rect = (node as Element).getBoundingClientRect();
    } else {
      continue;
    }
    if (rect.width === 0) continue;
    box = box ? union(box, rect) : rect;
  }
  return box;
}

function union(a: DOMRect, b: DOMRect): DOMRect {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return new DOMRect(
    left,
    top,
    Math.max(a.right, b.right) - left,
    Math.max(a.bottom, b.bottom) - top,
  );
}

const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

/**
 * Where the caret is at the end of a word that runs from right to left, as in `\text{مساحة}`: at the
 * left of its last letter. A mark there is laid out where the formula goes on, at the right of it.
 */
function besideRightToLeft(mark: Element): number | null {
  const words = mark.closest('.text');
  if (!words) return null;
  const letters = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
  let before: Text | null = null;
  let after: Text | null = null;
  for (let node = letters.nextNode(); node && !after; node = letters.nextNode()) {
    const isBefore = mark.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING;
    if (isBefore) before = node as Text;
    else after = node as Text;
  }
  const letter = document.createRange();
  if (before && RIGHT_TO_LEFT.test(before.data.at(-1) ?? '')) {
    letter.setStart(before, before.length - 1);
    letter.setEnd(before, before.length);
    return letter.getBoundingClientRect().left;
  }
  if (!before && after && RIGHT_TO_LEFT.test(after.data[0] ?? '')) {
    letter.setStart(after, 0);
    letter.setEnd(after, 1);
    return letter.getBoundingClientRect().right;
  }
  return null;
}

/** What a part or a selection covers in the drawing. */
function boxOf(root: Element, spots: readonly Spot[], { start, end }: Selected): Box | null {
  const inside = spots.filter(({ at }) => at >= start && at <= end);
  const first = inside[0]?.mark;
  const last = inside.at(-1)?.mark;
  if (!first || !last) return null;
  const next = last.nextElementSibling;
  const isEmpty = next?.matches('.formula-slot');
  const rect = isEmpty ? next!.getBoundingClientRect() : inkBetween(first, last);
  if (!rect) return null;
  const { left, top } = root.getBoundingClientRect();
  return { left: rect.left - left, top: rect.top - top, width: rect.width, height: rect.height };
}

/**
 * The formula as it will be, with the caret of its source in it. A click in it puts the caret there,
 * and dragging selects.
 */
export function FormulaDrawing({
  reading,
  selected,
  display,
  openedAt,
  onSelect,
}: {
  reading: LatexReading;
  selected: Selected;
  display: boolean;
  /** Where the click was that opened it: the caret goes there. */
  openedAt: Point | null;
  onSelect: (selected: Selected) => void;
}) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const layerRef = useRef<HTMLSpanElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const dragRef = useRef<number | null>(null);
  const openedAtRef = useRef(openedAt);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [spots, setSpots] = useState<Spot[]>([]);

  // Half-written LaTeX may not be a formula yet: the last one stays, faded.
  const lastRef = useRef(reading);
  if (reading.html !== null) lastRef.current = reading;
  const shown = lastRef.current;
  const isCurrent = reading.html !== null;

  const nearest = useCallback((point: Point, among: readonly Spot[]): number | null => {
    const root = rootRef.current?.getBoundingClientRect();
    if (!root) return null;
    let found: number | null = null;
    let least = Infinity;
    for (const { at, left, top, height } of among) {
      const x = point.x - root.left - left;
      const y = point.y - root.top - top;
      // How far it is over or under the letters there weighs more than how far beside.
      const beyond = y < 0 ? -y : Math.max(0, y - height);
      const distance = Math.abs(x) + beyond * 3;
      if (distance >= least) continue;
      least = distance;
      found = at;
    }
    return found;
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const layer = layerRef.current;
    if (!root || !layer) return;
    const measure = () => {
      const origin = root.getBoundingClientRect();
      const next = Array.from(layer.querySelectorAll(PLACE_SELECTOR), (mark): Spot => {
        const rect = mark.getBoundingClientRect();
        return {
          at: placeOfClass(mark.className) ?? 0,
          mark,
          left: (besideRightToLeft(mark) ?? rect.left) - origin.left,
          top: rect.top - origin.top,
          width: 0,
          height: rect.height,
        };
      }).toSorted((a, b) => a.at - b.at);
      setSpots(next);
    };
    measure();
    // The fonts of KaTeX load when they are first needed, and the text around may change size.
    const resized = new ResizeObserver(measure);
    resized.observe(layer);
    document.fonts.addEventListener('loadingdone', measure);
    return () => {
      resized.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  }, [shown.measured]);

  useEffect(() => {
    const point = openedAtRef.current;
    // What cannot be drawn has no places. Once it is repaired, the click is long over.
    if (spots.length > 0 || shown.measured === null) openedAtRef.current = null;
    if (!point || spots.length === 0) return;
    const at = nearest(point, spots);
    if (at !== null) onSelectRef.current({ start: at, end: at });
  }, [spots, nearest, shown.measured]);

  const isRange = selected.start !== selected.end;
  const caretPlace = placeFor(shown.places, selected.end);
  const caret = isRange ? undefined : spots.find(({ at }) => at === caretPlace);
  const part = isRange ? null : partAt(shown.outline, selected.end);
  const [covered, setCovered] = useState<Box | null>(null);
  const from = isRange ? selected.start : (part?.from ?? -1);
  const to = isRange ? selected.end : (part?.to ?? -1);
  useLayoutEffect(() => {
    const root = rootRef.current;
    setCovered(root && from >= 0 ? boxOf(root, spots, { start: from, end: to }) : null);
  }, [spots, from, to]);

  // A long formula scrolls along with the caret.
  useLayoutEffect(() => {
    const box = rootRef.current?.parentElement;
    const mark = caretRef.current;
    if (!display || !box || !mark || box.scrollWidth <= box.clientWidth) return;
    const { left, right } = box.getBoundingClientRect();
    const x = mark.getBoundingClientRect().left;
    const room = Math.min(48, (right - left) / 4);
    if (x < left + room) box.scrollLeft -= left + room - x;
    else if (x > right - room) box.scrollLeft += x - (right - room);
  }, [display, caret]);

  function pointAt(e: PointerEvent): number | null {
    return nearest({ x: e.clientX, y: e.clientY }, spots);
  }

  function selectTo(at: number) {
    const anchor = dragRef.current ?? at;
    const { source, outline } = reading;
    const range = { start: Math.min(anchor, at), end: Math.max(anchor, at) };
    onSelect(at === anchor ? range : wholeSelection(source, outline, range));
  }

  return (
    <span
      ref={rootRef}
      dir="ltr"
      data-display={display || undefined}
      data-stale={!isCurrent || undefined}
      className="formula-drawing"
      onPointerDown={(e) => {
        const at = e.button === 0 && isCurrent ? pointAt(e) : null;
        if (at === null) return;
        dragRef.current = e.shiftKey ? selected.start : at;
        e.currentTarget.setPointerCapture(e.pointerId);
        selectTo(at);
      }}
      onPointerMove={(e) => {
        const at = dragRef.current === null ? null : pointAt(e);
        if (at !== null) selectTo(at);
      }}
      onPointerUp={() => (dragRef.current = null)}
      onPointerCancel={() => (dragRef.current = null)}
    >
      {covered && isCurrent ? (
        <span
          aria-hidden
          data-range={isRange || undefined}
          className="formula-covered"
          style={covered}
        />
      ) : null}
      <span aria-hidden dangerouslySetInnerHTML={{ __html: shown.html ?? '' }} />
      {/* The same once more, unseen, with a mark at every place the caret can be. */}
      <span
        ref={layerRef}
        aria-hidden
        className="formula-measured"
        dangerouslySetInnerHTML={{ __html: shown.measured ?? '' }}
      />
      {caret && isCurrent ? (
        <span
          // Steady while it moves: it blinks from the start at each place.
          key={selected.end}
          ref={caretRef}
          aria-hidden
          className="formula-caret"
          style={{ left: caret.left, top: caret.top, height: caret.height }}
        />
      ) : null}
    </span>
  );
}
