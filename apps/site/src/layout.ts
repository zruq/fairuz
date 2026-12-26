/**
 * Two widths at which the layout changes. The same are in the stylesheets, where they cannot be
 * read from here.
 */

/** The pictures are cut for a phone. */
export const PHONE = '(max-width: 979px)';
/** One thing under the other, also on a screen that is wide but not much wider than high. */
const STACKED = [PHONE, '(max-aspect-ratio: 23/20)'];

/** For `sizes`: how wide a picture is when things are stacked, and otherwise. */
export const sizesOf = (stacked: string, otherwise: string) =>
  [...STACKED.map((query) => `${query} ${stacked}`), otherwise].join(', ');
