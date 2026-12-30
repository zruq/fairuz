import type { Point } from './place-labels';

/** What of a map is in its frame: a point of it stands at `point * zoom + (x, y)`. */
export interface Zoomed extends Point {
  zoom: number;
}
interface Frame {
  width: number;
  height: number;
}

export const WHOLE: Zoomed = { zoom: 1, x: 0, y: 0 };

const between = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));

/** No edge of the map comes into the frame. */
export const within = ({ zoom, x, y }: Zoomed, { width, height }: Frame): Zoomed => ({
  zoom,
  x: between(width * (1 - zoom), x, 0),
  y: between(height * (1 - zoom), y, 0),
});

export const moved = (now: Zoomed, by: Point, frame: Frame): Zoomed =>
  within({ zoom: now.zoom, x: now.x + by.x, y: now.y + by.y }, frame);

/** Closer or further away. What is at a point of the frame stays there. */
export function closer(now: Zoomed, factor: number, at: Point, frame: Frame, most: number): Zoomed {
  const zoom = between(1, now.zoom * factor, most);
  const by = zoom / now.zoom;
  return within({ zoom, x: at.x - (at.x - now.x) * by, y: at.y - (at.y - now.y) * by }, frame);
}

export const placed = ({ zoom, x, y }: Zoomed, point: Point): Point => ({
  x: point.x * zoom + x,
  y: point.y * zoom + y,
});

/** Moved so that a point of the map is in the middle, unless it is in the frame already. */
export function showing(now: Zoomed, point: Point, frame: Frame): Zoomed {
  const { x, y } = placed(now, point);
  if (x >= 0 && y >= 0 && x <= frame.width && y <= frame.height) return now;
  return moved(now, { x: frame.width / 2 - x, y: frame.height / 2 - y }, frame);
}
