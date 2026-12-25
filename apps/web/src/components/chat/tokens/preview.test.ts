import { describe, expect, it } from 'vite-plus/test';
import { chaptersNear } from './preview.tsx';

const toc = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].flatMap((title, i) => [
  { title, level: 1, pageNum: i * 10 + 1 },
  { title: `${title}.1`, level: 2, pageNum: i * 10 + 3 },
]);

describe('chapters shown for a PDF', () => {
  it('are those around the last page read', () => {
    const shown = chaptersNear({ toc, lastPage: 34 });
    expect(shown.map((c) => c.title)).toEqual(['Three', 'Four', 'Five', 'Six']);
    expect(shown.find((c) => c.here)?.title).toBe('Four');
  });

  it('are the first ones before it is read, and none without an outline', () => {
    const shown = chaptersNear({ toc, lastPage: null });
    expect(shown.map((c) => c.title)).toEqual(['One', 'Two', 'Three', 'Four']);
    expect(shown.some((c) => c.here)).toBe(false);
    expect(chaptersNear({ toc: [], lastPage: 3 })).toEqual([]);
  });
});
