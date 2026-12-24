import { describe, expect, it } from 'vite-plus/test';
import { eachOnItsLine } from './note-start.ts';

describe('what a note begins with', () => {
  it('keeps the lines apart', () => {
    expect(eachOnItsLine('71\n80\n94')).toBe('71\n\n80\n\n94');
    expect(eachOnItsLine('Write these in words:\n71\n\n80')).toBe(
      'Write these in words:\n\n71\n\n80',
    );
  });

  it('takes a formula on one line for a line', () => {
    expect(eachOnItsLine('$$x^2$$\n71\n80')).toBe('$$x^2$$\n\n71\n\n80');
    expect(eachOnItsLine('$$1+1$$ =\n$$2+2$$ =\n71')).toBe('$$1+1$$ =\n\n$$2+2$$ =\n\n71');
    expect(eachOnItsLine('$$\nx = 1 $$\n\n71\n80')).toBe('$$\nx = 1 $$\n\n71\n\n80');
  });

  it('leaves lists, tables, code and formulas alone', () => {
    for (const markdown of [
      '- 71\n- 80',
      '1. First\n2. Second',
      '| a | b |\n| - | - |\n| 1 | 2 |',
      '```\na\nb\n```',
      '$$\nx = 1\ny = 2\n$$',
      '# Numbers\nIn words:',
    ]) {
      expect(eachOnItsLine(markdown)).toBe(markdown);
    }
  });
});
