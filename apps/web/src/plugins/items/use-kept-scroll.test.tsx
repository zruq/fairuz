// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { useKeptScroll } from './use-kept-scroll.ts';

/** What a browser does, which jsdom has no layout for: the place is never past the end. */
const SEEN = 500;
let height = 0;
let top = 0;
let resized = () => {};
let close = () => {};
const end = () => Math.max(0, height - SEEN);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(said: () => void) {
        resized = said;
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open(itemId: string) {
  let kept!: ReturnType<typeof useKeptScroll>;
  const Stage = () => {
    kept = useKeptScroll(itemId);
    const { ref } = kept;
    const size = (element: HTMLDivElement | null) => {
      ref.current = element;
      if (!element) return;
      Object.defineProperties(element, {
        clientHeight: { value: SEEN },
        scrollHeight: { get: () => Math.max(SEEN, height) },
        scrollTop: {
          get: () => top,
          set: (to: number) => {
            top = Math.min(to, end());
          },
        },
      });
    };
    return (
      <div ref={size}>
        <p />
      </div>
    );
  };
  top = 0;
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(<Stage />));
  close = () => act(() => root.unmount());
  const stage = host.firstElementChild!;
  const scrolled = () => stage.dispatchEvent(new Event('scroll'));
  return {
    /** What is in it has another height. The browser says so, and later that it moved them. */
    grow: (to: number) => {
      height = to;
      const isMoved = top > end();
      top = Math.min(top, end());
      resized();
      if (isMoved) scrolled();
    },
    /** The view goes, and the next one is there before or after the browser says that it moved them. */
    startAgain: (heights: number[], saysSo: 'between' | 'after') => {
      kept.gone();
      height = 0;
      top = 0;
      if (saysSo === 'between') scrolled();
      const [first = 0, ...later] = heights;
      height = first;
      kept.shown();
      if (saysSo === 'after') scrolled();
      for (const next of later) {
        height = next;
        resized();
        scrolled();
      }
    },
    go: (to: number) => {
      top = Math.min(to, end());
      scrolled();
    },
    press: () => stage.dispatchEvent(new Event('keydown')),
    leave: () => {
      close();
      close = () => {};
    },
  };
}

it('comes back to where they were, once what is in it is there', () => {
  height = 3000;
  const before = open('a');
  before.go(900);
  before.leave();
  height = 0;
  const after = open('a');
  after.grow(600);
  after.grow(3000);
  expect(top).toBe(900);
  after.leave();
  // All of it at once.
  open('a');
  expect(top).toBe(900);
});

it('stays through a view that starts again, whenever the browser says that it moved them', () => {
  height = 3000;
  const stage = open('b');
  for (const saysSo of ['between', 'after'] as const) {
    for (const heights of [[3000], [720, 3000], [0, 600, 3000]]) {
      stage.go(900);
      stage.startAgain(heights, saysSo);
      expect(top, `${heights.join()} ${saysSo}`).toBe(900);
    }
  }
  stage.leave();
  open('b');
  expect(top).toBe(900);
});

it('never pulls somebody back who went on, or who has been there for a while', () => {
  height = 3000;
  const stage = open('c');
  // They scroll while it is still coming back.
  stage.go(2500);
  stage.startAgain([2000], 'after');
  expect(top).toBe(1500);
  stage.go(1000);
  stage.grow(3000);
  expect(top).toBe(1000);
  // They do something else in it.
  stage.go(2500);
  stage.startAgain([2000], 'after');
  stage.press();
  stage.grow(3000);
  expect(top).toBe(1500);
  // It stays shorter, and gets longer much later.
  stage.go(2500);
  stage.startAgain([2000], 'after');
  vi.advanceTimersByTime(5_000);
  stage.grow(3000);
  expect(top).toBe(1500);
  // It got shorter while nothing was gone, such as in a wider window.
  stage.go(2500);
  stage.grow(2000);
  stage.grow(3000);
  expect(top).toBe(1500);
});
