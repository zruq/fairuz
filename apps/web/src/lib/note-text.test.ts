import { describe, expect, it } from 'vite-plus/test';
import { stripMarkdownForPreview } from './note-text.ts';

describe('stripMarkdownForPreview', () => {
  it('strips inline Markdown formatting, links, images, and headings', () => {
    expect(
      stripMarkdownForPreview('## Key **idea** with *emphasis*, ~~old~~, ==new==, `fn()`'),
    ).toBe('Key idea with emphasis, old, new, fn()');
    expect(
      stripMarkdownForPreview('See [proof](https://example.com) and ![diagram](fairuz-drawing:d1)'),
    ).toBe('See proof and diagram');
    expect(stripMarkdownForPreview('- [x] Verify [p. 12](fairuz-resource:r1#page=12)')).toBe(
      'Verify p. 12',
    );
    expect(stripMarkdownForPreview('Use `snake_case_name` here')).toBe('Use snake_case_name here');
    expect(stripMarkdownForPreview('Keep foo_bar intact')).toBe('Keep foo_bar intact');
  });

  it('unwraps inline and delimiter math while preserving currency and escaped dollars', () => {
    expect(stripMarkdownForPreview('Since $x^2 + 1 = 0$ fails on $\\mathbb{R}$')).toBe(
      'Since x^2 + 1 = 0 fails on \\mathbb{R}',
    );
    expect(stripMarkdownForPreview('By \\(f(x) = x^2\\)')).toBe('By f(x) = x^2');
    expect(stripMarkdownForPreview('Costs $15 and $30')).toBe('Costs $15 and $30');
    expect(stripMarkdownForPreview('Price is \\$20 total')).toBe('Price is $20 total');
  });

  it('skips fence/display-math/rule lines to find the first meaningful line', () => {
    expect(stripMarkdownForPreview('```\nconst x = 1;\n```')).toBe('const x = 1;');
    expect(stripMarkdownForPreview('$$\nE = mc^2\n$$')).toBe('E = mc^2');
    expect(stripMarkdownForPreview('---\n\n> Quoted line')).toBe('Quoted line');
    expect(stripMarkdownForPreview('   \n  ')).toBe('');
  });
});
