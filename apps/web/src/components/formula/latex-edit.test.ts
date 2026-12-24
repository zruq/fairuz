import katex from 'katex';
import { describe, expect, it } from 'vite-plus/test';
import { findCommands, LATEX_COMMANDS } from './latex-commands.ts';
import {
  closeBrace,
  commandBefore,
  deleteBraces,
  insertCommand,
  type LatexEdit,
  newRow,
  nextStop,
  openBrace,
  pastedLatex,
  previousStop,
  type Selected,
} from './latex-edit.ts';
import { readLatex } from './latex-reading.ts';
import { latexOutline } from './latex-source.ts';

/** The caret is `|` in the texts of these tests, or a selection between two. */
function parse(text: string): { source: string; selected: Selected } {
  const start = text.indexOf('|');
  const end = text.lastIndexOf('|');
  return {
    source: text.replaceAll('|', ''),
    selected: { start, end: end === start ? start : end - 1 },
  };
}
function after(source: string, edit: LatexEdit | null): string | null {
  if (!edit) return null;
  const text = source.slice(0, edit.from) + edit.text + source.slice(edit.to);
  const { start, end } = edit.select;
  return start === end
    ? `${text.slice(0, start)}|${text.slice(start)}`
    : `${text.slice(0, start)}|${text.slice(start, end)}|${text.slice(end)}`;
}
type Edit = (source: string, selected: Selected) => LatexEdit | null;
const edited = (edit: Edit, text: string) => {
  const { source, selected } = parse(text);
  return after(source, edit(source, selected));
};
const stop = (go: typeof nextStop, text: string) => {
  const { source, selected } = parse(text);
  const to = go(source, latexOutline(source), selected.end);
  return to === null ? null : `${source.slice(0, to)}|${source.slice(to)}`;
};

describe('writing LaTeX', () => {
  it('closes a brace at once, unless it would leave out what follows', () => {
    expect(edited(openBrace, 'x^|')).toBe('x^{|}');
    expect(edited(openBrace, 'x^| + 1')).toBe('x^{|} + 1');
    expect(edited(openBrace, 'x^|ab')).toBeNull();
    expect(edited(openBrace, 'x^|ab|')).toBe('x^{|ab|}');
  });

  it('goes past a closing brace that is there, unless one is missing', () => {
    const close: Edit = (source, selected) => closeBrace(source, latexOutline(source), selected);
    expect(edited(close, '\\sqrt{a|}')).toBe('\\sqrt{a}|');
    expect(edited(close, '\\sqrt{\\frac{a|}')).toBeNull();
    expect(edited(close, '\\sqrt{a}|')).toBeNull();
  });

  it('goes past a brace whatever else is still open', () => {
    const close: Edit = (source, selected) => closeBrace(source, latexOutline(source), selected);
    expect(edited(close, '\\begin{pmatrix|}')).toBe('\\begin{pmatrix}|');
    expect(edited(close, '\\begin{pmatrix} 1 \\end{pmatrix|}')).toBe(
      '\\begin{pmatrix} 1 \\end{pmatrix}|',
    );
    expect(edited(close, '\\left( \\sqrt{x|}')).toBe('\\left( \\sqrt{x}|');
    // This one closes the root, and the other one the fraction.
    expect(edited(close, '\\frac{\\sqrt{a|}')).toBeNull();
  });

  it('writes \\{ and \\} as the signs they are', () => {
    expect(edited(openBrace, 'x \\in \\|')).toBeNull();
    expect(edited(openBrace, 'a \\\\|')).toBe('a \\\\{|}');
    const source = '\\sum_{x \\in \\{1,2\\} f(x)';
    const caret = source.indexOf('} f');
    expect(closeBrace(source, latexOutline(source), { start: caret, end: caret })).toBeNull();
  });

  it('gives exactly what is typed, key by key', () => {
    const typed = (latex: string) => {
      let source = '';
      let caret = 0;
      for (const key of latex) {
        const selected = { start: caret, end: caret };
        const edit =
          key === '{'
            ? openBrace(source, selected)
            : key === '}'
              ? closeBrace(source, latexOutline(source), selected)
              : null;
        const { from, to, text } = edit ?? { from: caret, to: caret, text: key };
        source = source.slice(0, from) + text + source.slice(to);
        caret = edit?.select.end ?? caret + 1;
      }
      return source;
    };
    for (const latex of [
      ...LATEX_COMMANDS.flatMap(({ insert, sample }) => [insert.replace('|', 'x'), sample]),
      '\\sum_{x \\in \\{1,2\\}} \\left\\{ \\frac{x^{2}}{\\sqrt[3]{y}} \\right.',
      '\\begin{array}{c@{}c} \\{a\\} & {b} \\\\{c} \\end{array}',
      '\\left( \\begin{cases} \\text{if } x_{1} \\\\ y \\end{cases} \\right) \\}\\{',
    ]) {
      expect(typed(latex)).toBe(latex);
    }
  });

  it('deletes two braces with nothing between them', () => {
    expect(edited(deleteBraces, 'x^{|}')).toBe('x^|');
    expect(edited(deleteBraces, 'x^{a|}')).toBeNull();
    expect(edited(deleteBraces, '\\{|}')).toBeNull();
  });

  it('starts a new row with Enter in an environment', () => {
    expect(edited(newRow, '\\begin{cases}\na|\n\\end{cases}')).toBe(
      '\\begin{cases}\na \\\\\n|\n\\end{cases}',
    );
    expect(edited(newRow, '\\begin{cases}|\\end{cases}')).toBe('\\begin{cases}\n|\\end{cases}');
    for (const before of [
      '\\begin{array}{c@{}c}',
      '\\begin{aligned}[t]',
      '\\begin{array}{c} \\hline',
      '\\begin{array}{c} a \\\\[2pt]',
    ]) {
      expect(edited(newRow, `${before}|\n\\end{array}`)).toBe(`${before}\n|\n\\end{array}`);
    }
    expect(edited(newRow, '\\begin{cases}\na \\\\|\n\\end{cases}')).toBe(
      '\\begin{cases}\na \\\\\n|\n\\end{cases}',
    );
  });

  it('goes to the next empty part with Tab, then out', () => {
    expect(stop(nextStop, '\\frac{a|}{}')).toBe('\\frac{a}{|}');
    expect(stop(nextStop, '\\frac{a|}{b}')).toBe('\\frac{a}{|b}');
    expect(stop(nextStop, '\\frac{a}{b|} + 1')).toBe('\\frac{a}{b}| + 1');
    expect(stop(nextStop, 'a| + 1')).toBeNull();
    expect(stop(nextStop, '\\begin{pmatrix}\n1| &  \\\\\n & \n\\end{pmatrix}')).toBe(
      '\\begin{pmatrix}\n1 & | \\\\\n & \n\\end{pmatrix}',
    );
    expect(stop(nextStop, '\\begin{pmatrix}\n1 & 2| \\\\\n & \n\\end{pmatrix}')).toBe(
      '\\begin{pmatrix}\n1 & 2 \\\\\n| & \n\\end{pmatrix}',
    );
    expect(stop(previousStop, '\\frac{}{b|}')).toBe('\\frac{|}{b}');
    expect(stop(previousStop, '\\sqrt{ab|}')).toBe('\\sqrt{|ab}');
    expect(stop(previousStop, 'a|')).toBeNull();
  });

  it('knows the command in front of the caret', () => {
    const name = (text: string) => {
      const { source, selected } = parse(text);
      return commandBefore(source, selected.end)?.name;
    };
    expect(name('a + \\al|')).toBe('\\al');
    expect(name('\\|')).toBe('\\');
    expect(name('\\begin{pm|}')).toBe('\\begin{pm');
    expect(name('a \\\\|')).toBeUndefined();
    expect(name('\\alpha |')).toBeUndefined();
    expect(name('50\\|% + x')).toBeUndefined();
  });

  it('writes a command out', () => {
    const write = (text: string, insert: string) => {
      const { source, selected } = parse(text);
      const { from } = commandBefore(source, selected.end)!;
      return after(source, insertCommand(source, from, selected.end, insert));
    };
    expect(write('1 + \\fr|', '\\frac{|}{}')).toBe('1 + \\frac{|}{}');
    expect(write('\\al|x', '\\alpha')).toBe('\\alpha |x');
    expect(write('\\begin{ca|}', '\\begin{cases}|\\end{cases}')).toBe(
      '\\begin{cases}|\\end{cases}',
    );
  });

  it('takes a formula from a text without what sets it apart there', () => {
    expect(pastedLatex('$x^2$')).toBe('x^2');
    expect(pastedLatex('$$\n\\frac{a}{b}\n$$\n')).toBe('\\frac{a}{b}');
    expect(pastedLatex('\\(x\\)')).toBe('x');
    expect(pastedLatex('$a$ and $b$')).toBe('$a$ and $b$');
    expect(pastedLatex('x + ')).toBe('x + ');
  });
});

describe('commands to pick', () => {
  it('are all ones KaTeX draws, as they are listed and as they are written', () => {
    for (const { name, insert, sample } of LATEX_COMMANDS) {
      expect(() => katex.renderToString(sample, { strict: false }), name).not.toThrow();
      expect(readLatex(insert.replace('|', ''), true), name).toMatchObject({ problem: null });
    }
    const names = LATEX_COMMANDS.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('are found by how they start, then by what is in them', () => {
    const names = (written: string) => findCommands(written).map(({ name }) => name);
    expect(names('\\')[0]).toBe('\\frac');
    expect(names('\\fr')[0]).toBe('\\frac');
    expect(names('\\De')[0]).toBe('\\Delta');
    expect(names('\\in')[0]).toBe('\\in');
    expect(names('\\matrix')).toContain('\\begin{pmatrix}');
    expect(names('\\begin{c')).toEqual(['\\begin{cases}']);
    expect(names('\\zzz')).toEqual([]);
  });
});
