import type { NativeImage, WebContents } from 'electron';
import { expect, it } from 'vite-plus/test';
import { redFirst } from './cover.ts';
import { LastLook } from './last-look.ts';

const image = (blue: number, isEmpty = false) =>
  ({
    isEmpty: () => isEmpty,
    getSize: () => ({ width: 1, height: 1 }),
    toBitmap: () => Buffer.from([blue, 2, 3, 255]),
  }) as NativeImage;
const page = (...taken: Array<Promise<NativeImage>>): Pick<WebContents, 'capturePage'> => ({
  capturePage: () => taken.shift()!,
});

it('is there for the next page, once', async () => {
  const look = new LastLook();
  expect(look.take()).toBeNull();
  await look.keep(page(Promise.resolve(image(1))));
  expect(look.take()).toEqual({ width: 1, height: 1, pixels: Buffer.from([1, 2, 3, 255]) });
  expect(look.take()).toBeNull();
});

it('is the last one that was asked for, also when there is none of that', async () => {
  const look = new LastLook();
  await look.keep(page(Promise.resolve(image(1))));
  await look.keep(page(Promise.reject(new Error('No.')))).catch(() => undefined);
  expect(look.take()).toBeNull();
});

it('does not come back with a picture that took too long', async () => {
  const look = new LastLook();
  const slow = Promise.withResolvers<NativeImage>();
  const keeping = look.keep(page(slow.promise));
  // The next page did not wait for it, and the one after that must not get it.
  expect(look.take()).toBeNull();
  slow.resolve(image(1));
  await keeping;
  expect(look.take()).toBeNull();
});

it('is nothing where the picture is empty', async () => {
  const look = new LastLook();
  await look.keep(page(Promise.resolve(image(1, true))));
  expect(look.take()).toBeNull();
});

it('has its colors in the order of a canvas, also when it is a part of a bigger buffer', () => {
  const pixels = Buffer.from([0, 1, 2, 3, 4, 250, 200, 150, 255]).subarray(1);
  expect([...redFirst(pixels)]).toEqual([3, 2, 1, 4, 150, 200, 250, 255]);
});
