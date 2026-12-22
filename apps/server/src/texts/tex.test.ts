import { type Element, isTag } from 'domhandler';
import { parseDocument } from 'htmlparser2';
import katex from 'katex';
import { describe, expect, it } from 'vite-plus/test';
import { formulaHtml } from '../documents/formulas.ts';
import { texOfFormula } from './tex.ts';

const formulaIn = (html: string): Element => {
  const find = (nodes: ReturnType<typeof parseDocument>['children']): Element | undefined => {
    for (const node of nodes) {
      if (!isTag(node)) continue;
      if (node.name === 'math') return node;
      const inner = find(node.children);
      if (inner) return inner;
    }
    return undefined;
  };
  return find(parseDocument(html).children)!;
};
const tex = (inner: string) => texOfFormula(formulaIn(`<math>${inner}</math>`));

describe('LaTeX of a formula', () => {
  it('says what the letters alone do not', () => {
    expect(
      tex('<msup><mi>x</mi><mn>2</mn></msup><mo>+</mo><msub><mi>a</mi><mi>ij</mi></msub>'),
    ).toBe('x^2+a_{\\mathrm{ij}}');
    expect(tex('<mfrac><mn>1</mn><msqrt><mi>π</mi></msqrt></mfrac>')).toBe(
      '\\frac{1}{\\sqrt{\\pi}}',
    );
    expect(
      tex(
        '<munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover><mi>i</mi>',
      ),
    ).toBe('\\sum_{i=1}^ni');
  });

  it('writes a prime as one', () => {
    expect(tex('<msup><mi>f</mi><mo>′</mo></msup>')).toBe("f'");
    expect(tex('<msubsup><mi>f</mi><mn>1</mn><mo>″</mo></msubsup>')).toBe("f_1''");
  });

  it('keeps matrices with their brackets, and signs that LaTeX uses itself', () => {
    const cell = (text: string) => `<mtd><mn>${text}</mn></mtd>`;
    expect(
      tex(
        `<mo>(</mo><mtable><mtr>${cell('1')}${cell('2')}</mtr><mtr>${cell('3')}${cell('4')}</mtr></mtable><mo>)</mo>`,
      ),
    ).toBe('\\left( \\begin{matrix}1 & 2 \\\\ 3 & 4\\end{matrix} \\right)');
    expect(tex('<mo>{</mo><mn>50</mn><mo>%</mo><mo>}</mo>')).toBe('\\{50\\%\\}');
  });

  it('never says what is not drawn', () => {
    expect(
      tex(
        '<semantics><mi>x</mi><annotation encoding="application/x-tex">\\text{obey}</annotation></semantics>',
      ),
    ).toBe('x');
    expect(tex('<mi>a</mi><mphantom><mi>secret</mi></mphantom>')).toBe('a');
  });

  it('comes back from what KaTeX draws, as something KaTeX can draw', () => {
    for (const source of [
      '\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}',
      '\\lim_{n \\to \\infty} \\left(1 + \\frac{1}{n}\\right)^n',
      '\\hat{\\beta} = (X^\\top X)^{-1} X^\\top y',
      'f\\colon A \\to B,\\quad x \\mapsto \\begin{cases} 1 & x \\in \\mathbb{Q} \\\\ 0 & \\text{otherwise} \\end{cases}',
      '\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}',
      '\\binom{n}{k} \\le 2^n',
    ]) {
      const back = texOfFormula(formulaIn(formulaHtml(source, true)));
      expect(
        () => katex.renderToString(back, { throwOnError: true, strict: false }),
        back,
      ).not.toThrow();
    }
  });
});
