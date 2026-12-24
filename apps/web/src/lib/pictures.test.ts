import { describe, expect, it } from 'vite-plus/test';
import { limitsFor, pagesOf, pictureType } from './pictures.ts';

const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

describe('pictures', () => {
  it('knows a picture by what is inside', () => {
    expect(pictureType(bytes('\u00ff\u00d8\u00ff\u00e0'))).toBe('jpeg');
    expect(pictureType(bytes('\u0089PNG\r\n'))).toBe('png');
    expect(pictureType(bytes('\0\0\0\u0018ftypheic\0\0\0\0mif1heic'))).toBe('heic');
    expect(pictureType(bytes('\0\0\0\u0018ftypmif1\0\0\0\0mif1heic'))).toBe('heic');
    expect(pictureType(bytes('\0\0\0\u001cftypmif1\0\0\0\0mif1avif'))).toBe('avif');
    expect(pictureType(bytes('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(pictureType(bytes('GIF89a'))).toBe('other');
  });

  it('keeps a photo or a phone screenshot on one page', () => {
    expect(pagesOf(3000, 4000)).toEqual([{ top: 0, height: 4000 }]);
    expect(pagesOf(1080, 2640)).toEqual([{ top: 0, height: 2640 }]);
    expect(pagesOf(8000, 1000)).toEqual([{ top: 0, height: 1000 }]);
  });

  it('cuts a very tall screenshot into pages that overlap a little and leave nothing out', () => {
    for (const height of [2701, 3055, 9000, 30_000]) {
      const pages = pagesOf(1080, height);
      expect(pages.length).toBeGreaterThan(1);
      expect(pages[0]?.top).toBe(0);
      const last = pages.at(-1)!;
      expect(last.top + last.height).toBe(height);
      for (const [i, page] of pages.slice(1).entries()) {
        const before = pages[i]!;
        const overlap = before.top + before.height - page.top;
        expect(overlap).toBeGreaterThanOrEqual(page.height * 0.049);
      }
    }
    expect(pagesOf(1080, 9000)).toHaveLength(7);
  });

  it('shares out the room when there are many photos', () => {
    const photos = (count: number, name = 'a.jpg') =>
      Array.from({ length: count }, () => ({ name, size: 4_000_000 }));
    expect(limitsFor(photos(50))).toMatchObject({ maxPixels: 24_000_000, maxBytes: Infinity });
    expect(limitsFor(photos(100))).toMatchObject({ maxPixels: 8_000_000, maxBytes: 2_000_000 });
    // Never too small to read.
    expect(limitsFor(photos(300)).maxPixels).toBe(3_000_000);
    // These grow when they become JPEGs.
    expect(limitsFor(photos(50, 'a.HEIC')).maxBytes).toBe(4_000_000);
  });
});
