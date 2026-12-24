import { inflateSync } from 'node:zlib';
import type { ChapterLayout, InkPlace, InkPoint, InkStroke } from '@fairuz/contracts';

let made = 0;

/** For tests: a stroke across the middle of page 1, each a second after the last. */
export function inkStroke(more: Partial<InkStroke> = {}): InkStroke {
  const at = made++;
  return {
    id: `stroke-${at}`,
    pageNum: 1,
    on: null,
    kind: 'free',
    color: 'blue',
    size: 7.4,
    felt: true,
    points: Array.from({ length: 30 }, (_, i): InkPoint => [0.2 + i * 0.02, 0.5, 0.5]),
    createdAt: new Date(Date.UTC(2026, 11, 26) + at * 1000).toISOString(),
    ...more,
  };
}

/** For tests: how a window 800 pixels wide lays a chapter out. */
export const CHAPTER_LAYOUT: ChapterLayout = {
  size: 18,
  font: 'book',
  spacing: 'normal',
  ratio: 1,
  width: 800,
  windowHeight: 600,
  density: 1,
};

/** For tests: over some letters of a chapter, from the first to after the last. */
export const onLetters = (
  start: number,
  end: number,
  more: Partial<Extract<InkPlace, { in: 'chapter' }>> = {},
): InkPlace => ({
  in: 'chapter',
  part: 0,
  layout: CHAPTER_LAYOUT,
  start,
  end,
  near: { at: start, x: 0.2, y: 0.5 },
  ...more,
});

/** For tests: the color of a point of a PNG that the server made, by shares of its size. */
export function pixelAt(png: Buffer, x: number, y: number): [number, number, number] {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const raw = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  const row = Math.min(height - 1, Math.floor(y * height)) * (width * 4 + 1) + 1;
  const at = row + Math.min(width - 1, Math.floor(x * width)) * 4;
  return [raw[at]!, raw[at + 1]!, raw[at + 2]!];
}
