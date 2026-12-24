// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vite-plus/test';
import { useFindShortcut } from './use-find-shortcut.ts';

function Reader({ onFind }: { onFind: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useFindShortcut(root, onFind);
  return (
    <div ref={root} data-pdf-reader>
      <p tabIndex={-1} />
    </div>
  );
}

function press(on: Element) {
  const event = new KeyboardEvent('keydown', {
    key: 'f',
    code: 'KeyF',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  on.dispatchEvent(event);
  return event.defaultPrevented;
}

it('leaves Ctrl+F to a view of a plugin that has a search of its own', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const onFind = vi.fn();
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <>
        <Reader onFind={onFind} />
        <div data-own-find>
          <canvas />
        </div>
        <button type="button">Elsewhere</button>
      </>,
    ),
  );
  expect(press(host.querySelector('canvas')!)).toBe(false);
  expect(onFind).not.toHaveBeenCalled();
  expect(press(host.querySelector('button')!)).toBe(true);
  expect(onFind).toHaveBeenCalledOnce();
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('searches the side in use, or the one that has the keyboard', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const [first, second] = [vi.fn(), vi.fn()];
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <>
        <Reader onFind={first} />
        <section data-side-in-use>
          <button type="button">Its tab</button>
          <Reader onFind={second} />
        </section>
      </>,
    ),
  );
  press(document.body);
  press(host.querySelector('button')!);
  expect([first, second].map((find) => find.mock.calls.length)).toEqual([0, 2]);
  press(host.querySelector('p')!);
  expect([first, second].map((find) => find.mock.calls.length)).toEqual([1, 2]);
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
