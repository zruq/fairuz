import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { kitScript } from './kit.ts';

type Listener = (event: Record<string, unknown>) => void;

let listeners: Record<string, Listener[]>;
/** Something in the page has changed, and it is about to be drawn. */
let changed: () => void;
let page: Record<string, unknown> & { console: { error: ReturnType<typeof vi.fn> } };
const parent = { postMessage: vi.fn() };

/** As much of a browser as the kit asks for at its start. */
beforeEach(() => {
  listeners = {};
  parent.postMessage.mockClear();
  const root = { dataset: { theme: 'light' }, dir: 'ltr', lang: 'en' };
  page = {
    parent,
    document: { URL: 'http://page', documentElement: root, write: () => undefined },
    console: { error: vi.fn() },
    Date: { now: () => Date.now() },
    MutationObserver: class {
      constructor(listener: () => void) {
        changed = listener;
      }
      observe() {}
      takeRecords() {}
    },
    requestAnimationFrame: (draw: () => void) => draw(),
    getComputedStyle: (element: { computed: () => object }) => element.computed(),
    innerWidth: 700,
    innerHeight: 800,
    addEventListener: (type: string, listener: Listener) => {
      (listeners[type] ??= []).push(listener);
    },
  };
  page.window = page;
  runInNewContext(kitScript({ mark: 'fairuz-page', maxSaved: 100, maxText: 20 }), page);
});

const fire = (type: string, event: Record<string, unknown> = {}) => {
  const whole = { preventDefault: vi.fn(), stopImmediatePropagation: vi.fn(), ...event };
  for (const listener of listeners[type] ?? []) listener(whole);
  return whole;
};

describe('the kit in a page', () => {
  it('answers Fairuz, and keeps its messages from the page', () => {
    const ping = fire('message', { source: parent, data: { mark: 'fairuz-page', kind: 'ping' } });
    expect(parent.postMessage).toHaveBeenCalledWith({ mark: 'fairuz-page', kind: 'alive' }, '*');
    expect(ping.stopImmediatePropagation).toHaveBeenCalled();
    const own = fire('message', { source: {}, data: { mark: 'fairuz-page', kind: 'ping' } });
    expect(own.stopImmediatePropagation).not.toHaveBeenCalled();
    expect(parent.postMessage).toHaveBeenCalledTimes(1);
  });

  it('says that they came to the end, with how it went', () => {
    const { fairuz } = page as unknown as { fairuz: Record<string, (text?: unknown) => void> };
    fairuz.done!();
    // As the handler of a button.
    fairuz.done!({ type: 'click' });
    fairuz.done!('  four of five, and then some more ');
    const said = parent.postMessage.mock.calls.map(([message]) => message as object);
    expect(said).toEqual([
      { mark: 'fairuz-page', kind: 'done', text: null },
      { mark: 'fairuz-page', kind: 'done', text: null },
      { mark: 'fairuz-page', kind: 'done', text: 'four of five, and th' },
    ]);
    // For the shell that tries it.
    const told = (page as unknown as Record<symbol, object>)[Symbol.for('fairuz.told')];
    expect(told).toMatchObject({ done: true, tried: 'four of five, and th' });
  });

  it('follows no link out of the page, and says so where the tutor finds it', () => {
    const click = (href: string | null) => {
      const link = { matches: () => href !== null, getAttribute: () => href };
      return fire('click', { composedPath: () => [link, {}] }).preventDefault;
    };
    expect(click('https://example.com/a')).toHaveBeenCalled();
    expect(click('')).toHaveBeenCalled();
    expect(page.console.error).toHaveBeenCalledTimes(2);
    expect(click('#part')).not.toHaveBeenCalled();
    expect(click(null)).not.toHaveBeenCalled();
  });

  it('names the line of an error in the page, and none of its own', () => {
    const told = () => (parent.postMessage.mock.calls.at(-1)![0] as { text: string }).text;
    const error = { message: 'x is not defined', lineno: 5 };
    fire('error', { ...error, filename: 'http://page' });
    expect(told()).toBe('x is not defined (line 5)');
    fire('error', { ...error, filename: 'http://kit.js' });
    expect(told()).toBe('x is not defined');
  });

  it('gives a field back the focus that it lost with the page', () => {
    const { document } = page as unknown as { document: Record<string, unknown> };
    const body = {};
    Object.assign(document, { body, activeElement: body });
    const field = { isConnected: true, focus: vi.fn() };
    fire('focusout', { target: field });
    fire('blur');
    fire('focus');
    expect(field.focus).toHaveBeenCalledTimes(1);
    // Not one that they had left themselves before.
    vi.useFakeTimers({ now: Date.now() });
    fire('focusout', { target: field });
    vi.advanceTimersByTime(5_000);
    fire('blur');
    fire('focus');
    vi.useRealTimers();
    expect(field.focus).toHaveBeenCalledTimes(1);
  });

  describe('while words change', () => {
    /** As high as its rows, or as wide as its words, and never less than its style says. */
    const thing = (rows: number, textContent = '') => ({
      rows,
      textContent,
      /** Shares its row with others, so its width is not that of its words. */
      flexGrow: '0',
      style: { minHeight: '', minWidth: '', paddingTop: '', boxSizing: '' },
      parentElement: {
        scrollWidth: 300,
        clientWidth: 300,
        offsetHeight: 34,
        computed: () => ({ display: 'flex' }),
      },
      matches: () => false,
      getAnimations: () => [],
      computed() {
        const { minHeight, minWidth, paddingTop } = this.style;
        const most = (its: number, least: string) => Math.max(its, Number.parseFloat(least) || 0);
        const more = paddingTop ? Number.parseFloat(paddingTop) - 16 : 0;
        return {
          height: `${most(this.rows * 40 + more, minHeight)}px`,
          width: `${most(this.textContent.length * 10, minWidth)}px`,
          paddingTop: paddingTop || '16px',
          flexGrow: this.flexGrow,
        };
      },
    });
    type Thing = ReturnType<typeof thing>;
    const put = (tasks: Thing[], docks: Thing[], buttons: Thing[] = []) => {
      (page as unknown as { document: Record<string, unknown> }).document.querySelectorAll = (
        selector: string,
      ) => {
        if (selector.endsWith('.task')) return tasks;
        return selector.endsWith('.dock') ? docks : buttons;
      };
      fire('DOMContentLoaded');
    };
    const heights = (...all: Thing[]) => all.map((one) => Number.parseFloat(one.computed().height));
    const widths = (...all: Thing[]) => all.map((one) => Number.parseFloat(one.computed().width));

    it('keeps the room of the longest task and of the highest dock, so that the drawing stays', () => {
      const [task, asking, playing] = [thing(3), thing(1), thing(2)];
      put([task], [asking, playing]);
      expect(heights(task, asking, playing)).toEqual([120, 80, 80]);
      // The one with fewer rows stands in the middle.
      expect([asking.style.paddingTop, playing.style.paddingTop]).toEqual(['36px', '']);
      task.rows = 1;
      changed();
      expect(heights(task)).toEqual([120]);
      // It needs the room in the middle itself, and takes nothing from the drawing.
      asking.rows = 2;
      changed();
      expect(heights(asking, playing)).toEqual([80, 80]);
      expect(asking.style.paddingTop).toBe('');
      playing.rows = 3;
      changed();
      expect(heights(asking, playing)).toEqual([120, 120]);
    });

    it('keeps the width of a button and of a number that say something shorter', () => {
      const [button, number] = [thing(1, 'Check'), thing(1, '800')];
      const shared = { ...thing(1, 'Four hundred'), flexGrow: '1' };
      put([], [thing(1)], [button, number, shared]);
      button.textContent = 'Next';
      number.textContent = '1,000';
      shared.textContent = 'Four';
      changed();
      expect(widths(button, number, shared)).toEqual([50, 50, 40]);
      number.textContent = '900';
      changed();
      expect(widths(button, number)).toEqual([50, 50]);
      // Unless that takes another line.
      Object.defineProperty(number.parentElement, 'offsetHeight', {
        get: () => (number.style.minWidth ? 76 : 34),
      });
      number.textContent = '80';
      changed();
      expect(widths(button, number)).toEqual([50, 20]);
    });

    it('takes back a button that was out of the page while the window got another size', () => {
      const row = thing(1).parentElement;
      const [kept, other] = ['Check', 'Another one'].map((words) =>
        Object.assign(thing(1, words), { parentElement: row }),
      ) as [Thing, Thing];
      const buttons = [kept, other];
      put([], [thing(1)], buttons);
      kept.textContent = 'Go';
      changed();
      buttons.splice(0, 1);
      page.innerWidth = 400;
      fire('resize');
      buttons.unshift(kept);
      // Back, but hidden, so it has no width.
      kept.computed = () => ({ ...other.computed(), width: 'auto' });
      other.textContent = 'One';
      changed();
      expect(widths(other)).toEqual([110]);
    });

    it('writes nothing when nothing changed, so that a page that listens to it does not go on', () => {
      const [task, asking, playing, button] = [3, 1, 2, 1].map((rows) => thing(rows));
      const all = [task!, asking!, playing!, button!];
      button!.textContent = 'Check';
      const wrote = vi.fn(() => true);
      const listen = () => {
        for (const one of all) one.style = new Proxy(one.style, { set: wrote });
      };
      put([task!], [asking!, playing!], [button!]);
      button!.textContent = 'Go';
      changed();
      expect(widths(button!)).toEqual([50]);
      listen();
      changed();
      changed();
      expect(wrote).not.toHaveBeenCalled();
    });

    it('goes on for ever with nobody: a page that takes back what is written gets a frame in between', () => {
      const dock = thing(1);
      const later: Array<() => void> = [];
      put([], [dock]);
      page.requestAnimationFrame = (draw: () => void) => later.push(draw);
      let rounds = 0;
      const undo = () => {
        for (; rounds < 1000; rounds++) {
          dock.style.minHeight = '10px';
          changed();
          if (dock.style.minHeight === '10px') return;
        }
      };
      undo();
      expect(rounds).toBeLessThan(30);
      expect(later).toHaveLength(1);
    });

    it('starts over at another width, where all of that is different', () => {
      const [task, dock, button] = [thing(3), thing(1), thing(1, 'Check')];
      // What the page has written on them itself is still there.
      task.style.minHeight = '50px';
      put([task], [dock, thing(2)], [button]);
      Object.assign(task, { rows: 1 });
      button.textContent = 'Go';
      changed();
      fire('resize');
      expect(heights(task)).toEqual([120]);
      page.innerWidth = 400;
      fire('resize');
      expect(heights(task, dock)).toEqual([50, 80]);
      expect(widths(button)).toEqual([20]);
      // Also what it has written since.
      task.style.minHeight = '90px';
      changed();
      page.innerWidth = 700;
      fire('resize');
      expect(heights(task)).toEqual([90]);
    });
  });

  it('does not let the page remove itself once it is there', () => {
    const { document } = page as unknown as {
      document: { write: (html: string) => void; querySelectorAll: () => unknown[] };
    };
    document.querySelectorAll = () => [];
    document.write('<p>while it loads');
    fire('DOMContentLoaded');
    expect(() => document.write('<p>later')).toThrow('Change what is in it instead');
  });
});
