import { useTheme } from 'fairuz';
import { useLayoutEffect, useRef } from 'react';
import { type Rings, shoreIn } from './map-frame';
import type { Zoomed } from './map-zoom';

interface Shown {
  width: number;
  height: number;
  rings: Rings;
  view: Zoomed;
  /** It moves there, rather than being there at once. */
  glides: boolean;
}

/** More than two frames take, on a screen with 60 in a second. */
const SLOW_MS = 45;
const RESTS_MS = 90;
/** How often the land is drawn anew under way, where that is slow. */
const AGAIN_MS = 150;
const GLIDE_MS = 220;
/** This much is drawn around the frame, so that there is something to move into it. */
const AROUND = 120;

/** The lines along the shore: how far off it each one runs, and its color. They get fainter. */
const LINES = [
  [14, '--line-3'],
  [9, '--line-2'],
  [4.5, '--line-1'],
] as const;

type Paint = (
  context: CanvasRenderingContext2D,
  /** The coast, without steps that are smaller than this, and islands. */
  shore: (leastStep: number, leastIsland: number) => Path2D,
  colorOf: (name: string) => string,
) => void;

/** Each line is a wide stroke of the coast with a narrower one of the sea on it. */
const paintSea: Paint = (context, shore, colorOf) => {
  // At some distance from the shore nobody sees more of it, and a speck would only have rings.
  const path = shore(1.6, 3);
  for (const [off, color] of LINES) {
    context.lineWidth = 2 * off + 1.6;
    context.strokeStyle = colorOf(color);
    context.stroke(path);
    context.lineWidth = 2 * off;
    context.strokeStyle = colorOf('--sea');
    context.stroke(path);
  }
};
const paintLand: Paint = (context, shore, colorOf) => {
  const path = shore(0.7, 0);
  context.fillStyle = colorOf('--land');
  context.fill(path);
  context.lineWidth = 0.9;
  context.strokeStyle = colorOf('--shore');
  context.stroke(path);
};

/** Land and sea of the large map. The lines of the sea take longest to draw, so they wait for a rest. */
export const LargeCoast = (shown: Shown) => (
  <>
    <Picture {...shown} paint={paintSea} />
    <Picture {...shown} paint={paintLand} isLive />
  </>
);

const moveTo = (from: Zoomed, to: Zoomed): string => {
  const by = to.zoom / from.zoom;
  return `translate(${to.x - from.x * by}px, ${to.y - from.y * by}px) scale(${by})`;
};

/**
 * A picture of the map that goes along when that is moved, and is drawn anew: with every frame where
 * the computer is quick enough, and else now and then, or once it rests.
 */
function Picture({
  width,
  height,
  rings,
  view,
  glides,
  paint,
  isLive = false,
}: Shown & { paint: Paint; isLive?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  /** What it shows, and since when. Null when that is of something else by now. */
  const drawn = useRef<{ view: Zoomed; at: number } | null>(null);
  const isSlow = useRef(true);
  useLayoutEffect(() => {
    drawn.current = null;
  }, [width, height, rings, theme]);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const draw = () => {
      const at = performance.now();
      const scale = window.devicePixelRatio;
      canvas.width = Math.round((width + 2 * AROUND) * scale);
      canvas.height = Math.round((height + 2 * AROUND) * scale);
      context.scale(scale, scale);
      context.translate(AROUND, AROUND);
      context.lineJoin = 'round';
      const style = getComputedStyle(canvas);
      paint(
        context,
        (leastStep, leastIsland) =>
          shoreIn(rings, view, { width, height }, { around: AROUND, leastStep, leastIsland }),
        (name) => style.getPropertyValue(name),
      );
      canvas.style.transition = 'none';
      canvas.style.transform = 'none';
      drawn.current = { view, at };
      // What it takes shows only once it is on the screen.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          isSlow.current = performance.now() - at > SLOW_MS;
        }),
      );
    };
    const before = drawn.current;
    if (!before) {
      draw();
      return;
    }
    if (before.view === view) return;

    const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (glides && !isStill) {
      const glide = `transform ${GLIDE_MS}ms cubic-bezier(0.3, 0, 0.2, 1)`;
      if (view.zoom < before.view.zoom) {
        // There is more to see from further away, so it is drawn first and comes from where it was.
        draw();
        canvas.style.transform = moveTo(view, before.view);
        canvas.getBoundingClientRect();
        canvas.style.transition = glide;
        canvas.style.transform = moveTo(view, view);
        return;
      }
      canvas.style.transition = glide;
      canvas.style.transform = moveTo(before.view, view);
      const arrives = window.setTimeout(draw, GLIDE_MS + 20);
      return () => window.clearTimeout(arrives);
    }

    canvas.style.transition = 'none';
    canvas.style.transform = moveTo(before.view, view);
    const since = performance.now() - before.at;
    const wait = isSlow.current ? (isLive ? Math.max(0, AGAIN_MS - since) : RESTS_MS) : 0;
    if (wait === 0) {
      const frame = requestAnimationFrame(draw);
      return () => cancelAnimationFrame(frame);
    }
    const rests = window.setTimeout(draw, wait);
    return () => window.clearTimeout(rests);
  }, [width, height, rings, theme, view, glides, paint, isLive]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className="know-first-picture"
      style={{
        left: -AROUND,
        top: -AROUND,
        width: width + 2 * AROUND,
        height: height + 2 * AROUND,
        transformOrigin: `${AROUND}px ${AROUND}px`,
      }}
    />
  );
}
