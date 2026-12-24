import {
  type ChapterLayout,
  drawingsIn,
  type InkStroke,
  isInChapter,
  letterOfDrawing,
  shiftTo,
  TEXT_ASPECT,
  type TextSettings,
  type TextStart,
} from '@fairuz/contracts';
import { areaOfPicture } from '@fairuz/contracts/in-page';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { areaUnder, exactWidth, onArea, unitOf } from '../../lib/ink/chapter.ts';
import {
  isScrolledAway,
  lettersBefore,
  lettersUnder,
  placeOfLetter,
} from '../../lib/ink/letters.ts';
import type { Erasable } from '../drawn/use-erasing.ts';
import type { OpenPart } from '../reading/use-text-column.ts';
import { InkSurface, type Paper, type Sheet } from './ink-surface.tsx';
import type { Pen } from './use-pen.ts';

/** Kept ready above and below what can be seen, in heights of the view. */
const AHEAD = 0.5;

/** The slice of a chapter to paint: what can be seen, and a little more. */
function useSlice(
  viewport: RefObject<HTMLElement | null>,
  { top, height, view: viewHeight }: { top: number; height: number; view: number },
) {
  const [slice, setSlice] = useState({ top: 0, height: 0 });
  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view) return;
    const next = (now: { top: number; height: number }) => {
      const { scrollTop, clientHeight } = view;
      const clip = (y: number) => Math.max(0, Math.min(height, y));
      const from = clip(scrollTop - top);
      const to = clip(scrollTop - top + clientHeight);
      const isThere = now.height > 0 && now.top <= from && now.top + now.height >= to;
      if (isThere && now.top + now.height <= height) return now;
      if (to <= from) return now.height === 0 ? now : { top: 0, height: 0 };
      const first = clip(Math.floor(from - clientHeight * AHEAD));
      return { top: first, height: clip(Math.ceil(to + clientHeight * AHEAD)) - first };
    };
    setSlice(next);
    // Before it is drawn: ink that comes a step later than its words would be seen to.
    const onScroll = () => {
      if (next(slice) !== slice) flushSync(() => setSlice(next));
    };
    view.addEventListener('scroll', onScroll, { passive: true });
    return () => view.removeEventListener('scroll', onScroll);
  }, [viewport, top, height, viewHeight, slice]);
  return slice;
}

/** Goes up when something in a document is scrolled, such as a wide table, and its words move. */
export function useScrolledWithin(document: Document | undefined): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!document) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setCount((now) => now + 1));
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [document]);
  return count;
}

/**
 * The ink on a part of running text: on the chapter, which keeps its lines from the first
 * stroke on, and on the pictures in it, which take theirs along wherever they go.
 */
export function ChapterInk({
  open,
  strokes,
  kept,
  flowing,
  laid,
  top,
  width,
  height,
  viewport,
  pen,
  isDark,
  pageOf,
  onScroll,
  onPress,
  drawn,
}: {
  open: OpenPart;
  strokes: readonly InkStroke[];
  /** How the chapter is laid out for good, if it is. */
  kept: ChapterLayout | null;
  /** How it is laid out until then, but for its width. */
  flowing: TextSettings & Pick<ChapterLayout, 'ratio' | 'windowHeight' | 'density'>;
  /** Another one each time the text is laid out anew. */
  laid: unknown;
  /** Where the part begins in what scrolls, and how large it is shown. */
  top: number;
  width: number;
  height: number;
  viewport: RefObject<HTMLElement | null>;
  pen: Pen;
  isDark: boolean;
  pageOf: (place: TextStart) => number;
  onScroll: (dx: number, dy: number) => void;
  onPress: () => void;
  /** What the tutor drew here. */
  drawn?: Erasable;
}) {
  const slice = useSlice(viewport, { top, height, view: flowing.windowHeight });
  const scrolled = useScrolledWithin(open.document);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- another one when something has moved
  const look = useMemo(() => ({}), [open, kept, flowing, slice, isDark, laid, height, scrolled]);
  const paper = useMemo((): Paper => {
    const { document, index, part, scale, left } = open;
    const unit = unitOf(kept ?? flowing);
    const sheet: Sheet = { x: left, y: 0, width: unit * scale, aspect: TEXT_ASPECT };

    /** Asked for only where there is ink, and then once until the text is laid out anew. */
    const areas = new Map<number, ReturnType<typeof areaOfPicture>>();
    const areaOf = (picture: number) => {
      let area = areas.get(picture);
      if (area === undefined) {
        const element = index.pictures[picture]?.element;
        areas.set(picture, (area = element ? areaOfPicture(element) : null));
      }
      return area;
    };
    /** Drawings whose letters are not where they were, or null for those out of sight with them. */
    let shifts: Map<string, Sheet | null> | null = null;
    const shiftOf = (id: string) => {
      if (!shifts) {
        shifts = new Map();
        for (const drawing of drawingsIn(strokes.filter(isInChapter))) {
          const near = letterOfDrawing(drawing);
          if (near && isScrolledAway(index, near.at)) {
            for (const { id: gone } of drawing) shifts.set(gone, null);
            continue;
          }
          const now = near && placeOfLetter(index, near.at);
          const shift = shiftTo(near, now && { x: now.x / unit, y: now.y / unit });
          if (!shift) continue;
          const moved = { x: left + shift.x * sheet.width, y: shift.y * sheet.width };
          for (const stroke of drawing) shifts.set(stroke.id, { ...sheet, ...moved });
        }
      }
      return shifts.get(id);
    };
    const pictureUnder = (stroke: InkStroke) => {
      for (const [picture, { at }] of index.pictures.entries()) {
        const area = areaOf(picture);
        const onIt = area && onArea(stroke, unit, area);
        if (onIt) return { stroke: onIt, picture, at };
      }
      return null;
    };

    return {
      sheet,
      slice,
      look,
      stretches: false,
      isDark: ({ on }) => isDark && on?.in !== 'picture',
      sheetOf: ({ id, on }) => {
        if (on?.in !== 'picture') {
          const shift = shiftOf(id);
          return shift === undefined ? sheet : shift;
        }
        const area = areaOf(on.picture);
        return (
          area && {
            x: left + area.x * scale,
            y: area.y * scale,
            width: area.width * scale,
            aspect: TEXT_ASPECT,
          }
        );
      },
      keep: (stroke) => {
        const under = pictureUnder(stroke);
        if (under) {
          const { picture, at } = under;
          const pageNum = pageOf({ part, at, picture });
          return { ...under.stroke, pageNum, on: { in: 'picture', part, picture } };
        }
        const { near, ...letters } = lettersUnder(
          document,
          index,
          areaUnder(stroke, unit),
          (kept ?? flowing).size,
        );
        const [x, y] = stroke.points[0]!;
        const first = pictureUnder({ ...stroke, size: 1, points: [stroke.points[0]!] });
        const pageNum = pageOf(
          first
            ? { part, at: first.at, picture: first.picture }
            : { part, at: lettersBefore(document, index, x * unit, y * unit) },
        );
        const { width: wide } = document.documentElement.getBoundingClientRect();
        return {
          ...stroke,
          pageNum,
          on: {
            in: 'chapter',
            part,
            layout: kept ?? { ...flowing, width: exactWidth(wide, flowing.density) },
            ...letters,
            near: near && { at: near.at, x: near.x / unit, y: near.y / unit },
          },
        };
      },
    };
  }, [open, strokes, kept, flowing, slice, isDark, pageOf, look]);

  if (slice.height === 0) return null;
  return (
    <InkSurface
      name={open.part}
      strokes={strokes}
      paper={paper}
      pen={pen}
      width={width}
      height={height}
      onScroll={onScroll}
      onPress={onPress}
      drawn={drawn}
    />
  );
}
