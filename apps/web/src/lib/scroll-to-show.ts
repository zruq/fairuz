/** Room kept above a passage too long to fit the view. */
const MARGIN = 24;

/**
 * How far to scroll so that a stretch of content is in view: nothing when it already is, centred
 * when it fits, else its beginning at the top. `start` counts from the view's near edge.
 */
export function scrollToShow(target: { start: number; size: number }, viewSize: number): number {
  const { start, size } = target;
  if (start >= 0 && start + size <= viewSize) return 0;
  return size + MARGIN * 2 <= viewSize ? start - (viewSize - size) / 2 : start - MARGIN;
}
