import { useMemo } from 'react';
import type { FileInk } from '../../state/ink.ts';
import type { Erasable } from '../drawn/use-erasing.ts';
import { InkSurface, type Paper } from './ink-surface.tsx';
import type { Pen } from './use-pen.ts';

/** The ink on a page that keeps its shape: of a PDF, or of a fixed size in a text. */
export function InkLayer({
  pageNum,
  ink,
  pen,
  width,
  height,
  onScroll,
  onPress,
  drawn,
}: {
  pageNum: number;
  ink: FileInk;
  pen: Pen;
  /** Of the page, in CSS pixels. */
  width: number;
  height: number;
  onScroll: (dx: number, dy: number) => void;
  onPress: () => void;
  /** What the tutor drew here. */
  drawn?: Erasable;
}) {
  const paper = useMemo((): Paper => {
    const sheet = { x: 0, y: 0, width, aspect: height / width };
    return {
      sheet,
      sheetOf: () => sheet,
      isDark: () => false,
      keep: (stroke) => ({ ...stroke, pageNum }),
      slice: { top: 0, height },
      look: null,
      // Its shape stays, so the picture there is can stretch until a new one is drawn.
      stretches: true,
    };
  }, [pageNum, width, height]);
  return (
    <InkSurface
      name={pageNum}
      strokes={ink.onPage(pageNum)}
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
