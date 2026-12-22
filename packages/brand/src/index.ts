/**
 * How the logo is drawn and how it moves, for the app and the website. It imports only types, so
 * that it works with React, with Astro and in a plain script.
 */
export { type Cut, MARK_CUTS } from './mark-cuts.ts';
export { OPTICAL_SCALE, WORDMARKS } from './wordmarks.ts';
export { frameOf } from './reactions/frame.ts';
export { draw, PARTS, play, type PlayOptions } from './reactions/play.ts';
export { NODS } from './reactions/poses.ts';
