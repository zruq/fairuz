import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  PageFrames,
  ConsoleWatch,
  endPage,
  guardKeys,
  isPageAddress,
  lockPagesIn,
  MOST_MEMORY_KB,
  overfullPages,
  watchPageProcesses,
} from './interactive-frames.ts';

const PAGE = 'http://127.0.0.1:4000/interactive/page_1/key/page?theme=dark';
const EVIL = 'https://evil.example/?secret';
interface Frame {
  frameTreeNodeId: number;
  parent: Frame | null;
  isDestroyed: () => boolean;
}
const isDestroyed = () => false;
const main: Frame = { frameTreeNodeId: 1, parent: null, isDestroyed };
const frameOf = (frameTreeNodeId: number, parent = main) =>
  ({ frameTreeNodeId, parent, isDestroyed }) as never;
/** As Electron has it once the process is gone: all but its number throws. */
const deadFrame = (frameTreeNodeId: number) => {
  const gone = () => {
    throw new Error('Render frame was disposed before WebFrameMain could be accessed');
  };
  const frame = { frameTreeNodeId, isDestroyed: () => true };
  return Object.defineProperties(frame, {
    parent: { get: gone },
    osProcessId: { get: gone },
  }) as never;
};

describe('PageFrames', () => {
  const opened = () => {
    const frames = new PageFrames();
    const app = frameOf(4);
    expect(frames.mayShow({ frame: app, url: PAGE })).toBe(true);
    return { frames, app };
  };

  it('keeps a page on the page it was opened with, whatever address it goes by', () => {
    const { frames, app } = opened();
    expect(frames.pageOf(app)).toBe('page_1');
    for (const url of [EVIL, PAGE, 'about:blank']) {
      expect(frames.mayShow({ frame: app, url }), url).toBe(false);
    }
  });

  it('counts what a page puts into its page as the page', () => {
    const { frames, app } = opened();
    const inside = frameOf(9, frameOf(8, app));
    expect(frames.pageOf(inside)).toBe('page_1');
    expect(frames.mayShow({ frame: inside, url: EVIL })).toBe(false);
    expect(frames.mayShow({ frame: inside, url: PAGE })).toBe(false);
  });

  it('leaves the window and its other frames alone', () => {
    const { frames } = opened();
    for (const frame of [main as never, frameOf(5), null]) {
      expect(frames.pageOf(frame)).toBeNull();
      expect(frames.mayShow({ frame, url: EVIL })).toBe(true);
    }
  });

  it('can still tell when the process of a frame has ended', () => {
    const { frames } = opened();
    expect(frames.pageOf(deadFrame(4))).toBe('page_1');
    expect(frames.pageOf(deadFrame(5))).toBeNull();
  });

  it('never shows a page as the window itself', () => {
    expect(new PageFrames().mayShow({ frame: main as never, url: PAGE })).toBe(false);
  });

  it('knows the page of a page only by the local server', () => {
    expect(isPageAddress(PAGE)).toBe(true);
    expect(isPageAddress('https://example.com/interactive/x')).toBe(false);
    expect(isPageAddress('nonsense')).toBe(false);
  });
});

describe('overfullPages', () => {
  const full = MOST_MEMORY_KB + 1;
  const memory = (ids: Record<number, number>) => (id: number) => ids[id] ?? 0;
  const inProcess = (id: number, osProcessId: number) => ({
    ...(frameOf(id) as Frame),
    osProcessId,
  });
  const frames = new PageFrames();
  for (const id of [4, 5, 6]) frames.mayShow({ frame: frameOf(id), url: PAGE });
  const overfull = (all: object[], sizes: Record<number, number>) =>
    overfullPages(all as never, frames, 1, memory(sizes));

  it('names each process with too much in it once', () => {
    const all = [inProcess(4, 7), inProcess(5, 7), inProcess(6, 8), inProcess(20, 9)];
    expect(overfull(all, { 7: full, 8: 1000, 9: full })).toEqual([7]);
  });

  it('passes over one that has ended already', () => {
    expect(overfull([deadFrame(4), inProcess(5, 7)], { 7: full })).toEqual([7]);
  });

  it('never ends the window itself', () => {
    expect(overfull([inProcess(4, 1)], { 1: full })).toEqual([]);
  });
});

describe('guardKeys', () => {
  const window = () =>
    Object.assign(new EventEmitter(), {
      focusedFrame: main as Frame | null,
      isDestroyed: () => false,
      send: vi.fn(),
      getZoomFactor: () => zoom,
    });
  let zoom = 1;
  const one: Frame = { frameTreeNodeId: 4, parent: main, isDestroyed };
  const two: Frame = { frameTreeNodeId: 5, parent: main, isDestroyed };
  let contents: ReturnType<typeof window>;
  let keys: ReturnType<typeof guardKeys>;

  const press = (input: object = {}) => {
    const event = { preventDefault: vi.fn() };
    contents.emit('before-input-event', event, { type: 'keyDown', key: 'a', ...input });
    return event.preventDefault.mock.calls.length > 0;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    contents = window();
    const frames = new PageFrames();
    frames.mayShow({ frame: one as never, url: PAGE });
    frames.mayShow({ frame: two as never, url: PAGE.replace('page_1', 'page_2') });
    zoom = 1;
    keys = guardKeys(contents as never, frames, () => ({ x: 180, y: 90 }));
  });
  afterEach(() => {
    keys.stop();
    vi.useRealTimers();
  });

  it('gives a page no key until the learner is in it', () => {
    contents.focusedFrame = one;
    expect(press()).toBe(true);
    expect(contents.send).toHaveBeenCalledWith('fairuz:page-refused', 'page_1');
    keys.setIn('page_1');
    expect(press()).toBe(false);
    keys.setIn(null);
    expect(press()).toBe(true);
  });

  it('is not fooled by a frame inside', () => {
    contents.focusedFrame = { frameTreeNodeId: 9, parent: one, isDestroyed };
    expect(press()).toBe(true);
    expect(contents.send).toHaveBeenLastCalledWith('fairuz:page-refused', 'page_1');
    // In it, they may write in what is inside as well.
    keys.setIn('page_1');
    expect(press()).toBe(false);
  });

  it('knows that they left when a key goes to another frame, and not when to the window', () => {
    keys.setIn('page_1');
    contents.focusedFrame = main;
    expect(press()).toBe(false);
    expect(contents.send).not.toHaveBeenCalled();
    contents.focusedFrame = { frameTreeNodeId: 6, parent: main, isDestroyed };
    expect(press()).toBe(false);
    expect(contents.send).toHaveBeenCalledWith('fairuz:page-left');
    contents.focusedFrame = one;
    expect(press()).toBe(true);
  });

  it('tells two pages apart', () => {
    keys.setIn('page_1');
    contents.focusedFrame = two;
    expect(press()).toBe(true);
    expect(contents.send).toHaveBeenLastCalledWith('fairuz:page-refused', 'page_2');
    keys.setIn('page_2');
    expect(press()).toBe(false);
  });

  it('never keeps a key from the window or another frame in it', () => {
    expect(press()).toBe(false);
    contents.focusedFrame = { frameTreeNodeId: 6, parent: main, isDestroyed };
    expect(press()).toBe(false);
    contents.focusedFrame = null;
    expect(press()).toBe(false);
  });

  it('has nobody in a page after the window has loaded again', () => {
    contents.focusedFrame = one;
    keys.setIn('page_1');
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
    contents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
    expect(press()).toBe(false);
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    expect(press()).toBe(true);
  });

  it.each([
    ['w', 'KeyW', false],
    // On an Arabic keyboard.
    ['ص', 'KeyW', false],
    ['ن', 'KeyK', false],
    ['b', 'KeyB', false],
    ['f', 'KeyF', false],
    [',', 'Comma', false],
    ['3', 'Digit3', false],
    ['Tab', 'Tab', true],
    ['F', 'KeyF', true],
    ['T', 'KeyT', true],
  ])('passes the shortcut %s (%s) of the window on', (key, code, shift) => {
    contents.focusedFrame = one;
    keys.setIn('page_1');
    expect(press({ key, code, control: true, meta: false, shift })).toBe(true);
    const shortcut = { key, code, ctrlKey: true, metaKey: false, shiftKey: shift };
    const sent = ['fairuz:page-shortcut', 'page_1', shortcut];
    expect(contents.send).toHaveBeenLastCalledWith(...sent);
  });

  it('leaves the page its own keys', () => {
    contents.focusedFrame = one;
    keys.setIn('page_1');
    for (const key of ['z', 'c', 'v', 'a', 'x']) {
      const code = `Key${key.toUpperCase()}`;
      expect(press({ key, code, control: true, shift: false }), key).toBe(false);
    }
    expect(press({ key: 'w', code: 'KeyW' })).toBe(false);
  });

  /** As Electron tells it: where in what got it, and where on the screen. */
  const mouse = (type: string, [left, top]: [number, number], [x, y]: [number, number]) => {
    const at = { globalX: 180 + left + x, globalY: 90 + top + y };
    contents.emit('before-mouse-event', {}, { type, x, y, ...at });
  };
  const presses = () =>
    contents.send.mock.calls.flatMap(([name, press]) =>
      name === 'fairuz:mouse-pressed' ? [press as object] : [],
    );

  it('tells where the mouse was pressed and let go, by the corner of what got it', () => {
    mouse('mouseMove', [40, 60], [1, 1]);
    mouse('mouseDown', [40, 60], [5, 7]);
    mouse('mouseUp', [0, 0], [90, 7]);
    expect(presses()).toEqual([
      { left: 40, top: 60, x: 5, y: 7, isRelease: false },
      { left: 0, top: 0, x: 90, y: 7, isRelease: true },
    ]);
  });

  it('has them in no page from a press on the window on, however busy that is', () => {
    keys.setIn('page_1');
    contents.focusedFrame = one;
    mouse('mouseDown', [133, 77], [5, 7]);
    mouse('mouseUp', [0, 0], [90, 7]);
    expect(press()).toBe(false);
    mouse('mouseDown', [0, 0], [90, 7]);
    expect(press()).toBe(true);
  });

  it('counts as the window does when that is zoomed', () => {
    zoom = 1.25;
    mouse('mouseDown', [50, 75], [5, 10]);
    expect(presses()).toEqual([{ left: 40, top: 60, x: 4, y: 8, isRelease: false }]);
  });

  it('notices a page with the focus before any key is pressed', () => {
    contents.focusedFrame = one;
    vi.advanceTimersByTime(300);
    expect(contents.send).toHaveBeenCalledWith('fairuz:page-refused', 'page_1');
  });
});

describe('guardKeys, when something throws', () => {
  it('never lets it out of a timer, where it would stop all of Fairuz', () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const contents = Object.assign(new EventEmitter(), { isDestroyed, send: vi.fn() });
    Object.defineProperty(contents, 'focusedFrame', {
      get: () => {
        throw new Error('disposed');
      },
    });
    const { stop } = guardKeys(contents as never, new PageFrames(), () => ({ x: 0, y: 0 }));
    expect(() => vi.advanceTimersByTime(300)).not.toThrow();
    expect(warn).toHaveBeenCalled();
    stop();
    vi.useRealTimers();
    warn.mockRestore();
  });
});

describe('ConsoleWatch', () => {
  it('notices a page that writes without end, not one that writes a lot', () => {
    const lively = new ConsoleWatch();
    for (let i = 0; i < 6000; i++) expect(lively.isFlooded(i * (1000 / 60))).toBe(false);
    const loop = new ConsoleWatch();
    expect(Array.from({ length: 5000 }, () => loop.isFlooded(5000)).at(-1)).toBe(true);
  });
});

describe('watchPageProcesses', () => {
  it('ends a page that fills the console once, and never the window', () => {
    const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const mainFrame = { ...main, osProcessId: 1, framesInSubtree: [] };
    const contents = Object.assign(new EventEmitter(), { isDestroyed, mainFrame });
    const frames = new PageFrames();
    for (const id of [4, 5]) frames.mayShow({ frame: frameOf(id), url: PAGE });
    const stop = watchPageProcesses({ getAppMetrics: () => [] }, contents as never, frames);
    const write = (id: number, osProcessId: number) => {
      const frame = { ...(frameOf(id) as Frame), osProcessId };
      for (let i = 0; i < 5000; i++) contents.emit('console-message', { frame });
    };
    write(1, 1);
    write(9, 3);
    write(5, 1);
    expect(kill).not.toHaveBeenCalled();
    write(4, 7);
    expect(kill.mock.calls).toEqual([[7, 'SIGKILL']]);
    stop();
    kill.mockRestore();
    warn.mockRestore();
  });
});

describe('endPage', () => {
  it('never takes no process for its own', () => {
    const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    endPage(0, 'had none');
    expect(kill).not.toHaveBeenCalled();
    endPage(77, 'had one');
    expect(kill).toHaveBeenCalledWith(77, 'SIGKILL');
    kill.mockRestore();
    warn.mockRestore();
  });
});

describe('lockPagesIn', () => {
  const isStopped = (frame: unknown, url: string, initiatorOrigin?: string) => {
    const frames = new PageFrames();
    frames.mayShow({ frame: frameOf(4), url: PAGE });
    let ask: (...args: unknown[]) => void = () => undefined;
    lockPagesIn(
      { webRequest: { onBeforeRequest: (handler: typeof ask) => (ask = handler) } } as never,
      frames,
    );
    const answer = vi.fn();
    ask({ url, frame, initiatorOrigin }, answer);
    return answer.mock.calls[0]![0].cancel as boolean;
  };

  it('leaves a page nothing but its own files', () => {
    for (const url of [EVIL, 'http://127.0.0.1:4000/x', 'http://localhost:11434/', 'nonsense']) {
      expect(isStopped(frameOf(4), url), url).toBe(true);
      // Its frame can be gone before the request is looked at.
      expect(isStopped(null, url, 'null'), url).toBe(true);
      expect(isStopped(deadFrame(4), url, 'null'), url).toBe(true);
      expect(isStopped(deadFrame(9), url, 'null'), url).toBe(true);
    }
    for (const url of [PAGE, 'data:,x', 'blob:null/1']) {
      expect(isStopped(frameOf(4), url), url).toBe(false);
    }
  });

  it('leaves the web to the rest of the window, sealed frames of plugins included', () => {
    expect(isStopped(main, EVIL, 'fairuz://app')).toBe(false);
    expect(isStopped(frameOf(5), EVIL, 'null')).toBe(false);
    expect(isStopped(null, EVIL)).toBe(false);
  });
});
