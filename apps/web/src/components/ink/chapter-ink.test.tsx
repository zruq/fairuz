// @vitest-environment jsdom
import type { ChapterLayout, InkPoint, InkStroke } from '@fairuz/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { TextIndex } from '../../lib/text-index.ts';
import type { FileInk } from '../../state/ink.ts';
import { usePenPreferences } from '../../state/pen-preferences.ts';
import type { OpenPart } from '../reading/use-text-column.ts';
import { ChapterInk } from './chapter-ink.tsx';
import { type Pen, usePen } from './use-pen.ts';

/*
 * A chapter of 1000 letters, 20 on a line, each 20 pixels wide and 25 high. Between letters 400 and
 * 401 stands a picture 200 by 100 pixels, over the right half of the lines there.
 */
const [ACROSS, WIDE, HIGH] = [20, 20, 25];
const PICTURE = new DOMRect(200, 500, 200, 100);
const flowing = {
  size: 10,
  font: 'book',
  spacing: 'normal',
  ratio: 1,
  windowHeight: 600,
  density: 1.5,
} as const;
/** What places are shares of: 42 letters of 10 pixels. */
const UNIT = 420;
const LAYOUT: ChapterLayout = { ...flowing, width: 400 };

let root: Root;
let host: HTMLElement;
let page: Document;
let strokes: InkStroke[];
let pen: Pen;
let shown: Partial<Parameters<typeof ChapterInk>[0]>;
let lies: Partial<OpenPart>;
/** What the canvas was told: where each stroke lies, and in which color. */
let moves: Array<[scale: number, x: number, y: number]>;
let tones: string[];
/** Moves every letter this many lines down, as other fonts would. */
let lower: number;
/** …or this many pixels to the left, as in a table that is scrolled. */
let aside: number;
const viewport = { current: null as HTMLElement | null };

function Chapter() {
  const ink: FileInk = {
    isLoaded: true,
    isSettled: true,
    onPage: () => strokes,
    drawnPages: [1],
    change: ({ add = [], remove = [] }) => {
      const gone = new Set([...remove, ...add.map(({ id }) => id)]);
      strokes = [...strokes.filter(({ id }) => !gone.has(id)), ...add];
      render();
    },
    unsaved: false,
  };
  pen = usePen(ink);
  return (
    <ChapterInk
      open={open}
      strokes={strokes}
      kept={null}
      flowing={flowing}
      laid={null}
      top={0}
      width={400}
      height={1300}
      viewport={viewport}
      pen={pen}
      isDark={false}
      pageOf={({ at, picture }) => (picture === undefined ? (at < 500 ? 7 : 8) : 77)}
      onScroll={() => {}}
      onPress={() => {}}
      {...shown}
    />
  );
}
let open: OpenPart;
const render = () => root.render(<Chapter />);
const draw = (...points: Array<[number, number]>) => {
  const layer = host.querySelector('[data-draw]')!;
  points.forEach(([clientX, clientY], i) => {
    const type = i === 0 ? 'pointerdown' : 'pointermove';
    const init = { bubbles: true, clientX, clientY, pointerId: 1, buttons: 1 };
    act(() => void layer.dispatchEvent(new PointerEvent(type, { ...init, button: i ? -1 : 0 })));
  });
  act(() => {
    layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
  });
  return strokes.at(-1)!;
};
const send = (type: string, clientX: number, clientY: number) =>
  act(() => {
    const isUp = type === 'pointerup';
    const init = { bubbles: true, clientX, clientY, pointerId: 1, buttons: isUp ? 0 : 1 };
    host.querySelector('[data-draw]')!.dispatchEvent(new PointerEvent(type, init));
  });
const start = () => {
  open = {
    part: 3,
    document: page,
    index: new TextIndex(page.body),
    scale: 1,
    left: 0,
    width: null,
  };
  Object.assign(open, lies);
  act(render);
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  usePenPreferences.setState(usePenPreferences.getInitialState());
  [moves, tones, strokes, shown, lies, lower, aside] = [[], [], [], {}, {}, 0, 0];
  const ctx = {
    canvas: { width: 400, height: 1300 },
    setTransform: (scale: number, _b: number, _c: number, _d: number, x: number, y: number) =>
      moves.push([scale, x, y]),
    set fillStyle(tone: string) {
      tones.push(tone);
    },
    ...Object.fromEntries(
      ['save', 'restore', 'fill', 'stroke', 'clearRect'].map((name) => [name, () => {}]),
    ),
  };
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
  vi.stubGlobal('requestAnimationFrame', () => 0);
  Element.prototype.setPointerCapture = () => {};

  page = document.implementation.createHTMLDocument();
  page.body.innerHTML = `<p>${'a'.repeat(400)}</p><img alt=""><p>${'b'.repeat(600)}</p>`;
  Object.defineProperty(page, 'defaultView', { value: window });
  const [first, second] = [...page.querySelectorAll('p')].map((p) => p.firstChild!);
  const boxOf = (letter: number) =>
    new DOMRect(
      (letter % ACROSS) * WIDE - aside,
      (Math.floor(letter / ACROSS) + lower) * HIGH,
      WIDE,
      HIGH,
    );
  Range.prototype.getBoundingClientRect = function (this: Range) {
    return boxOf(this.startOffset + (this.startContainer === second ? 400 : 0));
  };
  Object.assign(page, {
    caretPositionFromPoint: (x: number, y: number) => {
      const letter = Math.floor(y / HIGH) * ACROSS + Math.round(x / WIDE);
      return letter < 400
        ? { offsetNode: first, offset: letter }
        : { offsetNode: second, offset: Math.min(600, letter - 400) };
    },
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.localName === 'img' ? PICTURE : new DOMRect(0, 0, 400, 1300);
  });

  viewport.current = document.createElement('div');
  Object.defineProperty(viewport.current, 'clientHeight', { value: 600 });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a stroke in a chapter', () => {
  it('is saved with how the chapter is laid out, and the letters it is on', () => {
    start();
    act(() => pen.turnOn());
    // Under letters 45 to 47, a little into the line below them.
    const { on, pageNum, points } = draw([100, 76], [120, 76], [160, 76]);
    expect(pageNum).toBe(7);
    expect(on).toMatchObject({ in: 'chapter', part: 3, start: 45, end: 48 });
    if (on?.in !== 'chapter') throw new Error('Not on the chapter');
    expect(on.layout).toMatchObject(flowing);
    expect(on.layout.width).toBeCloseTo(400, 1);
    expect(on.near).toMatchObject({ y: 50 / UNIT });
    expect([45, 46, 47]).toContain(on.near!.at);
    expect(points[0]![0]).toBeCloseTo(100 / UNIT);
    expect(points[0]![1]).toBeCloseTo(76 / UNIT);
  });

  it('keeps the layout that the chapter has already, where it is shown larger and elsewhere', () => {
    shown = { kept: LAYOUT };
    lies = { scale: 2, left: -100, width: 800 };
    start();
    act(() => pen.turnOn());
    const { on, points } = draw([300, 100], [340, 100]);
    expect(on).toMatchObject({ layout: LAYOUT });
    expect(points[0]![0]).toBeCloseTo((300 + 100) / 2 / UNIT);
    expect(points[0]![1]).toBeCloseTo(100 / 2 / UNIT);
  });

  it('belongs to the page under its first point, in the margin too', () => {
    start();
    act(() => pen.turnOn());
    expect(draw([399, 700], [399, 200]).pageNum).toBe(8);
  });

  it('goes with a picture when all of it is on that, and takes it no page away', () => {
    start();
    act(() => pen.turnOn());
    const { on, points, pageNum, size } = draw([200, 500], [300, 550], [400, 600]);
    expect(on).toEqual({ in: 'picture', part: 3, picture: 0 });
    expect(pageNum).toBe(77);
    const places = points.map(([x, y]) => [x, y].map((share) => Math.round(share * 100) + 0));
    expect(places).toEqual([
      [0, 0],
      [50, 25],
      [100, 50],
    ]);
    expect(size * PICTURE.width).toBeCloseTo(usePenPreferences.getState().size * UNIT);
    // Beside it, even a little, it is on the lines there.
    expect(draw([300, 550], [180, 550]).on?.in).toBe('chapter');
  });
});

const inkOn = (letter: number, more: Partial<InkStroke> = {}): InkStroke => {
  const [x, y] = [((letter % ACROSS) * WIDE) / UNIT, (Math.floor(letter / ACROSS) * HIGH) / UNIT];
  const points: InkPoint[] = [
    [x, y, 0.5],
    [x + 0.1, y, 0.5],
  ];
  const near = { at: letter, x, y };
  return {
    id: `on-${letter}`,
    pageNum: 7,
    on: { in: 'chapter', part: 3, layout: LAYOUT, start: letter, end: letter + 2, near },
    kind: 'free',
    color: 'black',
    size: 4,
    felt: false,
    points,
    createdAt: new Date(Date.UTC(2026, 11, 26) + letter * 1000).toISOString(),
    ...more,
  };
};

describe('a stroke that is held still at its end', () => {
  it('becomes a clean line where it is, far down the chapter too', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    start();
    act(() => pen.turnOn());
    send('pointerdown', 40, 1200);
    for (let x = 60; x <= 340; x += 20) send('pointermove', x, 1201);
    act(() => void vi.advanceTimersByTime(1000));
    send('pointerup', 340, 1201);
    vi.useRealTimers();
    const [tidied] = strokes;
    expect(tidied!.kind).toBe('line');
    expect(tidied!.points.map(([x, y]) => [x * UNIT, y * UNIT].map(Math.round))).toEqual([
      [40, 1200],
      [340, 1200],
    ]);
  });
});

describe('a stroke under the hand', () => {
  const begin = () => {
    start();
    act(() => pen.turnOn());
    send('pointerdown', 100, 100);
    send('pointermove', 160, 100);
  };

  it('is given up when the text is laid out anew', () => {
    begin();
    shown = { flowing: { ...flowing, size: 12 } };
    act(render);
    send('pointerup', 160, 100);
    expect(strokes).toEqual([]);
  });

  it('goes on when the one before it has the chapter keep its lines', () => {
    begin();
    shown = { kept: LAYOUT };
    act(render);
    send('pointerup', 160, 100);
    expect(strokes).toHaveLength(1);
  });
});

describe('ink that is there', () => {
  it('lies where it was drawn, as large as the chapter is shown', () => {
    strokes = [inkOn(45)];
    shown = { kept: LAYOUT };
    lies = { scale: 2, left: -100, width: 800 };
    start();
    expect(moves).toEqual([[(UNIT * 2) / 1000, -100, 0]]);
  });

  it('goes with its letters when the lines are not where they were', () => {
    lower = 2;
    strokes = [inkOn(45), inkOn(205)];
    shown = { kept: LAYOUT };
    start();
    expect(moves.map(([, , y]) => Math.round(y))).toEqual([50, 50]);
  });

  it('is drawn only where it can be seen, and a little beyond', () => {
    strokes = [inkOn(45), inkOn(990)];
    shown = { kept: LAYOUT, height: 5000 };
    start();
    const { style } = host.querySelector('canvas')!;
    expect([style.top, style.height]).toEqual(['0%', '18%']);
    expect(moves).toHaveLength(1);
    act(() => {
      viewport.current!.scrollTop = 1200;
      viewport.current!.dispatchEvent(new Event('scroll'));
    });
    expect([style.top, style.height]).toEqual(['18%', '24%']);
    expect(moves.at(-1)![2]).toBe(-900);
  });

  it('goes with the words of a table that is scrolled sideways, and out of sight with them', () => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      run();
      return 0;
    });
    const table = page.querySelector('p')!;
    table.setAttribute('data-fairuz-wide', 'scrolls');
    strokes = [inkOn(45)];
    shown = { kept: LAYOUT };
    start();
    const scrollBy = (pixels: number) => {
      aside = pixels;
      moves = [];
      act(() => void table.dispatchEvent(new Event('scroll')));
      return moves.map(([, x]) => Math.round(x));
    };
    expect(scrollBy(80)).toEqual([-80]);
    expect(scrollBy(200)).toEqual([]);
    expect(scrollBy(0)).toEqual([0]);
  });

  it('is on its picture, wherever the text puts that', () => {
    const onPicture = { in: 'picture', part: 3, picture: 0 } as const;
    strokes = [inkOn(1, { on: onPicture }), inkOn(2, { on: { ...onPicture, picture: 9 } })];
    start();
    // The other one has no picture in this book.
    expect(moves).toEqual([[PICTURE.width / 1000, PICTURE.x, PICTURE.y]]);
  });

  it('is light on dark text, and as on paper on a picture', () => {
    strokes = [inkOn(45), inkOn(60, { on: { in: 'picture', part: 3, picture: 0 } })];
    shown = { kept: LAYOUT, isDark: true };
    start();
    expect(tones).toEqual(['#e9eff1', '#1b2a30']);
  });
});
