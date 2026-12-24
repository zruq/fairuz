import { type InkStroke, isInChapter, type ReadingText } from '@fairuz/contracts';
import { useMemo, useRef } from 'react';
import { sidesOfInk, unitOf } from '../../lib/ink/chapter.ts';
import type { FileInk } from '../../state/ink.ts';
import type { KeptChapter } from '../reading/text-frame.tsx';

export const NO_STROKES: readonly InkStroke[] = [];

export interface InkOfPart {
  strokes: readonly InkStroke[];
  /** Those on its pictures, which need no lines to stay where they are. */
  onPictures: readonly InkStroke[];
  /** How the chapter is laid out as long as there is ink on it. The first stroke says so. */
  kept: KeptChapter | null;
}

const isSame = (a: readonly InkStroke[], b: readonly InkStroke[]) =>
  a.length === b.length && a.every((stroke, i) => stroke === b[i]);

/** The ink on the running text of a file, by part. That of a part stays the same until it changes. */
export function useInkOfParts(ink: FileInk, text: ReadingText): ReadonlyMap<number, InkOfPart> {
  const before = useRef<ReadonlyMap<number, InkOfPart>>(new Map());
  return useMemo(() => {
    const strokes = ink.drawnPages.flatMap((page) => ink.onPage(page));
    const onParts = strokes.filter(({ on }) => on !== null && !text.parts[on.part]?.page);
    const parts = Map.groupBy(onParts, ({ on }) => on!.part);
    const next = new Map<number, InkOfPart>();
    for (const [part, unordered] of parts) {
      // They come by page, and the first one of the chapter can be on any of its pages.
      const own = unordered.toSorted((a, b) =>
        a.createdAt === b.createdAt ? (a.id < b.id ? -1 : 1) : a.createdAt < b.createdAt ? -1 : 1,
      );
      const known = before.current.get(part);
      if (known && isSame(known.strokes, own)) {
        next.set(part, known);
        continue;
      }
      const layout = own.find(isInChapter)?.on.layout;
      const kept = layout ? { layout, ink: sidesOfInk(own, unitOf(layout)) } : null;
      const onPictures = kept ? own.filter(({ on }) => on?.in === 'picture') : own;
      next.set(part, { strokes: own, onPictures, kept });
    }
    before.current = next;
    return next;
  }, [ink, text]);
}
