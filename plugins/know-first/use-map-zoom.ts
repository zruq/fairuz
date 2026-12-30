import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { closer, moved, showing, WHOLE, within, type Zoomed } from './map-zoom';
import type { Point } from './place-labels';

/** Less than this is a click by a hand that shakes. */
const STARTS_AT = 4;
/** By one press of a button or a key. */
const STEP = 1.7;
/** How far an arrow moves it. */
const ARROW = 80;

const KEYS: Record<string, Point> = {
  ArrowLeft: { x: ARROW, y: 0 },
  ArrowRight: { x: -ARROW, y: 0 },
  ArrowUp: { x: 0, y: ARROW },
  ArrowDown: { x: 0, y: -ARROW },
};

const middleOf = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const apart = (a: Point, b: Point): number => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

/**
 * A map to come closer to and to move about: with the wheel, a double click, two fingers, the keys,
 * or by dragging it.
 */
export function useMapZoom({
  width,
  height,
  most,
}: {
  width: number;
  height: number;
  /** How many times as large it gets. */
  most: number;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState({ view: WHOLE, glides: false });
  const change = (how: (view: Zoomed) => Zoomed, glides = false) =>
    setNow(({ view }) => ({ view: how(view), glides }));
  const frame = { width, height };
  const middle = { x: width / 2, y: height / 2 };

  /** In the frame. */
  const at = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const { left, top } = element.current!.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };

  const onWheel = (event: WheelEvent) => {
    // Else a pinch on a trackpad makes the whole window larger.
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 25 : 1);
    // A pinch comes as a wheel with Ctrl, and in much smaller steps.
    const factor = 2 ** (-pixels * (event.ctrlKey ? 0.01 : 0.002));
    const point = at(event);
    change((view) => closer(view, factor, point, frame, most));
  };
  const wheel = useRef(onWheel);
  useEffect(() => {
    wheel.current = onWheel;
  });
  useEffect(() => {
    const map = element.current;
    if (!map) return;
    const turned = (event: WheelEvent) => wheel.current(event);
    // React listens in a way that can't keep the window from taking it.
    map.addEventListener('wheel', turned, { passive: false });
    return () => map.removeEventListener('wheel', turned);
  }, []);

  /** The mouse button or the fingers that are down, and where. */
  const down = useRef(new Map<number, Point>());
  const isDragged = useRef(false);
  const letGo = ({ pointerId }: { pointerId: number }) => {
    down.current.delete(pointerId);
    if (down.current.size === 0) isDragged.current = false;
  };
  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button === 0) down.current.set(event.pointerId, at(event));
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    const { pointerId, buttons } = event;
    const from = down.current.get(pointerId);
    if (!from) return;
    // It was let go where the map did not hear of it.
    if (buttons === 0) {
      letGo(event);
      return;
    }
    const to = at(event);
    const [other] = [...down.current].flatMap(([id, point]) => (id === pointerId ? [] : [point]));
    if (!isDragged.current && !other && apart(from, to) < STARTS_AT) return;
    isDragged.current = true;
    // From here on a place under the pointer is not clicked when it is let go.
    element.current!.setPointerCapture(pointerId);
    down.current.set(pointerId, to);
    if (!other) {
      change((view) => moved(view, { x: to.x - from.x, y: to.y - from.y }, frame));
      return;
    }
    const factor = apart(to, other) / apart(from, other);
    const [was, is] = [middleOf(from, other), middleOf(to, other)];
    change((view) =>
      moved(closer(view, factor, was, frame, most), { x: is.x - was.x, y: is.y - was.y }, frame),
    );
  };

  const step = (factor: number, point = middle) =>
    change((view) => closer(view, factor, point, frame, most), true);
  const showWhole = () => change(() => WHOLE, true);
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    const way = KEYS[key];
    if (way) change((view) => moved(view, way, frame), true);
    else if (key === '+' || key === '=') step(STEP);
    else if (key === '-') step(1 / STEP);
    else if (key === '0') showWhole();
    else return;
    event.preventDefault();
  };

  // The frame can be another one since.
  const view = useMemo(() => {
    const { zoom, ...rest } = now.view;
    return within({ ...rest, zoom: Math.min(zoom, most) }, { width, height });
  }, [now.view, width, height, most]);
  return {
    ref: element,
    view,
    /** It moves there, rather than being there at once, as under a hand. */
    glides: now.glides,
    canGoCloser: view.zoom < most,
    canGoFurther: view.zoom > 1,
    goCloser: () => step(STEP),
    goFurther: () => step(1 / STEP),
    showWhole,
    /** Brings a point of the map into the frame. */
    show: (point: Point) => change((before) => showing(before, point, frame), true),
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: letGo,
      onPointerCancel: letGo,
      onKeyDown,
      onDoubleClick: (event: ReactMouseEvent) => step(event.shiftKey ? 0.5 : 2, at(event)),
    },
  };
}
