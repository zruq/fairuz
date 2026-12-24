import { INK_UNITS, type InkPoint, type InkStroke, MAX_POINTS_PER_STROKE } from '@fairuz/contracts';
import { type PointerEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { toneOf } from '../../lib/ink/colors.ts';
import { drawStroke, isInSlice, touches } from '../../lib/ink/draw.ts';
import { pullEnd, tidy, type Tidied } from '../../lib/ink/tidy.ts';
import { usePenPreferences } from '../../state/pen-preferences.ts';
import type { Erasable } from '../drawn/use-erasing.ts';
import type { Pen } from './use-pen.ts';

/** The hand holds still this long at the end of a stroke, and the stroke is tidied. */
const HOLD_MS = 480;
/** What still counts as holding still, in CSS pixels, and once there is an arrow to pull. */
const STILL_PX = 4;
const PULL_PX = 14;
const ERASER_PX = 9;
/** How far apart points are saved, in units of the page. */
const APART = 0.8;
/** A page that is zoomed in on can be larger than a canvas should be. */
const MOST_PIXELS = 12_000_000;
const REDRAW_DELAY_MS = 140;

/** The tip of a pen, a finger or the left button, or the back end of a pen. */
const DRAWS = 1;
const BACK_END = 32;

interface Doing {
  pointerId: number;
  stroke: InkStroke;
  tidied: Tidied | null;
  still: { x: number; y: number; timer: number };
}
interface Erasing {
  pointerId: number;
  gone: Set<string>;
  /** Drawings of the tutor. */
  drawings: Set<string>;
  /** Where it was last, in the window. */
  last: { x: number; y: number };
}

/** What strokes are on, and where that lies on the surface, in CSS pixels. */
export interface Sheet {
  x: number;
  y: number;
  /** Strokes are in thousandths of it. */
  width: number;
  /** What the height of a point is a share of, by the width. */
  aspect: number;
}

/** What is drawn on: one page, or a chapter with the pictures in it. */
export interface Paper {
  /** What the hand draws on. */
  sheet: Sheet;
  /** What a stroke is on. Null for one that has no place here. */
  sheetOf: (stroke: InkStroke) => Sheet | null;
  /** Whether what is under a stroke is dark. */
  isDark: (stroke: InkStroke) => boolean;
  /** A stroke that was just drawn, with the place it is saved with. */
  keep: (stroke: InkStroke) => InkStroke;
  /** What is painted of the surface. A chapter is far larger than a canvas can be. */
  slice: { top: number; height: number };
  /** The same as long as every stroke stays where it is. */
  look: unknown;
  /** Whether what is painted stays right when all of it is stretched. */
  stretches: boolean;
}

const NONE: ReadonlySet<string> = new Set();
const rounded = (value: number) => Math.round(value * 1e5) / 1e5;
const pressed = (value: number) => rounded(Math.max(0, Math.min(1, value)));
const between = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(most, value));

/** Ink over something. While the pen is on it takes every press there. */
export function InkSurface({
  name,
  strokes,
  paper,
  pen,
  width,
  height,
  onScroll,
  onPress,
  drawn,
}: {
  /** The page or the part it is on. */
  name: number;
  strokes: readonly InkStroke[];
  /** Another one whenever something of it changes. */
  paper: Paper;
  pen: Pen;
  /** In CSS pixels. */
  width: number;
  height: number;
  /** Fingers move the page. The browser no longer does it once one of them can draw. */
  onScroll: (dx: number, dy: number) => void;
  /** Something begins to be drawn or erased. */
  onPress: () => void;
  /** What the tutor drew here, which the eraser takes off too. */
  drawn?: Erasable;
}) {
  const { color, size } = usePenPreferences();
  const { sheet, slice } = paper;
  const { aspect } = sheet;
  /** Where the surface ends, in shares of the sheet. */
  const edges = {
    left: -sheet.x / sheet.width,
    top: -sheet.y / (sheet.width * aspect),
    right: (width - sheet.x) / sheet.width,
    bottom: (height - sheet.y) / (sheet.width * aspect),
  };
  // As the page itself is drawn (`PdfCanvas`).
  const dpr = Math.max(1.5, window.devicePixelRatio || 1);
  const box = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const doing = useRef<Doing | null>(null);
  const erasing = useRef<Erasing | null>(null);
  /** Done, and not among the strokes yet: it stays where it was drawn until then. */
  const done = useRef<InkStroke | null>(null);
  const { hands } = pen;
  const own = useRef(() => latest.current.giveUp());
  /** Nothing is drawn by a finger here anymore. */
  const letGo = () => {
    if (hands.giveUp === own.current) hands.giveUp = null;
  };
  const frame = useRef(0);
  const painted = useRef<{
    strokes: readonly InkStroke[];
    paper: Paper;
    size: string;
  } | null>(null);

  /** The canvas in pixels of the screen. */
  function fit(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
    const most = Math.sqrt(MOST_PIXELS / (width * slice.height));
    const scale = Math.min(dpr, most);
    const [wide, high] = [Math.round(width * scale), Math.round(slice.height * scale)];
    if (canvas.width !== wide || canvas.height !== high) {
      canvas.width = wide;
      canvas.height = high;
    }
    return canvas.getContext('2d');
  }

  /** Paints a stroke where it lies in the slice. */
  function paint(
    ctx: CanvasRenderingContext2D,
    stroke: InkStroke,
    more: { alpha?: number; live?: boolean } = {},
  ) {
    const on = paper.sheetOf(stroke);
    if (!on || !isInSlice(stroke, on, slice)) return;
    const scale = ctx.canvas.width / width;
    drawStroke(ctx, stroke, {
      ...more,
      x: on.x * scale,
      y: (on.y - slice.top) * scale,
      width: on.width * scale,
      aspect: on.aspect,
      isDark: paper.isDark(stroke),
    });
  }

  function paintStrokes() {
    const canvas = still.current;
    if (!canvas) {
      painted.current = null;
      return;
    }
    const before = painted.current;
    const ctx = fit(canvas);
    const now = { strokes, paper, size: `${canvas.width}x${canvas.height}` };
    painted.current = now;
    if (!ctx) return;
    const gone = erasing.current?.gone;
    // Mostly one was added, and the others are there already.
    const isMore =
      !gone &&
      before?.size === now.size &&
      before.paper.look === paper.look &&
      before.strokes.length <= strokes.length &&
      before.strokes.every((stroke, i) => stroke === strokes[i]);
    if (!isMore) ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of isMore ? strokes.slice(before.strokes.length) : strokes) {
      paint(ctx, stroke, { alpha: gone?.has(stroke.id) ? 0.18 : 1 });
    }
    // The next time all of it is drawn: what is faint now is gone then, or back.
    if (gone) painted.current = null;
  }
  function paintLive() {
    const canvas = live.current;
    if (!canvas) return;
    const stroke = doing.current ? shownOf(doing.current) : done.current;
    if (!stroke) {
      // A canvas takes as much memory as it has pixels, also an empty one.
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    const ctx = fit(canvas);
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    paint(ctx, stroke, { live: doing.current !== null });
  }
  const paintSoon = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => latest.current.paintLive());
  };
  const latest = useRef({ paintStrokes, paintLive, giveUp, finish });
  latest.current = { paintStrokes, paintLive, giveUp, finish };

  /** What a stroke under the hand is drawn on. */
  const sheetBefore = useRef(sheet);
  useLayoutEffect(() => {
    const before = sheetBefore.current;
    sheetBefore.current = sheet;
    // A page takes what is drawn on it along. A text that is laid out anew has other words here, and
    // the rest of the stroke would be far from its beginning.
    const isSame = (['x', 'y', 'width'] as const).every(
      (side) => Math.abs(before[side] - sheet[side]) < 0.5,
    );
    if (doing.current && !paper.stretches && !isSame) latest.current.giveUp();
    // While zooming, the old picture stretches; it is drawn again once the size settles.
    if (still.current && paper.stretches && painted.current?.strokes === strokes) {
      const timer = window.setTimeout(() => latest.current.paintStrokes(), REDRAW_DELAY_MS);
      return () => window.clearTimeout(timer);
    }
    paintStrokes();
    const last = done.current;
    if (last && strokes.some(({ id }) => id === last.id)) done.current = null;
    // Also a stroke under the hand, when what it is on moves.
    if (last || doing.current) paintLive();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- all that can be seen of them
  }, [strokes, paper, width, height, dpr, pen.isOn]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  /** A point of the window on the surface. It ends at the edge. */
  function pointAt({ clientX, clientY }: { clientX: number; clientY: number }) {
    const area = box.current!.getBoundingClientRect();
    return {
      x: between(((clientX - area.left) / area.width) * width, 0, width),
      y: between(((clientY - area.top) / area.height) * height, 0, height),
    };
  }
  const onSheet = ({ x, y }: { x: number; y: number }, on: Sheet) => ({
    x: rounded((x - on.x) / on.width),
    y: rounded((y - on.y) / (on.width * on.aspect)),
  });
  const at = (e: { clientX: number; clientY: number }) => onSheet(pointAt(e), sheet);
  const shownOf = ({ stroke, tidied }: Doing): InkStroke =>
    tidied ? { ...stroke, ...tidied } : stroke;

  /** Ends what the hand is doing, and nothing comes of it. */
  function giveUp() {
    if (doing.current) window.clearTimeout(doing.current.still.timer);
    doing.current = null;
    letGo();
    paintLive();
    if (!erasing.current) return;
    erasing.current = null;
    drawn?.fade(NONE);
    paintStrokes();
  }

  function hold(now: Doing, x: number, y: number) {
    window.clearTimeout(now.still.timer);
    const timer = window.setTimeout(() => {
      if (doing.current !== now || now.tidied) return;
      now.tidied = tidy(now.stroke.points, now.stroke.size, aspect, edges);
      paintSoon();
    }, HOLD_MS);
    now.still = { x, y, timer };
  }

  /** Takes what lies on the way from where it was: a quick hand is far away by the next event. */
  function eraseTo(now: Erasing, x: number, y: number) {
    const { gone, drawings, last } = now;
    const steps = Math.max(1, Math.ceil(Math.hypot(x - last.x, y - last.y) / ERASER_PX));
    const before = gone.size;
    for (let step = 1; step <= steps; step++) {
      const clientX = last.x + ((x - last.x) * step) / steps;
      const clientY = last.y + ((y - last.y) * step) / steps;
      const point = pointAt({ clientX, clientY });
      for (const id of drawn?.at(point, ERASER_PX) ?? []) drawings.add(id);
      for (const stroke of strokes) {
        const on = gone.has(stroke.id) ? null : paper.sheetOf(stroke);
        if (!on) continue;
        const radius = (ERASER_PX / on.width) * INK_UNITS;
        if (touches(stroke, onSheet(point, on), radius, on.aspect)) gone.add(stroke.id);
      }
    }
    now.last = { x, y };
    drawn?.fade(drawings);
    if (gone.size > before) paintStrokes();
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const { pointerId, pointerType, clientX, clientY } = e;
    if (pointerType === 'touch') {
      const { hasPen } = usePenPreferences.getState();
      const does = hands.fingerDown(pointerId, { x: clientX, y: clientY }, hasPen);
      if (does === 'scrolls') e.currentTarget.setPointerCapture(pointerId);
      if (does !== 'draws') return;
    }
    const isBackEnd = (e.buttons & BACK_END) !== 0;
    if (e.button !== 0 && !isBackEnd) return;
    if (pointerType === 'pen') {
      if (!usePenPreferences.getState().hasPen) usePenPreferences.setState({ hasPen: true });
      hands.penDown(pointerId);
    }
    if (doing.current || erasing.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(pointerId);
    onPress();
    if (pointerType === 'touch') hands.giveUp = own.current;
    if (pen.tool === 'eraser' || isBackEnd) {
      const last = { x: clientX, y: clientY };
      erasing.current = { pointerId, gone: new Set(), drawings: new Set(), last };
      eraseTo(erasing.current, clientX, clientY);
      return;
    }
    const { x, y } = at(e);
    const felt = pointerType === 'pen' && e.pressure > 0;
    const now: Doing = {
      pointerId,
      stroke: {
        id: crypto.randomUUID(),
        // Both are said when it is done.
        pageNum: 1,
        on: null,
        kind: 'free',
        color,
        size,
        felt,
        points: [[x, y, felt ? pressed(e.pressure) : 0.5]],
        createdAt: new Date().toISOString(),
      },
      tidied: null,
      still: { x: 0, y: 0, timer: 0 },
    };
    doing.current = now;
    hold(now, clientX, clientY);
    paintSoon();
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const { pointerId, pointerType, clientX, clientY } = e;
    if (pointerType === 'pen') hands.penSeen();
    if (pointerType === 'touch') {
      const { hasPen } = usePenPreferences.getState();
      const by = hands.fingerMoved(pointerId, { x: clientX, y: clientY }, hasPen);
      if (by) {
        onScroll(by.x, by.y);
        return;
      }
    }
    const now = doing.current ?? erasing.current;
    if (now?.pointerId !== pointerId) return;
    // Let go while another button is held, which is no `pointerup`.
    if ((e.buttons & (DRAWS | BACK_END)) === 0) {
      finish();
      return;
    }
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const all = events.length > 0 ? events : [e.nativeEvent];
    if (erasing.current) {
      for (const one of all) eraseTo(erasing.current, one.clientX, one.clientY);
      return;
    }
    const drawing = doing.current!;
    const { still: rest, stroke } = drawing;
    const off = Math.hypot(clientX - rest.x, clientY - rest.y);
    if (drawing.tidied) {
      // The hook of its head would else pull an arrow at once.
      if (drawing.tidied.kind === 'arrow' && off < PULL_PX) return;
      rest.x = -Infinity;
      const { x, y } = at(e);
      drawing.tidied = pullEnd(drawing.tidied, [x, y, 0.5], stroke.size, aspect, edges);
    } else {
      addPoints(stroke, all);
      if (off > STILL_PX) hold(drawing, clientX, clientY);
    }
    paintSoon();
  }

  function addPoints(stroke: InkStroke, events: readonly globalThis.PointerEvent[]) {
    for (const event of events) {
      if (stroke.points.length >= MAX_POINTS_PER_STROKE) return;
      const { x, y } = at(event);
      const [lastX, lastY] = stroke.points.at(-1)!;
      const apart = Math.hypot((x - lastX) * INK_UNITS, (y - lastY) * INK_UNITS * aspect);
      if (apart < APART) continue;
      const point: InkPoint = [x, y, stroke.felt ? pressed(event.pressure) : 0.5];
      stroke.points.push(point);
    }
  }

  /** Keeps what was drawn or erased until now. */
  function finish() {
    if (erasing.current) {
      const { gone, drawings } = erasing.current;
      erasing.current = null;
      drawn?.fade(NONE);
      pen.erase(
        strokes.filter(({ id }) => gone.has(id)),
        [...drawings],
      );
    }
    const now = doing.current;
    letGo();
    if (!now) return;
    window.clearTimeout(now.still.timer);
    doing.current = null;
    const stroke = paper.keep(shownOf(now));
    done.current = stroke;
    if (now.tidied) pen.draw(paper.keep(now.stroke), stroke);
    else pen.draw(stroke);
    paintSoon();
  }

  function onPointerEnd(e: PointerEvent<HTMLDivElement>) {
    const isMine = (doing.current ?? erasing.current)?.pointerId === e.pointerId;
    hands.lifted(e.pointerId);
    if (!isMine) return;
    // The system takes a touch away once it knows that it is a hand. Of a pen, all counts.
    if (e.type === 'pointercancel' && e.pointerType === 'touch') giveUp();
    else finish();
  }

  // Escape gives up a stroke, and only that: the pen stays.
  useEffect(() => {
    if (!pen.isOn) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !(doing.current || erasing.current)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      latest.current.giveUp();
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      // The page scrolled away under the hand, or the pen was put away.
      latest.current.finish();
    };
  }, [pen.isOn]);

  // The reader zooms with two fingers, and must not hear of a hand that rests. React would tell it
  // too late.
  const surface = useRef<HTMLDivElement>(null);
  const place = {
    top: `${(slice.top / height) * 100}%`,
    height: `${(slice.height / height) * 100}%`,
  };
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const onTouch = (e: Event) => {
      if (hands.isResting) e.stopPropagation();
      // One finger draws here, and another is beside the page.
      else if (((e as TouchEvent).touches?.length ?? 0) > 1) latest.current.giveUp();
    };
    element.addEventListener('touchstart', onTouch);
    element.addEventListener('touchmove', onTouch);
    return () => {
      element.removeEventListener('touchstart', onTouch);
      element.removeEventListener('touchmove', onTouch);
    };
  }, [pen.isOn, hands]);

  if (strokes.length === 0 && !pen.isOn) return null;
  return (
    <div ref={box} data-ink={name} className="pointer-events-none absolute inset-0">
      <canvas ref={still} style={place} className="absolute inset-x-0 w-full" />
      {pen.isOn ? (
        <>
          <canvas
            ref={live}
            width={0}
            height={0}
            style={place}
            className="absolute inset-x-0 w-full"
          />
          <div
            ref={surface}
            data-draw={name}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              cursor: cursorOf(
                pen.tool,
                toneOf(color, pen.onDark),
                (size / INK_UNITS) * sheet.width,
              ),
            }}
            className="pointer-events-auto absolute inset-0 touch-none select-none"
          />
        </>
      ) : null}
    </div>
  );
}

/** The tip of the pen, in the ink and as thick as it draws, or what the eraser reaches. */
function cursorOf(tool: Pen['tool'], tone: string, thickness: number): string {
  const isPen = tool === 'pen';
  // Browsers show no cursor that is much larger.
  const across = isPen ? Math.max(4, Math.min(60, thickness)) : ERASER_PX * 2;
  const side = Math.ceil(across + 4);
  const middle = side / 2;
  const look = isPen
    ? `fill="${tone}" stroke="#fff"`
    : 'fill="rgb(255 255 255 / 0.55)" stroke="#626e74" stroke-width="1.25"';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}"><circle cx="${middle}" cy="${middle}" r="${across / 2}" ${look}/></svg>`;
  const spot = Math.round(middle);
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${spot} ${spot}, crosshair`;
}
