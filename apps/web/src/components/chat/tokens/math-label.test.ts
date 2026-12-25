import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vite-plus/test';
import { MathLabel, mathParts } from './math-label.tsx';

describe('a name with formulas in it', () => {
  it('takes only formulas for formulas, not prices', () => {
    expect(mathParts('Why is $x^2$ **even**?')).toEqual([
      { words: 'Why is ' },
      { tex: 'x^2' },
      { words: ' even?' },
    ]);
    expect(mathParts('$$\\int f$$ or \\(g\\)')).toEqual([
      { words: '' },
      { tex: '\\int f' },
      { words: ' or ' },
      { tex: 'g' },
      { words: '' },
    ]);
    expect(mathParts('A $5 coffee and a $7 tea')).toEqual([{ words: 'A $5 coffee and a $7 tea' }]);
    expect(mathParts('It costs \\$5')).toEqual([{ words: 'It costs $5' }]);
  });

  it('keeps a dollar sign in a formula as LaTeX', () => {
    expect(mathParts('Pay $\\text{for \\$5}$ or $$\\$7$$')).toEqual([
      { words: 'Pay ' },
      { tex: '\\text{for \\$5}' },
      { words: ' or ' },
      { tex: '\\$7' },
      { words: '' },
    ]);
  });

  it('keeps quotes in a formula as LaTeX, though they look like code', () => {
    expect(mathParts("Is `x` in $\\text{``a'' or ``b''}$?")).toEqual([
      { words: 'Is x in ' },
      { tex: "\\text{``a'' or ``b''}" },
      { words: '?' },
    ]);
  });

  it('takes each formula for itself, whatever is before and after it', () => {
    const formulas = (text: string) =>
      mathParts(text).flatMap((part) => ('tex' in part ? [part.tex] : []));
    expect(formulas('\\(a\\)\\(b\\)\\(c\\)')).toEqual(['a', 'b', 'c']);
    expect(formulas('It is sold (for $10) with $$p=10$$ ($q$ falls)')).toEqual(['p=10', 'q']);
    expect(formulas("$\\text{``a''}$ and $\\text{``b''}$")).toEqual([
      "\\text{``a''}",
      "\\text{``b''}",
    ]);
    expect(formulas('So $a\n+ b$ is')).toEqual(['a + b']);
    expect(mathParts('Is \\\\(x\\\\) or \\\\\\[y\\\\] \\$5?')).toEqual([
      { words: 'Is \\(x\\) or \\[y\\] $5?' },
    ]);
    expect(mathParts("$\\text{`a'}$ and `co$t$`")).toEqual([
      { words: '' },
      { tex: "\\text{`a'}" },
      { words: ' and co$t$' },
    ]);
  });

  it('shows the source of a formula that cannot be drawn', () => {
    const drawn = (text: string) => renderToStaticMarkup(createElement(MathLabel, { text }));
    // KaTeX throws at the doubled braces, whatever it is told.
    expect(drawn('Why $\\begin{array}{{cc}} a & b \\end{array}$?')).toBe(
      'Why <bdi dir="ltr" class="font-mono">\\begin{array}{{cc}} a &amp; b \\end{array}</bdi>?',
    );
    expect(drawn('Why $x^2$?')).toContain('class="katex"');
  });

  it('leaves code, and what only looks like a mark, as it is', () => {
    expect(mathParts('Use `a[0](b)` and `\\_` in C#, if 5 > 3')).toEqual([
      { words: 'Use a[0](b) and \\_ in C#, if 5 > 3' },
    ]);
    expect(mathParts('## Rings\n> and *fields*')).toEqual([{ words: 'Rings and fields' }]);
    expect(mathParts('> So\n>\n> ```js\n> a = 1;\n> b = 2;\n> ```')).toEqual([
      { words: 'So js a = 1; b = 2;' },
    ]);
    // A `>` of its own in code is none of a quote.
    expect(mathParts('Why?\n\n```jsx\n<a\n  b={c}\n>\n  Go\n</a>\n```')).toEqual([
      { words: 'Why? jsx <a b={c} > Go </a>' },
    ]);
    // Code in a list, with backticks and an empty line in it.
    const inList = '12. What?\n    ```js\n    a = `b`;\n\n    log(`c ${a}`);\n    ```';
    expect(mathParts(inList)).toEqual([{ words: '12. What? js a = `b`; log(`c ${a}`);' }]);
    expect(mathParts('It costs $5\nwith `npm` or 10$.')).toEqual([
      { words: 'It costs ' },
      { tex: '5 with `npm` or 10' },
      { words: '.' },
    ]);
    // The text may be cut off before the code ends.
    const code = 'const re = /\\((\\d+)\\)\\.$x$/;';
    for (const fenced of [`\`\`\`js\n${code}`, `~~~js\n${code}\n~~~`]) {
      expect(mathParts(`Why?\n\n${fenced}`)).toEqual([{ words: `Why? js ${code}` }]);
    }
  });

  it('reads links and escaped characters as their words', () => {
    const cited = 'On \\[0, 1] use snake\\_case, [p. 63](fairuz-resource:r#page=81) and [p. 4]';
    expect(mathParts(cited)).toEqual([{ words: 'On [0, 1] use snake_case, p. 63 and p. 4' }]);
    expect(mathParts('On [0, 1), see [p. 63](fairuz-resource:r#page=81)')).toEqual([
      { words: 'On [0, 1), see p. 63' },
    ]);
    // As the message box saves what is typed, line breaks too.
    expect(mathParts('- Why?\\\n  I tried')).toEqual([{ words: '- Why? I tried' }]);
    expect(mathParts('1\\) Is a \\=\\= b, or 2\\. a \\- b?')).toEqual([
      { words: '1) Is a == b, or 2. a - b?' },
    ]);
    expect(mathParts('See [p. 63](fairuz-resource:r#page=81 "costs $5 (or $x$)").')).toEqual([
      { words: 'See p. 63.' },
    ]);
  });
});
