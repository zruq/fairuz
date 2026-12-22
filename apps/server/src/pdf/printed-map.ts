import { inflateSync } from 'node:zlib';
import type { DrawnPaper } from '@fairuz/contracts';

export interface Pixels {
  /** Red, green and blue of each, and `channels - 3` more. */
  data: Uint8Array;
  channels: number;
  width: number;
  height: number;
}

const COLUMNS = 96;
const MOST_ROWS = 410;
/** How far the pixels of a cell are from each other, for each step from empty to full. */
const STEP = 6;

/**
 * How much is printed where on a page or a picture (`DrawnPaper`). What counts is how much the
 * pixels of a cell differ, so an even grey is as empty as white paper.
 */
export function printedOn({ data, channels, width, height }: Pixels): Omit<DrawnPaper, 'picture'> {
  const aspect = height / width;
  const rows = Math.max(1, Math.min(MOST_ROWS, Math.round(COLUMNS * aspect)));
  let cells = '';
  for (let row = 0; row < rows; row++) {
    const top = Math.floor((row * height) / rows);
    const bottom = Math.max(top + 1, Math.floor(((row + 1) * height) / rows));
    for (let column = 0; column < COLUMNS; column++) {
      const left = Math.floor((column * width) / COLUMNS);
      const right = Math.max(left + 1, Math.floor(((column + 1) * width) / COLUMNS));
      let [count, sum, squares] = [0, 0, 0];
      for (let y = top; y < Math.min(bottom, height); y++) {
        for (let x = left; x < Math.min(right, width); x++) {
          const at = (y * width + x) * channels;
          const light = 0.3 * data[at]! + 0.59 * data[at + 1]! + 0.11 * data[at + 2]!;
          count += 1;
          sum += light;
          squares += light * light;
        }
      }
      const mean = count ? sum / count : 0;
      const apart = count ? Math.sqrt(Math.max(0, squares / count - mean * mean)) : 0;
      cells += Math.min(9, Math.round(apart / STEP));
    }
  }
  return { aspect, columns: COLUMNS, cells };
}

const PNG_START = 8;

/** The pixels of a PNG as Chromium writes one: 8 bits, with or without alpha, not interlaced. */
export function pixelsOf(png: Buffer): Pixels {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const channels = { 2: 3, 6: 4 }[png[25]!];
  if (png[24] !== 8 || !channels || png[28] !== 0) throw new Error('Not a PNG of 8 bits in color');
  const pieces: Buffer[] = [];
  for (let at = PNG_START; at + 8 <= png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    if (type === 'IDAT') pieces.push(png.subarray(at + 8, at + 8 + length));
    if (type === 'IEND') break;
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(pieces));
  const stride = width * channels;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? data[to + i - channels]! : 0;
      const up = y > 0 ? data[to + i - stride]! : 0;
      const corner = y > 0 && i >= channels ? data[to + i - stride - channels]! : 0;
      data[to + i] = raw[from + i]! + unfiltered(filter, left, up, corner);
    }
  }
  return { data, channels, width, height };
}

/** What a PNG left out of a byte, by the bytes around it. */
function unfiltered(filter: number, left: number, up: number, corner: number): number {
  switch (filter) {
    case 1:
      return left;
    case 2:
      return up;
    case 3:
      return (left + up) >> 1;
    case 4: {
      const guess = left + up - corner;
      const [a, b, c] = [guess - left, guess - up, guess - corner].map(Math.abs) as [
        number,
        number,
        number,
      ];
      if (a <= b && a <= c) return left;
      return b <= c ? up : corner;
    }
    default:
      return 0;
  }
}
