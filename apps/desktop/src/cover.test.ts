// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { coverWith, passLook } from './cover.ts';

const look = () => ({ width: 2, height: 1, pixels: new Uint8Array(8) });
const pictures = () => document.querySelectorAll('html > canvas').length;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  // What the browser of these tests does not have.
  vi.stubGlobal('ImageData', class {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  HTMLCanvasElement.prototype.getContext = (() => ({ putImageData: () => undefined })) as never;
  HTMLCanvasElement.prototype.animate = (() => ({ finished: Promise.resolve() })) as never;
});
afterEach(() => {
  for (const canvas of document.querySelectorAll('canvas')) canvas.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('is there from the start until the page takes it off', async () => {
  passLook();
  const uncover = coverWith(look);
  expect(pictures()).toBe(1);
  uncover!();
  uncover!();
  await vi.advanceTimersByTimeAsync(0);
  expect(pictures()).toBe(0);
});

it('shows a picture only after a page that passed it on, and takes it in any case', () => {
  const take = vi.fn(look);
  expect(coverWith(take)).toBeNull();
  expect(take).toHaveBeenCalledOnce();
  passLook();
  // Without one, the next page does not show it either.
  expect(coverWith(() => null)).toBeNull();
  expect(coverWith(take)).toBeNull();
  expect(pictures()).toBe(0);
});

it('takes the picture also on an error page, which has no storage', () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const refused = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Access is denied for this document.');
  });
  const take = vi.fn(look);
  expect(coverWith(take)).toBeNull();
  expect(take).toHaveBeenCalledOnce();
  refused.mockRestore();
  said.mockRestore();
});

it('goes by itself when the page never takes it off', async () => {
  passLook();
  coverWith(look);
  await vi.advanceTimersByTimeAsync(2_900);
  expect(pictures()).toBe(1);
  await vi.advanceTimersByTimeAsync(200);
  expect(pictures()).toBe(0);
});

it('does not keep the page from starting when it can not be shown', () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  passLook();
  vi.stubGlobal(
    'ImageData',
    class {
      constructor() {
        throw new Error('It is too small.');
      }
    },
  );
  expect(coverWith(look)).toBeNull();
  expect([pictures(), said.mock.calls.length]).toEqual([0, 1]);
  said.mockRestore();
});
