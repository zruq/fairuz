/** Of the pictures that one run of Python gives back. The worker is told the first two with each run. */
export const PICTURE_LIMITS = { count: 4, bytes: 2 * 1024 * 1024 };
export const MAX_PICTURE_SIDE = 4000;

/** How many it drew that nobody gets to see. */
export interface PicturesLeftOut {
  tooMany: number;
  tooLarge: number;
}
