// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { useSlide } from './use-slide.ts';

/** Where the layout puts it. */
let left = 0;
let layOut = () => {};
const slides: string[] = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('DOMMatrixReadOnly', class {});
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(changed: () => void) {
        layOut = changed;
      }
      observe() {}
      disconnect() {}
    },
  );
  left = 0;
  slides.length = 0;
  Element.prototype.getBoundingClientRect = () => ({ left, width: 100 }) as DOMRect;
  Element.prototype.animate = (frames) => {
    slides.push((frames as [{ transform: string }])[0].transform);
    return { cancel() {}, playState: 'finished' } as unknown as Animation;
  };
});
afterEach(() => {
  delete document.documentElement.dataset.resizing;
  vi.unstubAllGlobals();
});

function open() {
  function Column() {
    const ref = useRef<HTMLDivElement>(null);
    useSlide(ref, 'x');
    return <div ref={ref} />;
  }
  const root = createRoot(document.createElement('div'));
  const draw = () => act(() => root.render(<Column />));
  draw();
  return draw;
}

it('slides when something beside it moves it, though nothing of it is drawn', () => {
  const draw = open();
  left = 80;
  layOut();
  expect(slides).toEqual(['translateX(-80px)']);
  draw();
  expect(slides).toHaveLength(1);
});

it('does not slide after an edge was dragged, with the next letter that is typed', () => {
  const draw = open();
  document.documentElement.dataset.resizing = 'x';
  left = -80;
  layOut();
  delete document.documentElement.dataset.resizing;
  draw();
  expect(slides).toEqual([]);
});
