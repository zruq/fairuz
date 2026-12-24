// @vitest-environment jsdom
import type { InkPoint, InkStroke } from '@fairuz/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FileInk } from '../../state/ink.ts';
import { usePenPreferences } from '../../state/pen-preferences.ts';
import { InkLayer } from './ink-layer.tsx';
import { type Pen, usePen } from './use-pen.ts';

let root: Root;
let host: HTMLElement;
/** What is on the file, as the server would have it. */
let strokes: InkStroke[];
let pen: Pen;
let draws: string[];
const onScroll = vi.fn();
const onPress = vi.fn();
/** Those near the screen. */
let shownPages: number[];
/** What the tutor drew: a line across the page at 300, by what became of it. */
let tutorDrawings: Map<string, 'kept' | 'removed'>;
const fade = vi.fn();
const drawn = {
  at: ({ y }: { y: number }, radius: number) =>
    tutorDrawings.get('d') === 'kept' && Math.abs(y - 300) <= radius ? ['d'] : [],
  fade,
};

function Page() {
  const ink: FileInk = {
    isLoaded: true,
    isSettled: true,
    onPage: (pageNum) => strokes.filter((stroke) => stroke.pageNum === pageNum),
    drawnPages: [1],
    change: ({ add = [], remove = [] }) => {
      const gone = new Set([...remove, ...add.map(({ id }) => id)]);
      strokes = [...strokes.filter(({ id }) => !gone.has(id)), ...add];
      render();
    },
    unsaved: false,
  };
  pen = usePen(ink, false, (ids, to) => {
    for (const id of ids) tutorDrawings.set(id, to);
    render();
  });
  return shownPages.map((pageNum) => (
    <InkLayer
      key={pageNum}
      pageNum={pageNum}
      ink={ink}
      pen={pen}
      width={500}
      height={1000}
      onScroll={onScroll}
      onPress={onPress}
      drawn={drawn}
    />
  ));
}
const render = () => root.render(<Page />);

const layer = (pageNum = 1) => host.querySelector<HTMLElement>(`[data-draw="${pageNum}"]`);
type Kind = 'mouse' | 'pen' | 'touch';
const press = (
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  [clientX, clientY]: readonly [number, number],
  kind: Kind = 'mouse',
  { on = 1, ...more }: PointerEventInit & { on?: number } = {},
) =>
  act(() => {
    const isDown = type === 'pointermove' ? -1 : 0;
    layer(on)!.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        pointerId: { mouse: 1, pen: 2, touch: 3 }[kind],
        pointerType: kind,
        button: isDown,
        buttons: type === 'pointerup' ? 0 : 1,
        pressure: kind === 'pen' ? 0.8 : 0.5,
        ...more,
      }),
    );
  });
/** From one place to another, without letting go when `stays`. */
const drag = (
  from: readonly [number, number],
  to: readonly [number, number],
  kind: Kind = 'mouse',
  { stays = false, ...more }: PointerEventInit & { stays?: boolean; on?: number } = {},
) => {
  press('pointerdown', from, kind, more);
  for (let i = 1; i <= 10; i++) {
    const at = [0, 1].map((n) => from[n]! + ((to[n]! - from[n]!) * i) / 10);
    press('pointermove', at as [number, number], kind, more);
  }
  if (!stays) press('pointerup', to, kind, more);
};

beforeEach(() => {
  tutorDrawings = new Map([['d', 'kept']]);
  fade.mockClear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.advanceTimersByTime(10_000);
  usePenPreferences.setState(usePenPreferences.getInitialState());
  onScroll.mockClear();
  onPress.mockClear();
  shownPages = [1];
  draws = [];
  const ctx = new Proxy({} as CanvasRenderingContext2D, {
    get: (_, name) => () => void draws.push(String(name)),
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
      quadraticCurveTo() {}
      closePath() {}
    },
  );
  Element.prototype.setPointerCapture = () => {};
  // The page is 500 by 1000 pixels, 100 from the left and 50 from the top.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(100, 50, 500, 1000),
  );
  strokes = [];
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(render);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const turnOn = () => act(() => pen.turnOn());
const saved = (points: InkPoint[], more: Partial<InkStroke> = {}): InkStroke => ({
  id: 'old',
  pageNum: 1,
  on: null,
  kind: 'line',
  color: 'red',
  size: 4.2,
  felt: false,
  points,
  createdAt: '2026-12-26T00:00:00.000Z',
  ...more,
});

describe('drawing on a page', () => {
  it('has nothing over the page that takes a press while the pen is off', () => {
    expect(host.children).toHaveLength(0);
    strokes = [saved([[0.1, 0.1, 0.5]])];
    act(render);
    expect(host.querySelectorAll('canvas')).toHaveLength(1);
    expect(layer()).toBeNull();
  });

  it('draws with a mouse in the ink in hand, and ends at the edge of the paper', () => {
    usePenPreferences.getState().pick('violet');
    turnOn();
    drag([350, 150], [900, 550]);
    expect(strokes).toMatchObject([
      { pageNum: 1, kind: 'free', color: 'violet', size: 4.2, felt: false },
    ]);
    const { points } = strokes[0]!;
    expect([points[0], points.at(-1)]).toEqual([
      [0.5, 0.1, 0.5],
      [1, 0.5, 0.5],
    ]);
  });

  it('saves how hard a pen is pressed', () => {
    turnOn();
    drag([200, 200], [300, 300], 'pen');
    expect(strokes[0]).toMatchObject({ felt: true });
    expect(strokes[0]!.points.every(([, , p]) => p === 0.8)).toBe(true);
  });

  it('makes a dot of a press that does not move', () => {
    turnOn();
    drag([200, 200], [200, 200]);
    expect(strokes[0]!.points).toEqual([[0.2, 0.15, 0.5]]);
  });

  it('tidies a line once the hand holds still, and its end follows on', () => {
    turnOn();
    drag([200, 200], [400, 210], 'mouse', { stays: true });
    act(() => void vi.advanceTimersByTime(500));
    press('pointermove', [500, 400]);
    press('pointerup', [500, 400]);
    expect(strokes).toMatchObject([{ kind: 'line' }]);
    expect(strokes[0]!.points.at(-1)).toEqual([0.8, 0.35, 0.5]);
    act(() => pen.undo!());
    expect(strokes).toMatchObject([{ kind: 'free' }]);
    act(() => pen.undo!());
    expect(strokes).toEqual([]);
  });

  it('gives up only the stroke with Escape', () => {
    turnOn();
    drag([200, 200], [300, 300], 'mouse', { stays: true });
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void window.dispatchEvent(event));
    press('pointerup', [300, 300]);
    expect([strokes, event.defaultPrevented, pen.isOn]).toEqual([[], true, true]);
  });

  it('shows the ink that is there, also while the pen is off', () => {
    strokes = [saved([[0.1, 0.1, 0.5]])];
    act(render);
    expect(draws).toContain('stroke');
  });
});

describe('a stroke that is cut short', () => {
  it('is kept when its page scrolls away under the hand', () => {
    shownPages = [1, 2];
    act(render);
    turnOn();
    drag([200, 200], [300, 300], 'mouse', { stays: true });
    shownPages = [2];
    act(render);
    expect(strokes).toHaveLength(1);
    expect(strokes[0]!.points.at(-1)!.slice(0, 2)).toEqual([0.4, 0.25]);
    act(() => pen.undo!());
    expect(strokes).toEqual([]);
  });

  it('is kept when the pen is put away, or the system takes a pen away', () => {
    turnOn();
    drag([200, 200], [300, 300], 'mouse', { stays: true });
    act(() => pen.putAway());
    expect(strokes).toHaveLength(1);
    turnOn();
    drag([200, 200], [300, 300], 'pen', { stays: true });
    press('pointercancel', [300, 300], 'pen');
    expect(strokes).toHaveLength(2);
  });

  it('ends when the button is let go, though another one is held', () => {
    turnOn();
    drag([200, 200], [300, 300], 'mouse', { stays: true });
    press('pointermove', [310, 310], 'mouse', { buttons: 3 });
    press('pointermove', [400, 400], 'mouse', { buttons: 2 });
    press('pointermove', [500, 500], 'mouse', { buttons: 2 });
    press('pointerup', [500, 500]);
    expect(strokes).toHaveLength(1);
    expect(strokes[0]!.points.at(-1)!.slice(0, 2)).toEqual([0.42, 0.26]);
  });
});

it('tells the reader of every press, so that what is open closes and keys come to it', () => {
  turnOn();
  drag([200, 200], [300, 300]);
  drag([200, 200], [300, 300], 'pen');
  expect(onPress).toHaveBeenCalledTimes(2);
});

describe('fingers and hands', () => {
  it('draws with a finger as long as there is no pen', () => {
    turnOn();
    drag([200, 200], [300, 300], 'touch');
    expect(strokes).toHaveLength(1);
    expect(onScroll).not.toHaveBeenCalled();
  });

  it('scrolls with a finger once a pen was used', () => {
    turnOn();
    drag([200, 200], [300, 300], 'pen');
    act(() => void vi.advanceTimersByTime(2_000));
    drag([200, 400], [200, 300], 'touch');
    expect(strokes).toHaveLength(1);
    expect(onScroll.mock.calls.reduce((sum, [, dy]) => sum + (dy as number), 0)).toBe(100);
  });

  it('gives up the stroke of a finger when a second one comes, and scrolls', () => {
    turnOn();
    drag([200, 400], [205, 405], 'touch', { stays: true });
    press('pointerdown', [300, 400], 'touch', { pointerId: 4 });
    press('pointermove', [205, 305], 'touch');
    press('pointermove', [300, 300], 'touch', { pointerId: 4 });
    press('pointerup', [205, 305], 'touch');
    press('pointerup', [300, 300], 'touch', { pointerId: 4 });
    expect(strokes).toEqual([]);
    expect(onScroll.mock.calls.reduce((sum, [, dy]) => sum + (dy as number), 0)).toBe(100);
  });

  it('gives way to a pen when the hand comes down first, also before any pen was used', () => {
    turnOn();
    press('pointerdown', [450, 700], 'touch');
    press('pointermove', [452, 702], 'touch');
    drag([200, 200], [300, 200], 'pen', { stays: true });
    press('pointermove', [450, 640], 'touch');
    press('pointerup', [300, 200], 'pen');
    act(() => void vi.advanceTimersByTime(2_000));
    press('pointermove', [450, 600], 'touch');
    press('pointerup', [450, 600], 'touch');
    expect(strokes).toMatchObject([{ felt: true }]);
    expect(strokes[0]!.points.at(-1)!.slice(0, 2)).toEqual([0.4, 0.15]);
    expect(onScroll).not.toHaveBeenCalled();
    // A finger that comes later scrolls again.
    drag([200, 400], [200, 300], 'touch');
    expect(onScroll).toHaveBeenCalled();
  });

  it('keeps the touches of a resting hand from the page, which would zoom', () => {
    const heard = vi.fn();
    host.addEventListener('touchmove', heard);
    const touch = () =>
      act(() => void layer()!.dispatchEvent(new Event('touchmove', { bubbles: true })));
    turnOn();
    touch();
    expect(heard).toHaveBeenCalledOnce();
    drag([200, 200], [300, 300], 'pen', { stays: true });
    press('pointerdown', [450, 700], 'touch');
    touch();
    press('pointerup', [300, 300], 'pen');
    act(() => void vi.advanceTimersByTime(2_000));
    // It still rests there.
    touch();
    expect(heard).toHaveBeenCalledOnce();
    press('pointerup', [450, 700], 'touch');
    touch();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('scrolls with two fingers on two pages, and draws nothing', () => {
    shownPages = [1, 2];
    act(render);
    turnOn();
    press('pointerdown', [200, 900], 'touch');
    press('pointermove', [200, 880], 'touch');
    press('pointerdown', [300, 100], 'touch', { on: 2, pointerId: 4 });
    press('pointermove', [200, 780], 'touch');
    press('pointermove', [300, 0], 'touch', { on: 2, pointerId: 4 });
    press('pointerup', [200, 780], 'touch');
    press('pointerup', [300, 0], 'touch', { on: 2, pointerId: 4 });
    expect(strokes).toEqual([]);
    expect(onScroll.mock.calls.reduce((sum, [, dy]) => sum + (dy as number), 0)).toBe(100);
  });

  it('remembers that there is a pen, for the next time the window opens', () => {
    turnOn();
    drag([200, 200], [300, 300], 'pen');
    expect(usePenPreferences.getState().hasPen).toBe(true);
  });

  it('does nothing for a hand that rests on the screen', () => {
    turnOn();
    drag([200, 200], [300, 300], 'pen', { stays: true });
    drag([400, 500], [400, 700], 'touch');
    press('pointerup', [300, 300], 'pen');
    // Nor right after the pen was lifted.
    drag([400, 500], [400, 700], 'touch');
    expect(strokes).toHaveLength(1);
    expect(onScroll).not.toHaveBeenCalled();
  });
});

describe('erasing', () => {
  it('takes a drawing of the tutor off as a whole, and Undo brings it back', () => {
    act(() => pen.turnOn());
    act(() => pen.setTool('eraser'));
    drag([300, 200], [300, 600], 'mouse', { stays: true });
    // It is faint while the hand is on it, and there until it is lifted.
    expect([...(fade.mock.lastCall![0] as Set<string>)]).toEqual(['d']);
    expect(tutorDrawings.get('d')).toBe('kept');
    press('pointerup', [300, 600]);
    expect(tutorDrawings.get('d')).toBe('removed');
    act(() => pen.undo!());
    expect(tutorDrawings.get('d')).toBe('kept');
    act(() => pen.redo!());
    expect(tutorDrawings.get('d')).toBe('removed');
  });

  it('leaves it there when the hand gives up', () => {
    act(() => pen.turnOn());
    act(() => pen.setTool('eraser'));
    drag([300, 200], [300, 600], 'mouse', { stays: true });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect([...(fade.mock.lastCall![0] as Set<string>)]).toEqual([]);
    expect(tutorDrawings.get('d')).toBe('kept');
  });

  const line = (id: string, y: number) =>
    saved(
      [
        [0.1, y, 0.5],
        [0.9, y, 0.5],
      ],
      { id },
    );
  beforeEach(() => {
    strokes = [line('a', 0.2), line('b', 0.4), line('c', 0.6)];
    turnOn();
  });

  it('takes whole strokes that it touches, all of one go with one Undo', () => {
    act(() => pen.setTool('eraser'));
    drag([350, 200], [350, 500]);
    expect(strokes.map(({ id }) => id)).toEqual(['c']);
    act(() => pen.undo!());
    expect(strokes.map(({ id }) => id).toSorted()).toEqual(['a', 'b', 'c']);
    act(() => pen.redo!());
    expect(strokes.map(({ id }) => id)).toEqual(['c']);
  });

  it('takes what a quick swipe passes over between two events', () => {
    act(() => pen.setTool('eraser'));
    press('pointerdown', [350, 100]);
    press('pointermove', [350, 900]);
    press('pointerup', [350, 900]);
    expect(strokes).toEqual([]);
  });

  it('works with the back end of a pen', () => {
    drag([350, 200], [350, 300], 'pen', { button: 5, buttons: 32 });
    expect(strokes.map(({ id }) => id)).toEqual(['b', 'c']);
    expect(pen.tool).toBe('pen');
  });
});

describe('the pen', () => {
  const key = (init: KeyboardEventInit, on: EventTarget = document.body) =>
    act(() => {
      const event = { bubbles: true, cancelable: true, ...init };
      on.dispatchEvent(new KeyboardEvent('keydown', event));
    });

  it('has the usual keys for Undo, and leaves those of a text alone', () => {
    turnOn();
    drag([200, 200], [300, 300]);
    const field = document.body.appendChild(document.createElement('textarea'));
    key({ key: 'z', code: 'KeyZ', ctrlKey: true }, field);
    expect(strokes).toHaveLength(1);
    key({ key: 'z', code: 'KeyZ', ctrlKey: true });
    expect(strokes).toHaveLength(0);
    key({ key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true });
    expect(strokes).toHaveLength(1);
    field.remove();
  });

  it('forgets what was done before it was turned on', () => {
    turnOn();
    drag([200, 200], [300, 300]);
    act(() => pen.putAway());
    turnOn();
    expect([pen.undo, pen.redo]).toEqual([null, null]);
  });

  it('does not bring back a tidied stroke that another window has erased', () => {
    turnOn();
    drag([200, 200], [400, 210], 'mouse', { stays: true });
    act(() => void vi.advanceTimersByTime(500));
    press('pointerup', [400, 210]);
    strokes = [];
    act(render);
    act(() => pen.undo!());
    expect(strokes).toEqual([]);
  });
});
