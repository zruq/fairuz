import { useEffect, useRef } from 'react';
import { type FileInk, useInk } from '../../state/ink.ts';
import { type ChangeDrawings, type Pen, usePen } from './use-pen.ts';

/** What a reader has of the pen: the same for the pages of a PDF and those of a comic. */
export interface ReaderPen {
  ink: FileInk;
  pen: Pen;
  toggle: () => void;
}

export function useReaderPen(
  resourceId: string,
  {
    onTurnOn,
    onDark = false,
    onDrawings,
  }: {
    /** The pen takes every press on the pages, so nothing that waits for one may stay open. */
    onTurnOn: () => void;
    onDark?: boolean;
    /** The eraser takes drawings of the tutor off too. */
    onDrawings?: ChangeDrawings;
  },
): ReaderPen {
  const ink = useInk(resourceId);
  const pen = usePen(ink, onDark, onDrawings);

  const putAway = useRef(pen.putAway);
  putAway.current = pen.putAway;
  useEffect(() => {
    // What has a use of its own for Escape comes first: a stroke, a menu, the colors.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) putAway.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return {
    ink,
    pen,
    toggle: () => {
      if (pen.isOn) {
        pen.putAway();
        return;
      }
      onTurnOn();
      pen.turnOn();
    },
  };
}
