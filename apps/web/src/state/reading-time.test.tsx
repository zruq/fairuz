// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { saveAllEditors } from './autosave.ts';
import { useReadingTime, useWorkTime } from './reading-time.ts';

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
});
afterEach(() => {
  close();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Client = Parameters<typeof useReadingTime>[0];

/** The time with each page that the server heard of. */
function reading() {
  const times: Record<number, number> = {};
  const client: Client = {
    recordReading: ({ pageNum, seconds }) => {
      times[pageNum] = (times[pageNum] ?? 0) + seconds;
      return Promise.resolve(true);
    },
  };
  const Page = ({ page, isRead }: { page: number; isRead: boolean }) => {
    useReadingTime(isRead ? client : null, 'book', page);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  const show = (page: number, isRead = true) =>
    act(() => root.render(<Page page={page} isRead={isRead} />));
  close = () => act(() => root.unmount());
  const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
  return { times, show, wait };
}

it('counts the time with each page, and not those passed on the way', async () => {
  const { times, show, wait } = reading();
  show(1);
  await wait(40);
  show(2);
  await wait(2);
  show(3);
  await wait(10);
  // Another file is in focus.
  show(3, false);
  await wait(60);
  expect(times).toEqual({ 1: 40, 3: 10 });
});

it('stops when nobody is there, whatever scrolls by itself, and goes on with a sign of them', async () => {
  const { times, show, wait } = reading();
  show(1);
  await wait(3600);
  expect(times).toEqual({ 1: 300 });
  const part = document.body.appendChild(document.createElement('div'));
  part.dispatchEvent(new Event('scroll'));
  await wait(30);
  expect(times).toEqual({ 1: 300 });
  // Also where something handles it on the way.
  part.addEventListener('wheel', (e) => e.stopPropagation());
  part.dispatchEvent(new Event('wheel', { bubbles: true }));
  part.remove();
  await wait(40);
  // Saved as soon as the window is hidden: it can stay so until tomorrow.
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await wait(1);
  expect(times).toEqual({ 1: 340 });
  await wait(60);
  expect(times).toEqual({ 1: 340 });
});

it('has the rest saved before the window closes, once', async () => {
  const { times, show, wait } = reading();
  show(1);
  await wait(12);
  await saveAllEditors();
  close();
  close = () => {};
  expect(times).toEqual({ 1: 12 });
});

it('counts the time at work with the tutor for the part and the try it was', async () => {
  const times: Record<string, number> = {};
  const client: Parameters<typeof useWorkTime>[0] = {
    recordWorkTime: async ({ partId, round, seconds }) => {
      times[`${partId} ${round}`] = (times[`${partId} ${round}`] ?? 0) + seconds;
    },
  };
  type At = Parameters<typeof useWorkTime>[1];
  const Work = ({ at }: { at: At }) => {
    useWorkTime(client, at);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  // A new object each time, as it comes with every change of the work.
  const show = (partId: string | null, round = 0) =>
    act(() =>
      root.render(
        <Work
          at={partId ? { source: { kind: 'plugin_item', id: 'plan' }, partId, round } : null}
        />,
      ),
    );
  close = () => act(() => root.unmount());
  const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
  show('a');
  await wait(20);
  show('a');
  await wait(20);
  show('a', 1);
  await wait(5);
  // At something else.
  show(null);
  await wait(60);
  show('b');
  await wait(3600);
  expect(times).toEqual({ 'a 0': 40, 'a 1': 5, 'b 0': 300 });
});
