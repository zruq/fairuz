import { expect, it } from 'vite-plus/test';
import { withoutEscapes } from './markdown-parts.ts';

it('shows what an editor saved as it was typed, and leaves formulas, code and all else', () => {
  for (const [saved, typed] of [
    [String.raw`Use x\_1, 3 \* 4 and \[brackets]`, 'Use x_1, 3 * 4 and [brackets]'],
    [String.raw`It costs \$5 or \$6`, 'It costs $5 or $6'],
    [
      String.raw`A set $\{x\_1\}$ and ${'`'}a\_b${'`'}`,
      String.raw`A set $\{x\_1\}$ and ${'`'}a\_b${'`'}`,
    ],
    ['**Always** [here](https://a.example/b)', '**Always** [here](https://a.example/b)'],
    [String.raw`C:\new`, String.raw`C:\new`],
    ['By June.\\\nMostly verbs.', 'By June.\nMostly verbs.'],
  ] as const) {
    expect(withoutEscapes(saved), saved).toBe(typed);
  }
});
