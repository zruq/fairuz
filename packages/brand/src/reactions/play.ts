import type { Reaction } from '@fairuz/contracts';
import type { Cut } from '../mark-cuts.ts';
import { type Frame, frameOf, MAX_BITS } from './frame.ts';
import { ACTS } from './poses.ts';

/** Under reduced motion one still says it. */
const STILL_MS = 1800;

const BITS = Array.from({ length: MAX_BITS });
/** The `data-part` of each `<path>` a reaction is drawn with, from the back to the front. */
export const PARTS: readonly string[] = [
  ...BITS.map(() => 'bit-behind'),
  'nuqta-behind',
  'arc',
  'nuqta',
  ...BITS.map(() => 'bit'),
];

export interface PlayOptions {
  reaction: Reaction;
  cut: Cut;
  /** By `performance.now()`. One that began before goes on from there. */
  startsAt: number;
  onEnd: () => void;
}

/**
 * Draws a reaction into an `<svg>` that has the `PARTS`, with `data-playing` on it meanwhile.
 * What it returns ends the reaction and draws the logo again. Apart from React, because the website
 * plays reactions too, and because this happens on every frame.
 */
export function play(svg: SVGSVGElement, { reaction, cut, startsAt, onEnd }: PlayOptions) {
  const { ms, peak } = ACTS[reaction];
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isRtl = document.documentElement.dir === 'rtl';
  let next = 0;
  const step = () => {
    const t = performance.now() - startsAt;
    if (t >= (isStill ? STILL_MS : ms)) {
      onEnd();
      return;
    }
    if (t >= 0) {
      svg.dataset.playing = '';
      draw(svg, frameOf(reaction, isStill ? peak : t, cut, isRtl));
    }
    next = requestAnimationFrame(step);
  };
  step();
  return () => {
    cancelAnimationFrame(next);
    delete svg.dataset.playing;
    draw(svg, frameOf(null, 0, cut));
  };
}

/** Draws one moment into an `<svg>` that has the `PARTS`. */
export function draw(svg: SVGSVGElement, { arc, nuqta, isBehind, bits }: Frame) {
  const set = (part: string, d: string) =>
    svg.querySelector(`[data-part=${part}]`)?.setAttribute('d', d);
  set('arc', arc);
  set('nuqta', isBehind ? '' : nuqta);
  set('nuqta-behind', isBehind ? nuqta : '');
  for (const behind of [true, false]) {
    const shown = bits.filter((bit) => bit.isBehind === behind);
    const paths = svg.querySelectorAll<SVGPathElement>(
      `[data-part=${behind ? 'bit-behind' : 'bit'}]`,
    );
    paths.forEach((path, i) => {
      const bit = shown[i];
      path.setAttribute('d', bit?.path ?? '');
      path.setAttribute('opacity', String(bit?.opacity ?? 0));
      path.dataset.tone = bit?.tone ?? 'nuqta';
    });
  }
}
