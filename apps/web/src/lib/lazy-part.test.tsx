// @vitest-environment jsdom
import { act, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { lazyPart } from './lazy-part.tsx';

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));

function Counter({ name }: { name: string }) {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{`${name} ${count}`}</button>;
}

it('is drawn at once when it is loaded, and stays the same one while it is on screen', async () => {
  const Part = lazyPart(() => Promise.resolve(Counter));
  const show = async (host: HTMLElement, root = createRoot(host), name = 'a') => {
    await act(async () => {
      root.render(
        <Suspense fallback="Opening">
          <Part name={name} />
        </Suspense>,
      );
    });
    return root;
  };
  const first = document.createElement('div');
  const root = await show(first);
  expect(first.textContent).toBe('a 0');
  act(() => first.querySelector('button')!.click());
  await show(first, root, 'b');
  expect(first.textContent).toBe('b 1');

  const second = document.createElement('div');
  act(() =>
    createRoot(second).render(
      <Suspense fallback="Opening">
        <Part name="c" />
      </Suspense>,
    ),
  );
  expect(second.textContent).toBe('c 0');
});
