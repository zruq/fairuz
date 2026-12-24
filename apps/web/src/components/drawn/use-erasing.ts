import { useMemo, useRef, useState } from 'react';
import { drawingsAt, type SeenDrawing } from '../../lib/drawn/sheets.ts';

/** Drawings of the tutor under the eraser of the learner's pen, which takes each off as a whole. */
export interface Erasable {
  /** Those under something round, in CSS pixels of what the hand is on. */
  at: (point: { x: number; y: number }, radius: number) => readonly string[];
  /** Those that are gone once the hand is lifted. */
  fade: (ids: ReadonlySet<string>) => void;
}

const NONE: ReadonlySet<string> = new Set();

export function useErasing(seen: readonly SeenDrawing[]): {
  fading: ReadonlySet<string>;
  erasable: Erasable;
} {
  const [fading, setFading] = useState(NONE);
  const latest = useRef(seen);
  latest.current = seen;
  const erasable = useMemo(
    (): Erasable => ({
      at: (point, radius) => drawingsAt(latest.current, point, radius),
      fade: (ids) => setFading((now) => (now.size === ids.size ? now : new Set(ids))),
    }),
    [],
  );
  return { fading, erasable };
}
