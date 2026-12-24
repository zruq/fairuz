import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  type LaidOut,
  nearestTo,
  type Spots,
  type Moved,
  moveTo,
  type Target,
  targetsFor,
  within,
} from './arrange';
import { LEAST_GAP } from './rows';

/** An idea that is held, in the measures of the layout. */
export interface Held {
  id: string;
  /** Its corner, under the pointer. */
  x: number;
  y: number;
  /** Where it goes when it is let go: the others may leave it less room than it is held at. */
  target: Target;
  middle: number;
  /** How far up and down it can go. */
  reach: readonly [top: number, bottom: number];
}

/** Less than this is a click by a hand that shakes. */
const STARTS_AT = 5;
/** So close to an edge of the window the map scrolls. */
const EDGE = 44;
/** What a key moves it by. */
const STEP = 40;
/** On a larger map it takes too long to say at every move where the others would leave it. */
const MOST_TO_FORESEE = 25;

const KEYS: Record<string, readonly [across: number, down: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const between = (low: number, value: number, high: number) =>
  Math.max(low, Math.min(Math.max(low, high), value));

/** Ideas are moved with the mouse or a pen, or with Shift and the arrows. */
export function useMoving({
  laid,
  saved,
  room,
  scroller,
  isRtl,
  isOff,
  onStart,
  onPut,
}: {
  laid: LaidOut | null;
  /** How it is arranged so far. */
  saved: Spots;
  /** Around what is laid out, up to the edges of the paper. Past them there would be more to scroll. */
  room: { before: number; around: number };
  scroller: RefObject<HTMLElement | null>;
  isRtl: boolean;
  isOff: boolean;
  onStart: () => void;
  onPut: (spots: Spots) => void;
}) {
  const [held, setHeld] = useState<Held | null>(null);
  const letGo = useRef<(() => void) | null>(null);
  /** The click that comes with letting go is none. */
  const hasMoved = useRef(false);
  // Once it is laid out anew, everything stands elsewhere.
  useEffect(() => () => letGo.current?.(), [laid]);
  const forward = isRtl ? -1 : 1;
  // The click comes right after letting go.
  const forgetMove = () => void window.setTimeout(() => (hasMoved.current = false), 50);

  const onPointerDown = (id: string) => (event: ReactPointerEvent) => {
    hasMoved.current = false;
    const element = scroller.current;
    if (!laid || !element || isOff || event.button !== 0 || event.pointerType === 'touch') return;
    const { pointerId } = event;
    const from = { x: event.clientX, y: event.clientY, scrollTop: element.scrollTop };
    const box = laid.layout.ideas.get(id)!;
    const targets = targetsFor(id, laid);
    const levels = targets.map(({ y }) => y);
    const reach = [Math.min(...levels) - box.h / 2, Math.max(...levels) + box.h / 2] as const;
    let at = { x: from.x, y: from.y };
    let now: Held | null = null;
    let moved: Moved | null = null;
    let frame = 0;

    const { width } = laid.options;
    const hold = () => {
      const [x, y] = [
        box.x + (at.x - from.x) * forward,
        box.y + at.y - from.y + element.scrollTop - from.scrollTop,
      ];
      const target = nearestTo(targets, y + box.h / 2);
      const wanted = within(x + box.w / 2, box.w, width);
      const canForesee = laid.ideas.length <= MOST_TO_FORESEE;
      moved = canForesee ? moveTo(saved, id, target, wanted, laid) : null;
      now = {
        id,
        x: between(-room.before, x, width + room.around - box.w),
        y: between(-room.around, y, laid.layout.height + room.around - box.h),
        target,
        middle: moved?.middle ?? wanted,
        reach,
      };
      setHeld(now);
    };
    const scroll = () => {
      const { top, bottom } = element.getBoundingClientRect();
      const over = Math.min(0, at.y - top - EDGE) + Math.max(0, at.y - bottom + EDGE);
      if (over !== 0 && bottom - top > 3 * EDGE) {
        element.scrollTop += Math.max(-14, Math.min(14, over / 3));
        hold();
      }
      frame = requestAnimationFrame(scroll);
    };
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', onKey, true);
      cancelAnimationFrame(frame);
      letGo.current = null;
      if (now) {
        hasMoved.current = true;
        // It can end before they let go of the button, and the click comes with that.
        window.addEventListener('pointerup', forgetMove, { once: true });
      }
      setHeld(null);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      // It was let go where the window did not hear of it.
      if (e.buttons === 0) {
        onUp(e);
        return;
      }
      at = { x: e.clientX, y: e.clientY };
      if (!now) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < STARTS_AT) return;
        onStart();
        frame = requestAnimationFrame(scroll);
      }
      hold();
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const last = now && (moved ?? moveTo(saved, id, now.target, now.middle, laid));
      stop();
      forgetMove();
      if (last) onPut(last.spots);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !now) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', onKey, true);
    letGo.current = stop;
  };

  const onKeyDown = (id: string) => (event: ReactKeyboardEvent) => {
    const way = KEYS[event.key];
    if (!way || !laid || isOff || !event.shiftKey) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    const { ideas, rows } = laid.layout;
    const box = ideas.get(id)!;
    const [middle, level] = [box.x + box.w / 2, box.y + box.h / 2];
    const [across, down] = [way[0] * forward, way[1]];
    if (down !== 0) {
      const next = targetsFor(id, laid).filter(({ y }) => (y - level) * down > 4);
      if (next.length === 0) return;
      onStart();
      onPut(moveTo(saved, id, nearestTo(next, level), middle, laid).spots);
      return;
    }
    const row = rows.findIndex((ids) => ids.includes(id));
    const beside = ideas.get(rows[row]![rows[row]!.indexOf(id) + across] ?? '');
    let x = middle + across * STEP;
    if (beside) {
      const other = beside.x + beside.w / 2;
      // It goes past one that it would only push along.
      if ((other - x) * across < (box.w + beside.w) / 2 + LEAST_GAP) x = other + across;
    }
    onStart();
    onPut(moveTo(saved, id, { row, isNew: false, y: level }, x, laid).spots);
  };

  /** With a pen the map would be scrolled. It is over an idea before it touches it. */
  const onPointerEnter = (event: ReactPointerEvent<HTMLElement>) => {
    event.currentTarget.style.touchAction = event.pointerType === 'pen' ? 'none' : '';
  };
  // The tutor can take off what they hold.
  const isThere = held !== null && laid?.layout.ideas.has(held.id);
  return {
    held: isThere ? held : null,
    hasMoved: () => hasMoved.current,
    onPointerDown,
    onPointerEnter,
    onKeyDown,
  };
}
