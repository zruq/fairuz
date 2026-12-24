import { describe, expect, it } from 'vite-plus/test';
import { serializeProseMirrorToMarkdown } from '@fairuz/contracts';
import { renderRichInline } from '../../lib/rich-text.ts';
import { markdownToProseMirrorDoc } from '../notes/note-markdown.ts';
import { LATEX_COMMANDS } from './latex-commands.ts';
import { finishedLatex, isCommand, placeFor, readLatex } from './latex-reading.ts';

const read = (source: string, slash?: number) => readLatex(source, true, slash);
const finished = (source: string) => finishedLatex(source, true);
const boxes = (source: string) => read(source).html?.match(/formula-slot/g)?.length ?? 0;

describe('drawing LaTeX that is being written', () => {
  it('leaves what is written as it is', () => {
    for (const source of [
      'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
      '\\left(\\frac{a}{b}\\right)^2',
      "f'(x) \\text{ if } x > 0 % why",
      '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
      '\\mathbb R^n',
      '\\verb|{|',
    ]) {
      expect(finished(source)).toBe(source);
      expect(read(source).problem).toBeNull();
    }
  });

  it('fills in what is missing, with a box to write in', () => {
    expect(finished('\\sqrt{\\frac{a')).toBe('\\sqrt{\\frac{a}{}}');
    expect(finished('{\\frac{a}}')).toBe('{\\frac{a}{}}');
    expect(finished('x^')).toBe('x^{}');
    expect(finished('\\begin{pmatrix} x^ & \\sqrt \\\\ c')).toBe(
      '\\begin{pmatrix} x^{} & \\sqrt {}\\\\ c\\end{pmatrix}',
    );
    expect(finished('\\left(a % c')).toBe('\\left(a % c\n\\right.');
    expect(boxes('\\frac{a')).toBe(1);
    expect(boxes('\\frac{a}{b}')).toBe(0);
    expect(boxes('')).toBe(1);
    expect(finished('  ')).toBe('');
  });

  it('never takes the page along, however little is written yet', () => {
    for (const name of ['array', 'darray', 'subarray', 'alignedat', 'nothing']) {
      for (const rest of ['', '{', '{}', '{c}', ' \\frac{}']) {
        expect(() => read(`\\begin{${name}}${rest}`)).not.toThrow();
      }
    }
    expect(read('\\begin{array}').html).not.toBeNull();
  });

  it('knows what is a command already', () => {
    for (const name of ['\\R', '\\lt', '\\in', '\\phantom', '\\cfrac']) {
      expect(isCommand(name), name).toBe(true);
    }
    for (const name of ['\\', '\\al', '\\begin{mat', '\\foo']) {
      expect(isCommand(name), name).toBe(false);
    }
  });

  it('draws a \\ that has no name yet as nothing', () => {
    expect(finished('a + \\')).toBe('a +');
    expect(read('\\frac{\\}{b}', 7).problem).toBeNull();
    expect(read('a + \\', 5).problem).toBeNull();
  });

  it('names what is wrong, and where', () => {
    expect(read('a + \\foo b').problem).toEqual({
      kind: 'command',
      from: 4,
      to: 8,
      text: '\\foo',
    });
    // It is drawn all the same.
    expect(read('a + \\foo b').html).not.toBeNull();
    expect(read('a} + b').problem).toMatchObject({ kind: 'brace', from: 1, to: 2 });
    expect(read('\\begin{mat}a\\end{mat}').problem).toMatchObject({
      kind: 'environment',
      text: 'mat',
    });
    expect(read('x^2^3')).toMatchObject({ html: null, problem: { kind: 'other', from: 3, to: 4 } });
  });

  it('gives the caret a place wherever the formula stays the same with it', () => {
    expect(read('\\frac{a}{b}').places).toEqual([0, 6, 7, 9, 10, 11]);
    // The 2 is raised, and so is a caret in front of it.
    expect(read('x^2').places).toEqual([0, 2, 3]);
    expect(read('\\frac12').places).toEqual([0, 5, 7]);
    expect(read('x^').places).toEqual([0, 2]);
    const { places } = read('\\begin{pmatrix}a&b\\end{pmatrix}');
    expect(places).toEqual([0, 15, 16, 17, 18, 31]);
    // In the middle of a word it is after it.
    expect(placeFor(read('\\alpha + b').places, 3)).toBe(6);
    expect(placeFor(places, 5)).toBe(15);
    expect(placeFor([], 5)).toBeNull();
  });

  it('puts every place into the drawing that is measured, and none into the one that is seen', () => {
    const { html, measured, places } = read('x_1^{n+1} = \\sqrt[3]{\\hat{y}}');
    const marked = Array.from(measured?.matchAll(/formula-at-(\d+)/g) ?? [], (m) => Number(m[1]));
    expect(marked.toSorted((a, b) => a - b)).toEqual(places);
    expect(html).not.toContain('formula-at-');
  });

  it('lets a formula set no classes of its own', () => {
    for (const name of [
      'mine',
      'formula-x fixed inset-0',
      'formula-slot fixed',
      'formula-at-1 z-50',
    ]) {
      expect(read(`\\htmlClass{${name}}{x}`).html).not.toContain(`class="enclosing ${name}"`);
    }
    expect(read('\\href{https://example.com}{x}').html).not.toContain('href=');
  });
});

describe('saving a formula', () => {
  /** As it is in a note and in a sent message, after the Markdown between. */
  function readBack(latex: string, display: boolean) {
    const formula = { type: display ? 'blockMath' : 'inlineMath', attrs: { latex } };
    const markdown = serializeProseMirrorToMarkdown({
      type: 'doc',
      content: display ? [formula] : [{ type: 'paragraph', content: [formula] }],
    });
    const block = markdownToProseMirrorDoc(markdown).content?.[0];
    const drawn = /<annotation[^>]*>([^<]*)</.exec(renderRichInline(markdown))?.[1];
    return {
      note: (display ? block : block?.content?.[0])?.attrs?.latex,
      message: drawn?.replaceAll('&amp;', '&'),
    };
  }

  it('gives the same formula back, for every command there is to pick', () => {
    for (const display of [true, false]) {
      for (const { insert } of LATEX_COMMANDS) {
        const latex = finishedLatex(insert.replace('|', '1').replace(/ +/g, ' '), display);
        const { note, message } = readBack(latex, display);
        expect(note).toBe(latex);
        // A formula of its own is drawn in one line here, but with the same LaTeX.
        expect(message?.replace(/\s+/g, ' ')).toBe(latex.replace(/\s+/g, ' '));
      }
    }
    expect(readBack('\\text{for \\$5}', false)).toEqual({
      note: '\\text{for \\$5}',
      message: '\\text{for \\$5}',
    });
  });

  it('takes one line in a sentence', () => {
    const inline = (source: string) => finishedLatex(source, false);
    expect(inline('\\begin{cases}\na \\\\\n b\n\\end{cases}')).toBe(
      '\\begin{cases} a \\\\ b \\end{cases}',
    );
    expect(inline('a % why\n+ b % because')).toBe('a + b % because');
    expect(inline('\\pi% why\n  x')).toBe('\\pi x');
    expect(inline('{x % why')).toBe('{x }');
    expect(inline('x^2^3 +\n1')).toBe('x^2^3 + 1');
    expect(inline('a \\\nb')).toBe('a \\ b');
  });
});
