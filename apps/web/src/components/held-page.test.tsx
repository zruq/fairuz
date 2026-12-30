// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { HeldPage, HoldsNoPage, useHeldPages, useHoldsPage } from './held-page.tsx';

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
});
afterEach(() => {
  close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  expect(useHeldPages.getState().count).toBe(0);
});

function Page({ name, isLoading = false }: { name: string; isLoading?: boolean }) {
  useHoldsPage(isLoading);
  return (
    <div>
      {isLoading ? 'Opening' : name}
      <input />
      <canvas />
    </div>
  );
}

function open(first: ReactNode, key = 'a') {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  const show = (pageKey: string, page: ReactNode, place = 'p') =>
    act(() =>
      root.render(
        <HeldPage pageKey={pageKey} place={place}>
          {page}
        </HeldPage>,
      ),
    );
  show(key, first);
  return {
    host,
    show,
    /** What somebody sees: the still, while there is one. */
    seen: () => {
      const still = host.querySelector<HTMLElement>('[data-still]');
      const held = host.querySelector('[data-held]');
      expect(still === null).toBe(held === null);
      return (still ?? host).textContent;
    },
  };
}
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('keeps the last page on the screen until the next one has loaded', async () => {
  const t = open(<Page key="a" name="A" />);
  t.host.querySelector('input')!.value = 'typed';
  const canvas = t.host.querySelector('canvas')!;
  t.show('b', <Page key="b" name="B" isLoading />);
  expect(t.seen()).toBe('A');
  const still = t.host.querySelector<HTMLElement>('[data-still]')!;
  expect([still.inert, still.hidden, still.querySelector('input')!.value]).toEqual([
    true,
    false,
    'typed',
  ]);
  // The thing itself: a copy would be empty.
  expect(still.querySelector('canvas')).toBe(canvas);
  expect(useHeldPages.getState().count).toBe(1);
  await later(1000);
  expect(t.seen()).toBe('A');

  t.show('b', <Page key="b" name="B" />);
  await later(200);
  expect(t.seen()).toBe('B');
  expect(useHeldPages.getState().count).toBe(0);
});

it('goes on at once to a page that has nothing to load', () => {
  const t = open(<Page key="a" name="A" />);
  t.show('b', <Page key="b" name="B" />);
  expect(t.seen()).toBe('B');
  const small = (
    <HoldsNoPage>
      <Page name="C" isLoading />
    </HoldsNoPage>
  );
  t.show('c', small);
  expect(t.seen()).toBe('Opening');
});

it('ends on the page that was asked for last, whatever the ones before still load', async () => {
  const t = open(<Page key="a" name="A" />);
  t.show('b', <Page key="b" name="B" isLoading />);
  t.show('c', <Page key="c" name="C" isLoading />);
  expect(t.seen()).toBe('A');
  await later(200);
  expect(t.seen()).toBe('A');
  t.show('d', <Page key="d" name="D" />);
  expect(t.seen()).toBe('D');
  // And back to where they were.
  t.show('e', <Page key="e" name="E" isLoading />);
  t.show('d', <Page key="d2" name="D" />);
  expect(t.seen()).toBe('D');
});

it('shows a page as it is when that takes too long, and leaves another place alone', async () => {
  const t = open(<Page key="a" name="A" />);
  t.show('b', <Page key="b" name="B" isLoading />);
  await later(4900);
  expect(t.seen()).toBe('A');
  await later(200);
  expect(t.seen()).toBe('Opening');
  t.show('c', <Page key="c" name="C" isLoading />, 'another project');
  expect(t.seen()).toBe('Opening');
});

it('holds a page for what loads in a page within it', async () => {
  const inner = (key: string, isLoading: boolean) => (
    <HeldPage pageKey={key} place={key}>
      <Page key={key} name={key.toUpperCase()} isLoading={isLoading} />
    </HeldPage>
  );
  const t = open(inner('a', false));
  t.show('b', inner('b', true));
  expect(t.seen()).toBe('A');
  t.show('b', inner('b', false));
  await later(200);
  expect(t.seen()).toBe('B');
});
