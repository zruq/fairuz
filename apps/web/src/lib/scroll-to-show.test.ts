import { describe, expect, it } from 'vite-plus/test';
import { scrollToShow } from './scroll-to-show.ts';

describe('scrollToShow', () => {
  it('leaves what is in view alone, centres what fits, and starts long passages at the top', () => {
    expect(scrollToShow({ start: 100, size: 50 }, 600)).toBe(0);
    expect(scrollToShow({ start: 900, size: 100 }, 600)).toBe(650);
    expect(scrollToShow({ start: -300, size: 100 }, 600)).toBe(-550);
    expect(scrollToShow({ start: 200, size: 900 }, 600)).toBe(176);
  });
});
