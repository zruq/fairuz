import { describe, expect, it } from 'vite-plus/test';
import { emptyParts, latexOutline, partAt, rowsOnLines, wholeSelection } from './latex-source.ts';

/** The caret is `|` in the texts of these tests. */
const at = (text: string) => ({ source: text.replace('|', ''), caret: text.indexOf('|') });
const inner = (text: string) => {
  const { source, caret } = at(text);
  const part = partAt(latexOutline(source), caret);
  return part && source.slice(part.from, part.to);
};
const closed = (source: string) =>
  latexOutline(source)
    .closers.toReversed()
    .reduce(
      (text, { at: to, text: closer }) => text.slice(0, to) + closer + text.slice(to),
      source,
    );

describe('reading LaTeX as it is written', () => {
  it('finds the part the caret is in', () => {
    expect(inner('\\frac{a|}{b}')).toBe('a');
    expect(inner('\\frac{a}{\\sqrt{|b}}')).toBe('b');
    expect(inner('\\begin{pmatrix} a & b| \\\\ c \\end{pmatrix}')).toBe(' b ');
    expect(inner('a| + {b}')).toBeNull();
    expect(inner('\\{a|\\}')).toBeNull();
  });

  it('knows what is missing for everything to be closed', () => {
    expect(closed('\\sqrt{\\frac{a')).toBe('\\sqrt{\\frac{a}}');
    expect(closed('\\left(\\sqrt{a')).toBe('\\left(\\sqrt{a}\\right.');
    expect(closed('\\left(\\sqrt{a \\right)')).toBe('\\left(\\sqrt{a }\\right)');
    expect(closed('\\begin{cases} a & \\text{b')).toBe('\\begin{cases} a & \\text{b}\\end{cases}');
    expect(closed('a \\{ b')).toBe('a \\{ b');
    expect(latexOutline('a} + b').stray).toMatchObject({ from: 1 });
  });

  it('does not take what follows for the name of a \\ that was just typed', () => {
    expect(latexOutline('\\sqrt{\\}').closers).toHaveLength(1);
    expect(latexOutline('\\sqrt{\\}', 7).closers).toHaveLength(0);
  });

  it('finds what is still to be filled in', () => {
    const empty = (source: string) => emptyParts(source, latexOutline(source)).length;
    expect(empty('\\frac{}{}')).toBe(2);
    expect(empty('\\frac{a}{}')).toBe(1);
    expect(empty('\\sqrt[3]{}')).toBe(1);
    expect(empty('x^{}')).toBe(1);
    // Braces that are there to be empty.
    expect(empty('{}^2 a{}b')).toBe(0);
    expect(empty('\\begin{pmatrix} & \\\\ & \\end{pmatrix}')).toBe(4);
    expect(empty('\\begin{pmatrix} a & b \\\\ \\end{pmatrix}')).toBe(0);
    expect(empty('\\begin{aligned} & a \\end{aligned}')).toBe(0);
  });

  it('widens a selection that cuts a command in two', () => {
    const source = 'a + \\frac{b}{c} + x^{2}';
    const whole = (start: number, end: number) => {
      const selected = wholeSelection(source, latexOutline(source), { start, end });
      return source.slice(selected.start, selected.end);
    };
    expect(whole(0, 10)).toBe('a + \\frac{b}{c}');
    expect(whole(10, 18)).toBe('\\frac{b}{c} + ');
    expect(whole(10, 11)).toBe('b');
    expect(whole(18, 21)).toBe('x^{2}');
    expect(whole(0, 3)).toBe('a +');
  });

  it('puts each row on a line of its own', () => {
    expect(rowsOnLines('A = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix} x')).toBe(
      'A = \\begin{pmatrix}\n1 & 2 \\\\\n3 & 4\n\\end{pmatrix} x',
    );
    expect(rowsOnLines('\\begin{array}{cc} a\\ & b \\\\[2pt] c \\end{array}')).toBe(
      '\\begin{array}{cc}\na\\ & b \\\\[2pt]\nc\n\\end{array}',
    );
    expect(rowsOnLines('\\frac{a}{b}')).toBe('\\frac{a}{b}');
  });
});
