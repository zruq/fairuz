/**
 * Geometry for the tutor's drawings: route arrows between the shapes they connect, and
 * find a spot beside the learner's drawing where a new diagram overlaps nothing. Pure functions
 * over the few element fields they read, so they test without a canvas.
 */

export interface PlacedElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  containerId?: string | null;
  points?: readonly (readonly [number, number])[];
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  groupIds?: readonly string[];
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Space left between the learner's drawing and the tutor's, in scene pixels. */
export const PLACEMENT_GAP = 80;
/** The group each drawing of the tutor's is in, with its own id after this. */
export const TUTOR_GROUP = 'tutor_';
/** Of a board as it is mostly seen: nobody may have it open. */
const ASPECT = 1.6;
/** Space between an arrow tip and the shape it points at. */
const ARROW_GAP = 6;

function isLinear(el: PlacedElement): boolean {
  return el.type === 'arrow' || el.type === 'line';
}

export function elementBounds(el: PlacedElement): Bounds {
  if (isLinear(el) && el.points && el.points.length > 0) {
    const xs = el.points.map((p) => el.x + p[0]);
    const ys = el.points.map((p) => el.y + p[1]);
    return {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
    };
  }
  return { minX: el.x, minY: el.y, maxX: el.x + el.width, maxY: el.y + el.height };
}

export function sceneBounds(elements: readonly PlacedElement[]): Bounds | null {
  let out: Bounds | null = null;
  for (const el of elements) {
    if (el.isDeleted) continue;
    const b = elementBounds(el);
    out = out
      ? {
          minX: Math.min(out.minX, b.minX),
          minY: Math.min(out.minY, b.minY),
          maxX: Math.max(out.maxX, b.maxX),
          maxY: Math.max(out.maxY, b.maxY),
        }
      : b;
  }
  return out;
}

/** Where a ray from the shape's centre toward `toward` leaves its outline (plus a small gap). */
export function edgePoint(
  shape: PlacedElement,
  toward: { x: number; y: number },
  gap = ARROW_GAP,
): { x: number; y: number } {
  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: cx, y: cy };
  const ux = dx / len;
  const uy = dy / len;
  const a = Math.max(shape.width / 2, 1);
  const b = Math.max(shape.height / 2, 1);
  let s: number;
  if (shape.type === 'ellipse') {
    s = 1 / Math.sqrt((ux / a) ** 2 + (uy / b) ** 2);
  } else if (shape.type === 'diamond') {
    s = 1 / (Math.abs(ux) / a + Math.abs(uy) / b);
  } else {
    s = Math.min(ux === 0 ? Infinity : a / Math.abs(ux), uy === 0 ? Infinity : b / Math.abs(uy));
  }
  return { x: cx + ux * (s + gap), y: cy + uy * (s + gap) };
}

function centre(el: PlacedElement): { x: number; y: number } {
  return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
}

/**
 * Straight arrows and lines between the two shapes they are bound to, edge to edge, with their
 * label re-centred. Excalidraw's converter records the bindings but keeps the coordinates it was
 * given, so without this the tutor would have to compute every arrow by hand.
 */
export function routeBoundArrows<T extends PlacedElement>(elements: readonly T[]): T[] {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const moved = new Map<string, T>();
  for (const el of elements) {
    if (!isLinear(el)) continue;
    const from = el.startBinding ? byId.get(el.startBinding.elementId) : undefined;
    const to = el.endBinding ? byId.get(el.endBinding.elementId) : undefined;
    if (!from || !to || from === to) continue;
    const p0 = edgePoint(from, centre(to));
    const p1 = edgePoint(to, centre(from));
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    moved.set(el.id, {
      ...el,
      x: p0.x,
      y: p0.y,
      width: Math.abs(dx),
      height: Math.abs(dy),
      points: [
        [0, 0],
        [dx, dy],
      ],
    });
  }
  return elements.map((el) => {
    const routed = moved.get(el.id);
    if (routed) return routed;
    const container = el.containerId ? moved.get(el.containerId) : undefined;
    if (container && el.type === 'text') {
      const midX = container.x + (container.points?.[1]?.[0] ?? 0) / 2;
      const midY = container.y + (container.points?.[1]?.[1] ?? 0) / 2;
      return { ...el, x: midX - el.width / 2, y: midY - el.height / 2 };
    }
    return el;
  });
}

/**
 * The shift that puts `added` beside `existing` without overlap: to the right (top-aligned) or
 * below (left-aligned), whichever keeps the whole drawing closer to the shape of a screen. On an
 * empty board the drawing is centred on the origin.
 */
export function placementOffset(
  existing: readonly PlacedElement[],
  added: readonly PlacedElement[],
  aspect = ASPECT,
  gap = PLACEMENT_GAP,
): { dx: number; dy: number } {
  const ad = sceneBounds(added);
  if (!ad) return { dx: 0, dy: 0 };
  const ex = sceneBounds(existing);
  if (!ex) {
    return { dx: -(ad.minX + ad.maxX) / 2, dy: -(ad.minY + ad.maxY) / 2 };
  }
  const right = { dx: ex.maxX + gap - ad.minX, dy: ex.minY - ad.minY };
  const below = { dx: ex.minX - ad.minX, dy: ex.maxY + gap - ad.minY };
  const aspectAfter = (shift: { dx: number; dy: number }) => {
    const width = Math.max(ex.maxX, ad.maxX + shift.dx) - Math.min(ex.minX, ad.minX + shift.dx);
    const height = Math.max(ex.maxY, ad.maxY + shift.dy) - Math.min(ex.minY, ad.minY + shift.dy);
    return width / Math.max(height, 1);
  };
  const miss = (shift: { dx: number; dy: number }) =>
    Math.abs(Math.log(aspectAfter(shift) / aspect));
  return miss(right) <= miss(below) ? right : below;
}

const overlaps = (a: Bounds, b: Bounds) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

/**
 * Puts a drawing on a board: where the one it replaces was, as long as it covers nothing there that
 * this one did not, and otherwise beside everything.
 */
export function placeDrawing<T extends PlacedElement>(
  added: readonly T[],
  rest: readonly PlacedElement[],
  replaced: readonly PlacedElement[] = [],
): T[] {
  const place = sceneBounds(replaced);
  const size = sceneBounds(added);
  if (place && size) {
    const moved = translate(added, place.minX - size.minX, place.minY - size.minY);
    const covered = sceneBounds(moved)!;
    const isFree = rest.every((el) => {
      const bounds = elementBounds(el);
      return !overlaps(bounds, covered) || overlaps(bounds, place);
    });
    if (isFree) return moved;
  }
  const { dx, dy } = placementOffset(rest, added);
  return translate(added, dx, dy);
}

export function translate<T extends PlacedElement>(elements: readonly T[], dx: number, dy: number) {
  return elements.map((el) => ({ ...el, x: el.x + dx, y: el.y + dy }));
}

/** Puts the whole drawing in one outermost group, so it moves and selects as one. */
export function groupAll<T extends PlacedElement>(elements: readonly T[], groupId: string): T[] {
  return elements.map((el) => ({ ...el, groupIds: [...(el.groupIds ?? []), groupId] }));
}
