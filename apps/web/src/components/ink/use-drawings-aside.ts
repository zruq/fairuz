import type { InkStroke } from '@fairuz/contracts';
import { useState } from 'react';
import type { KeptChapter } from '../reading/text-frame.tsx';
import type { SeenParts } from '../reading/use-text-column.ts';
import { type InkOfPart, NO_STROKES } from './use-ink-of-parts.ts';

const NO_PARTS: ReadonlySet<number> = new Set();

export interface DrawingsAside {
  /** Of what can be seen now, for the toolbar and its menu. */
  here: 'none' | 'shown' | 'aside';
  /** A chapter is as large as there is room for, and not as large as the learner wants the text. */
  hasNoRoom: boolean;
  /** They asked for larger text there. */
  isAskedInVain: boolean;
  /** What is shown of the ink of a part, and how its chapter is laid out for that. */
  shownOf: (part: number) => { strokes: readonly InkStroke[]; kept: KeptChapter | null };
  putAside: () => void;
  /** Without a part, those that can be seen. */
  show: (part?: number) => void;
  showAll: () => void;
  /** The learner asked for larger or smaller text, or, with null, has gone on to something else. */
  ask: (direction: 1 | -1 | null) => void;
}

/**
 * A chapter that was drawn in is never wider than the window, so that its text may not get as large
 * as the learner needs it. Then they can read it without its drawings until they want them back, or
 * close the file: it flows, as if nobody had drawn in it. What is on its pictures stays.
 */
export function useDrawingsAside({
  inkOf,
  reading,
  seen,
  scaleOf,
  size,
  width,
}: {
  inkOf: ReadonlyMap<number, InkOfPart>;
  /** The part at the top of the view, which a short last one never gets to. */
  reading: number;
  seen: SeenParts;
  /** How much larger than it was laid out a part is shown, if it is there. */
  scaleOf: (part: number) => number | undefined;
  /** Of the text, as the learner wants it. */
  size: number;
  /** Of the view. */
  width: number;
}): DrawingsAside {
  const [aside, setAside] = useState(NO_PARTS);
  /** Where they last asked for larger text, and how wide the view was then. */
  const [asked, setAsked] = useState<{ part: number; width: number } | null>(null);

  const keptOf = (part: number) => inkOf.get(part)?.kept ?? null;
  const inView = Array.from({ length: seen.last - seen.first + 1 }, (_, i) => seen.first + i);
  const all = [reading, seen.middle, ...inView].filter((part) => keptOf(part) !== null);
  const isAside = (part: number) => aside.has(part);
  // One that only looks in at the foot of the view is not what is being read, unless it is all
  // there is to come.
  const isRead = (part: number) => part === reading || part === seen.middle || seen.isEnd;
  const large = all.find((part) => !isAside(part) && isRead(part));
  const scale = large === undefined ? undefined : scaleOf(large);
  const hasNoRoom =
    large !== undefined && scale !== undefined && scale < size / keptOf(large)!.layout.size - 1e-3;

  const show = (parts: readonly number[]) => {
    setAside((now) => new Set([...now].filter((part) => !parts.includes(part))));
    setAsked(null);
  };
  return {
    // The way back is there for as long as something is put aside in sight.
    here: all.some(isAside) ? 'aside' : large !== undefined ? 'shown' : 'none',
    hasNoRoom,
    isAskedInVain: hasNoRoom && asked?.part === large && asked?.width === width,
    shownOf: (part) => {
      const ink = inkOf.get(part);
      if (!ink) return { strokes: NO_STROKES, kept: null };
      return aside.has(part)
        ? { strokes: ink.onPictures, kept: null }
        : { strokes: ink.strokes, kept: ink.kept };
    },
    putAside: () => {
      if (large !== undefined) setAside((now) => new Set([...now, large]));
      setAsked(null);
    },
    show: (part) => show(part === undefined ? all : [part]),
    showAll: () => {
      setAside(NO_PARTS);
      setAsked(null);
    },
    ask: (direction) =>
      setAsked(direction === 1 && large !== undefined ? { part: large, width } : null),
  };
}
