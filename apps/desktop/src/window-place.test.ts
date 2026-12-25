import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserWindow, Rectangle } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { boundsFor, windowPlace, type WindowPlaceOptions } from './window-place.ts';

/** What windows can use of a screen: below a bar at the top, as on a Mac and with GNOME. */
const MAIN = { x: 0, y: 32, width: 1920, height: 1048 };
const RIGHT = { x: 1920, y: 0, width: 2560, height: 1440 };
const LAPTOP = { x: 0, y: 0, width: 1366, height: 728 };

/** `on` are the screens it was on. */
const left = ({ x, y, width, height }: Rectangle, ...on: Rectangle[]) => ({
  width,
  height,
  at: { x, y, screens: on },
  isMaximized: false,
});

describe('where a window opens', () => {
  it('is the middle of the main screen the first time, and fits on a small one', () => {
    expect(boundsFor(null, [MAIN, RIGHT])).toEqual({ x: 240, y: 96, width: 1440, height: 920 });
    expect(boundsFor(null, [LAPTOP, RIGHT])).toEqual(LAPTOP);
    // Smaller than what Fairuz is made for. All of it can be reached all the same.
    const tiny = { x: 0, y: 0, width: 911, height: 485 };
    expect(boundsFor(null, [tiny])).toEqual(tiny);
  });

  it.each<[string, Rectangle, ...Rectangle[]]>([
    ['anywhere on a screen', { x: 100, y: 80, width: 1200, height: 800 }, MAIN],
    ['on another screen', { x: 2300, y: 200, width: 1800, height: 1100 }, RIGHT],
    ['partly off the screen', { x: -900, y: 500, width: 1200, height: 800 }, MAIN],
    ['over two screens', { x: 400, y: 40, width: 3000, height: 1000 }, MAIN, RIGHT],
    ['with the edges that Windows counts', { x: -7, y: 32, width: 1038, height: 1055 }, MAIN],
  ])('is where it was: %s', (_where, was, ...on) => {
    expect(boundsFor(left(was, ...on), [MAIN, RIGHT])).toEqual(was);
  });

  it.each<[string, Rectangle, ...Rectangle[]]>([
    ['is gone', { x: 2300, y: 200, width: 1200, height: 800 }, RIGHT],
    ['is lower now', { x: 100, y: 700, width: 1200, height: 800 }, { ...MAIN, height: 1408 }],
    ['is narrower now', { x: 1000, y: 100, width: 1200, height: 800 }, { ...RIGHT, x: 0 }],
    ['does not show its header', { x: 100, y: -60, width: 1200, height: 800 }, MAIN],
    ['shows too little of its header', { x: 1800, y: 100, width: 1200, height: 800 }, MAIN],
    ['was never under it', { x: -32_000, y: -32_000, width: 1200, height: 800 }],
  ])('is the middle of the screen when the one it was on %s', (_why, was, ...on) => {
    expect(boundsFor(left(was, ...on), [MAIN])).toEqual({
      x: 360,
      y: 156,
      width: 1200,
      height: 800,
    });
  });

  it('is where it was on another screen that shows all of it', () => {
    const was = { x: 100, y: 80, width: 1200, height: 800 };
    expect(boundsFor(left(was, { ...RIGHT, x: 0 }), [MAIN])).toEqual(was);
  });

  it('is no larger than the screen', () => {
    const large = { x: 10, y: 10, width: 1800, height: 1000 };
    expect(boundsFor(left(large, MAIN), [LAPTOP])).toEqual(LAPTOP);
    // Too high, not too wide.
    const high = { x: 10, y: 10, width: 1200, height: 1000 };
    const fitting = { x: 83, y: 0, width: 1200, height: 728 };
    expect(boundsFor(left(high, MAIN), [LAPTOP])).toEqual(fitting);
  });

  it('is the same at every start on a low screen, and usual again on another', () => {
    const low = { x: 0, y: 0, width: 1280, height: 672 };
    const first = boundsFor(null, [low]);
    expect(first).toEqual(low);
    expect(boundsFor(left(first, low), [low])).toEqual(low);
    const short = { ...low, height: 600 };
    expect(boundsFor(left(short, low), [low])).toEqual(short);
    const lower = { x: 0, y: 0, width: 1093, height: 574 };
    const narrow = { ...lower, width: 1024 };
    expect(boundsFor(left(narrow, lower), [lower])).toEqual(narrow);
    expect(boundsFor(left(narrow, lower), [{ ...MAIN, y: 0 }])).toEqual({ ...narrow, height: 680 });
  });

  it('is on the screen where it was when that has changed', () => {
    const right = { x: 1920, y: 0, width: 1707, height: 960 };
    const was = { x: 2000, y: 930, width: 1600, height: 800 };
    const middle = { x: 1974, y: 80, width: 1600, height: 800 };
    expect(boundsFor(left(was, RIGHT), [MAIN, right])).toEqual(middle);
  });

  it('is a screen that has room for it when only its size is known', () => {
    const size = { width: 1800, height: 1000, isMaximized: false };
    expect(boundsFor(size, [LAPTOP, RIGHT])).toMatchObject({ width: 1800, height: 1000 });
    expect(boundsFor(size, [LAPTOP])).toEqual(LAPTOP);
  });

  it('has a size also while there is no screen', () => {
    const none = { x: 0, y: 0, width: 0, height: 0 };
    expect(boundsFor(null, [none])).toEqual({ x: 0, y: 0, width: 1440, height: 920 });
    expect(boundsFor(null, [])).toEqual({ x: 0, y: 0, width: 1440, height: 920 });
  });
});

/** Between two sizes of a window that is on its way to another. */
const FRAME_MS = 16;

class FakeWindow extends EventEmitter {
  bounds: Rectangle;
  did: string[] = [];
  maximized = false;
  fullScreen = false;
  minimized = false;
  constructor(bounds: Rectangle) {
    super();
    this.bounds = bounds;
  }
  getBounds = () => this.bounds;
  // Electron is wrong about it with X11 and on a Mac.
  getNormalBounds = () => (this.maximized ? { ...MAIN, width: 1888 } : this.bounds);
  isMaximized = () => this.maximized;
  isFullScreen = () => this.fullScreen;
  isMinimized = () => this.minimized;
  setBounds = () => void this.did.push('set bounds');
  show = () => void this.did.push('show');
  change(bounds: Rectangle): void {
    this.bounds = bounds;
    this.emit('resize');
  }
  maximize = (screen: Rectangle = MAIN) => {
    this.did.push('maximize');
    this.maximized = true;
    this.emit('maximize');
    this.change(screen);
  };
}

describe('how a window was left', () => {
  let dir: string;
  let path: string;
  /** The bounds that the system gives a window, for those it was asked for. */
  let given: (asked: Rectangle) => Rectangle;
  beforeEach(() => {
    vi.useFakeTimers();
    given = (asked) => asked;
    dir = mkdtempSync(join(tmpdir(), 'fairuz-window-'));
    path = join(dir, 'window.json');
  });
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  function open(more: Partial<WindowPlaceOptions> = {}) {
    const { options, follow } = windowPlace({
      path,
      screens: () => [MAIN],
      platform: 'linux',
      isWayland: false,
      ...more,
    });
    const { x = 0, y = 0, width = 0, height = 0 } = options;
    const window = new FakeWindow(given({ x, y, width, height }));
    follow(window as unknown as BrowserWindow);
    return { options, window };
  }
  const changed = { x: 50, y: 60, width: 1200, height: 800 };
  const saved = () => JSON.parse(readFileSync(path, 'utf8')) as unknown;

  it('is saved soon after a change, so that a crash does not lose it', () => {
    const { window } = open();
    vi.runAllTimers();
    // Nobody changed anything yet.
    expect(readdirSync(dir)).toEqual([]);
    window.change(changed);
    vi.runAllTimers();
    expect(readdirSync(dir)).toEqual(['window.json']);
    expect(open().options).toMatchObject({ ...changed, show: true });
  });

  it('is saved when it closes before that, without asking a window that is gone', () => {
    const { window } = open();
    window.change(changed);
    vi.advanceTimersByTime(300);
    window.getBounds = () => {
      throw new Error('Object has been destroyed');
    };
    window.emit('closed');
    vi.runAllTimers();
    expect(open().options).toMatchObject(changed);
  });

  it('comes back maximized, with the size it has when it is not', () => {
    const { window } = open();
    window.change(changed);
    vi.runAllTimers();
    window.maximize();
    vi.runAllTimers();
    const next = open();
    // Not seen before it is maximized.
    expect(next.options).toMatchObject({ ...changed, show: false });
    expect(next.window.did).toEqual(['maximize', 'show']);
    vi.runAllTimers();
    const at = { x: 50, y: 60, screens: [MAIN] };
    expect(saved()).toEqual({ width: 1200, height: 800, at, isMaximized: true });
  });

  it('keeps that size when it is maximized soon after, but none from on its way there', () => {
    const { window } = open();
    window.change(changed);
    vi.advanceTimersByTime(300);
    // Some systems say that it is maximized only at the end.
    for (const width of [1300, 1500, 1800]) {
      window.change({ ...changed, width });
      vi.advanceTimersByTime(FRAME_MS);
    }
    window.maximize();
    vi.runAllTimers();
    expect(saved()).toMatchObject({ width: 1200, height: 800, isMaximized: true });
    // Minimized or full screen meanwhile.
    window.emit('restore');
    vi.runAllTimers();
    expect(saved()).toMatchObject({ width: 1200, height: 800, isMaximized: true });
    window.maximized = false;
    window.emit('unmaximize');
    window.change({ ...changed, x: 90 });
    vi.runAllTimers();
    expect(saved()).toMatchObject({ width: 1200, at: { x: 90 }, isMaximized: false });
  });

  it('opens maximized on the screen where it was', () => {
    const screens = () => [MAIN, RIGHT];
    const { window } = open({ screens });
    window.change(changed);
    vi.runAllTimers();
    // Dragged there in one go, or with the keys for that.
    window.maximize(RIGHT);
    vi.runAllTimers();
    const middle = { x: 2600, y: 320, width: 1200, height: 800 };
    expect(open({ screens }).options).toMatchObject({ ...middle, show: false });
  });

  it('knows which screens it was on when it was maximized and one is gone since', () => {
    let screens = [{ ...RIGHT, x: 0 }];
    const { window } = open({ screens: () => screens });
    window.change({ ...changed, x: 1000 });
    vi.runAllTimers();
    window.maximize(screens[0]);
    vi.runAllTimers();
    screens = [LAPTOP];
    window.change(LAPTOP);
    vi.runAllTimers();
    const middle = { x: 83, y: 0, width: 1200, height: 728 };
    expect(open({ screens: () => screens }).options).toMatchObject(middle);
  });

  it('does not grow with every start where the system makes it larger than it was asked for', () => {
    open().window.change(changed);
    vi.runAllTimers();
    // As X11 does at 125 %.
    given = ({ x, y, width, height }) => ({
      x: x - 1,
      y: y - 1,
      width: width + 3,
      height: height + 6,
    });
    for (let start = 0; start < 5; start++) {
      const { options, window } = open();
      expect(options).toMatchObject(changed);
      // It is told at the start, with no change of the learner.
      window.emit('move');
      vi.runAllTimers();
    }
    // Moved, which rounds its size in another way.
    for (const x of [200, 300, 400]) {
      const { window } = open();
      window.change({ ...window.bounds, x, width: window.bounds.width + 1 });
      vi.runAllTimers();
      expect(open().options).toMatchObject({ ...changed, x });
    }
  });

  it('is saved as it was asked for when the learner puts it back', () => {
    given = (asked) => ({ ...asked, height: asked.height + 6 });
    const { options, window } = open();
    const opened = window.bounds;
    window.change({ ...opened, height: 850 });
    vi.runAllTimers();
    expect(open().options).toMatchObject({ height: 850 });
    window.change(opened);
    vi.runAllTimers();
    expect(open().options).toEqual(options);
  });

  it('is what it was before full screen, and before it was minimized', () => {
    const { window } = open();
    window.change(changed);
    vi.runAllTimers();
    window.fullScreen = true;
    window.change(MAIN);
    vi.runAllTimers();
    window.fullScreen = false;
    window.minimized = true;
    window.change({ ...changed, x: -32_000 });
    vi.runAllTimers();
    expect(open().options).toMatchObject({ ...changed, show: true });
  });

  it('has no place on Wayland, neither saved nor used', () => {
    open().window.change(changed);
    vi.runAllTimers();
    const { options, window } = open({ isWayland: true });
    // In the middle, with the size it had.
    expect(options).toMatchObject({ x: 360, y: 156, width: 1200, height: 800 });
    window.change(changed);
    vi.runAllTimers();
    expect(saved()).toEqual({ width: 1200, height: 800, isMaximized: false });
    expect(open().options).toMatchObject({ x: 360, y: 156, width: 1200, height: 800 });
  });

  it('can be made smaller than usual only where a screen is low, and then lower than that', () => {
    expect(open().options).toMatchObject({ minWidth: 1024, minHeight: 680 });
    const screens = () => [{ x: 0, y: 0, width: 1366, height: 600 }];
    expect(open({ screens }).options).toMatchObject({ minWidth: 1024, minHeight: 500 });
  });

  it('sets the size again where a second screen with another scale gets it wrong', () => {
    expect(open({ platform: 'win32' }).window.did).toEqual(['set bounds']);
    expect(open().window.did).toEqual([]);
  });

  it.each([
    ['no JSON', '{"width":12'],
    ['empty', ''],
    ['of another kind', 'null'],
    ['without a size', '{"isMaximized":true}'],
    ['with a size that is none', '{"width":-5,"height":1e999,"isMaximized":true}'],
  ])('counts as the first start when the file is broken: %s', (_how, text) => {
    writeFileSync(path, text);
    const { options, window } = open();
    expect(options).toMatchObject({ x: 240, y: 96, width: 1440, height: 920, show: true });
    window.change(changed);
    vi.runAllTimers();
    expect(open().options).toMatchObject(changed);
  });

  it('never keeps a window from closing', () => {
    const { window } = open();
    rmSync(dir, { recursive: true });
    window.change(changed);
    expect(() => window.emit('closed')).not.toThrow();
  });
});
