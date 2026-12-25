import { describe, expect, it } from 'vite-plus/test';
import { beginningOf } from './scroll-marks.tsx';
import { mathParts } from './tokens/math-label.tsx';

describe('beginningOf', () => {
  it('leaves out lists and formulas on lines of their own', () => {
    expect(beginningOf('Take **three** pieces.\n\n$$a+b$$\n\n- One $x$')).toBe(
      'Take **three** pieces. One $x$',
    );
  });

  it('leaves out nothing but those formulas', () => {
    for (const reply of [
      'She earns \\$\\(15h\\) in \\(h\\) hours and he earns \\$\\(20h\\) in all.',
      'Take \\(a\\)\\(b\\) first, then the rest, then \\(c\\)\\(d\\) at the end.',
    ]) {
      expect(beginningOf(reply)).toBe(reply);
    }
    expect(beginningOf('The identity \\[e^{i\\pi} = -1\\] - a famous one - links them.')).toBe(
      'The identity - a famous one - links them.',
    );
    expect(beginningOf('I paid $$ for it.\n\nThen $$x$$ holds.')).toBe(
      'I paid $$ for it. Then holds.',
    );
    // Not a list, though a line starts with a sign.
    expect(beginningOf('So \\(a\n+ b\\) is even.')).toBe('So \\(a + b\\) is even.');
  });

  it('ends between two words, and never in a formula or a link', () => {
    const formula = beginningOf(`${'word '.repeat(54)}$\\frac{a}{b} + c$ and so on`);
    expect(formula.length).toBeLessThanOrEqual(280);
    expect(formula.includes('$')).toBe(false);
    expect(formula.endsWith('word')).toBe(true);
    for (const tex of ['$\\text{\\$5 for each of them}$', '\\(\\frac{a + b}{c + d + e}\\)']) {
      expect(beginningOf(`${'word '.repeat(53)}${tex} and so on`)).toMatch(/word$/);
    }
    expect(beginningOf(`${'word '.repeat(54)}$a + b$-tuples and so on`)).toMatch(/word$/);
    // Half of a code is still code.
    for (const more of ['more(); ', '`more` ']) {
      const code = `Try this:\n\n\`\`\`js\nconst re = /\\((\\d+)\\)$x$/;\n${more.repeat(60)}\n\`\`\``;
      expect(mathParts(beginningOf(code))).toEqual([
        {
          words: expect.stringMatching(
            /^Try this: js const re = \/\\\(\(\\d\+\)\\\)\$x\$\/; .?more/,
          ),
        },
      ]);
    }
    // The bracket of an interval is none of a page.
    for (const interval of ['$[0, 1)$', '[0, 1)', ']0, 1[']) {
      const reply = `On ${interval} it is so, as [p. 63](x) says ${'more '.repeat(60)}`;
      expect(beginningOf(reply)).toContain(`On ${interval} it is so, as p. 63 says more more`);
    }
    // Dollar signs of prices and of code are no part of one.
    for (const start of ['A ticket costs $5.', 'Set `$HOME` first.']) {
      const words = `${start} ${'word '.repeat(49)}`;
      expect(beginningOf(`${words}$\\frac{a + b}{c + d + e}$ and so on`)).toMatch(/ word$/);
      expect(beginningOf(`${words}($\\frac{a + b}{c + d + e}$) and so on`)).toMatch(/ word \($/);
      expect(beginningOf(`${words}**$\\frac{a + b}{c + d + e}$** so`)).toMatch(/ word \*\*$/);
      expect(beginningOf(`${words}$x$ is ${'more '.repeat(20)}`)).toMatch(/ word \$x\$ is more$/);
    }
    const link = '[p. 63](fairuz-resource:res_1#page=81 "the kernel (or null space) … to zero")';
    const cited = beginningOf(`${'word '.repeat(50)}as on ${link}, and on ${link}, so that it is`);
    expect(cited).toMatch(/word as on p\. 63, and on p\. 63, so$/);
    expect(beginningOf(`${'word '.repeat(55)}[p. 63] it is`).endsWith('word')).toBe(true);
  });
});
