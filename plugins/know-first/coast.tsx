import { useId } from 'react';

/** How far off the coast the line runs. */
const OFF = 3.5;

/**
 * Land and sea of the small map. Along the shore runs a line, as engravers drew water: a wide stroke
 * of the coast with a narrower one of the sea on it, and the land on both.
 */
export function Coast({ width, height, coast }: { width: number; height: number; coast: string }) {
  const id = useId();
  return (
    <svg viewBox={`0 0 ${width} ${height}`} aria-hidden className="know-first-coast">
      <use href={`#${id}`} data-line style={{ strokeWidth: 2 * OFF + 1.6 }} />
      <use href={`#${id}`} data-sea style={{ strokeWidth: 2 * OFF }} />
      <path id={id} d={coast} />
    </svg>
  );
}
