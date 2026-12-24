import type { CSSProperties } from 'react';
import { FairuzMark } from '../brand/fairuz-mark.tsx';
import type { GuidedInReader } from './guided-in-reader.ts';

export const PART_END_SIZE = 34;
const SIZE = PART_END_SIZE;
/** From the text to the mark, in CSS pixels. */
const OUT = 10;

/** In that margin, but always on the page. */
const besideText = (x: number, side: 'left' | 'right'): CSSProperties =>
  side === 'left'
    ? { left: `max(calc(${x * 100}% - ${OUT + SIZE}px), 2px)` }
    : { left: `min(calc(${x * 100}% + ${OUT}px), calc(100% - ${SIZE + 2}px))` };

/**
 * The tutor waits where a part ends. Its mark is a fermata, the sign to stay on a note for as
 * long as you need, and takes the learner on. Colors are the paper's: a page is light in both themes.
 */
export function PartEndMark({
  guided,
  x,
  y,
  height,
  side,
  onPaper = true,
}: {
  guided: Pick<GuidedInReader, 'label' | 'onGoOn'>;
  /** The edge of the text, as a share of the page, and on which side of it the mark stands. */
  x: number;
  /** The last line of the part. */
  y: number;
  height: number;
  side: 'left' | 'right';
  /** On a page, rather than in text that follows the theme. */
  onPaper?: boolean;
}) {
  return (
    <button
      type="button"
      data-part-end
      title={guided.label}
      aria-label={guided.label}
      onClick={guided.onGoOn}
      style={{
        ...besideText(x, side),
        top: `calc(${(y + height / 2) * 100}% - ${SIZE / 2}px)`,
        width: SIZE,
        height: SIZE,
      }}
      className={`work-in absolute grid cursor-pointer place-items-center rounded-control ${
        onPaper ? 'text-[#0f2830] hover:bg-[#084a60]/12' : 'text-stone-900 hover:bg-tint'
      }`}
    >
      <FairuzMark size={20} nuqtaColor={onPaper ? '#017e99' : undefined} />
    </button>
  );
}
