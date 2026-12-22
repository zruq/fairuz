import { deflateRawSync } from 'node:zlib';
import type { ReadLines } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { packLines, unpackLines } from './page-reader/packed-lines.ts';

it('gives the lines of a page back as they were', () => {
  const lines: ReadLines = [[['كتاب', 0.1, 0.2, 0.3, 0.05]], [['page', 0, 0, 1, 1]]];
  expect(unpackLines(packLines(lines))).toEqual(lines);
});

it('unpacks no more than a page can have, whatever a backup says', () => {
  const huge = deflateRawSync(`[${' '.repeat(20 * 1024 * 1024)}]`);
  expect(huge.length).toBeLessThan(100_000);
  expect(unpackLines(huge)).toBeNull();
});

it('gives nothing for what cannot be read', () => {
  expect(unpackLines(new Uint8Array([1, 2, 3]))).toBeNull();
});
