import type { TutorDrawing } from '@fairuz/contracts';
import { areaOfPicture } from '@fairuz/contracts/in-page';
import { type ReactNode, useLayoutEffect, useState } from 'react';
import {
  paperOfPage,
  type SeenDrawing,
  sheetOnPaper,
  sheetOnWords,
} from '../../lib/drawn/sheets.ts';
import { linesAt } from '../../lib/text-marks.ts';
import type { ReaderDrawings } from '../../state/tutor-drawings.ts';
import { useScrolledWithin } from '../ink/chapter-ink.tsx';
import type { OpenPart } from '../reading/use-text-column.ts';
import { DrawingLayer } from './drawing-layer.tsx';
import { type Erasable, useErasing } from './use-erasing.ts';

const NOTHING: readonly SeenDrawing[] = [];

/**
 * What the tutor drew on a part of a text: on a page that the text lays out itself, on the
 * pictures, and under the words, wherever those are now. The learner's ink lies over it.
 */
export function DrawnInPart({
  open,
  drawings,
  playing,
  laid,
  width,
  height,
  isPage,
  isDark,
  children,
}: {
  /** Undefined until its text is there. */
  open: OpenPart | undefined;
  drawings: readonly TutorDrawing[];
  playing: ReaderDrawings['playing'];
  /** Another one each time the text is laid out anew. */
  laid: unknown;
  /** Of the part as it is shown, in CSS pixels. */
  width: number;
  height: number;
  /** A page of a fixed size. */
  isPage: boolean;
  isDark: boolean;
  children: (erasable: Erasable) => ReactNode;
}) {
  const scrolled = useScrolledWithin(open?.document);
  const [seen, setSeen] = useState(NOTHING);
  useLayoutEffect(() => {
    if (drawings.length === 0 || !open) {
      setSeen(NOTHING);
      return;
    }
    const { document, index, part, scale, left } = open;
    const shownAt = (box: { x: number; y: number; width: number; height: number }) => ({
      x: left + box.x * scale,
      y: box.y * scale,
      width: box.width * scale,
      height: box.height * scale,
    });
    setSeen(
      drawings.map((drawing): SeenDrawing => {
        const page = isPage ? paperOfPage(drawing) : undefined;
        const onPictures = drawing.papers.flatMap((paper) => {
          if (paper.picture?.part !== part) return [];
          const element = index.pictures[paper.picture.picture]?.element;
          const area = element && areaOfPicture(element);
          return area ? [sheetOnPaper(drawing, paper, shownAt(area))] : [];
        });
        const words = sheetOnWords(drawing, { width, height }, (place) =>
          place.part === part ? linesAt(document, index, place).map(shownAt) : [],
        );
        return {
          drawing,
          sheets: [
            ...(page ? [sheetOnPaper(drawing, page, { x: 0, y: 0, width })] : []),
            ...onPictures,
            ...(words ? [words] : []),
          ],
        };
      }),
    );
  }, [open, drawings, laid, width, height, isPage, scrolled]);
  const { fading, erasable } = useErasing(seen);
  return (
    <>
      <DrawingLayer
        seen={seen}
        playing={playing}
        fading={fading}
        // A page of a fixed size is light in both themes, with its words.
        isDark={isDark && !isPage}
      />
      {children(erasable)}
    </>
  );
}
