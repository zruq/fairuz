import { type AnyNode, type Element, isTag, isText } from 'domhandler';

/**
 * A formula of a file as LaTeX, for the tutor: it reads and writes that, while the letters of a
 * formula alone say little. Always made from what is drawn. The LaTeX that some files carry along
 * is seen by nobody, so it could say something else.
 */

const SIGNS: Record<string, string> = {
  '×': '\\times',
  '÷': '\\div',
  '·': '\\cdot',
  '⋅': '\\cdot',
  '∙': '\\cdot',
  '≤': '\\le',
  '≥': '\\ge',
  '⩽': '\\leqslant',
  '⩾': '\\geqslant',
  '≠': '\\ne',
  '≈': '\\approx',
  '≡': '\\equiv',
  '≅': '\\cong',
  '≃': '\\simeq',
  '∼': '\\sim',
  '∝': '\\propto',
  '≪': '\\ll',
  '≫': '\\gg',
  '∈': '\\in',
  '∉': '\\notin',
  '∋': '\\ni',
  '⊂': '\\subset',
  '⊆': '\\subseteq',
  '⊊': '\\subsetneq',
  '⊃': '\\supset',
  '⊇': '\\supseteq',
  '∪': '\\cup',
  '∩': '\\cap',
  '∖': '\\setminus',
  '∅': '\\emptyset',
  '→': '\\to',
  '←': '\\leftarrow',
  '↔': '\\leftrightarrow',
  '↦': '\\mapsto',
  '⟶': '\\longrightarrow',
  '⟼': '\\longmapsto',
  '⇒': '\\Rightarrow',
  '⇐': '\\Leftarrow',
  '⇔': '\\Leftrightarrow',
  '⟹': '\\Longrightarrow',
  '⟺': '\\Longleftrightarrow',
  '↑': '\\uparrow',
  '↓': '\\downarrow',
  '∞': '\\infty',
  '∑': '\\sum',
  '∏': '\\prod',
  '∐': '\\coprod',
  '∫': '\\int',
  '∬': '\\iint',
  '∭': '\\iiint',
  '∮': '\\oint',
  '⋃': '\\bigcup',
  '⋂': '\\bigcap',
  '⨁': '\\bigoplus',
  '⨂': '\\bigotimes',
  '∂': '\\partial',
  '∇': '\\nabla',
  '√': '\\surd',
  '±': '\\pm',
  '∓': '\\mp',
  '∀': '\\forall',
  '∃': '\\exists',
  '¬': '\\neg',
  '∧': '\\wedge',
  '∨': '\\vee',
  '⊕': '\\oplus',
  '⊗': '\\otimes',
  '∘': '\\circ',
  '⊥': '\\perp',
  '∥': '\\parallel',
  '∣': '\\mid',
  '∠': '\\angle',
  '…': '\\dots',
  '⋯': '\\cdots',
  '⋮': '\\vdots',
  '⋱': '\\ddots',
  '⟨': '\\langle',
  '⟩': '\\rangle',
  '〈': '\\langle',
  '〉': '\\rangle',
  '⌊': '\\lfloor',
  '⌋': '\\rfloor',
  '⌈': '\\lceil',
  '⌉': '\\rceil',
  '‖': '\\|',
  ℏ: '\\hbar',
  ℓ: '\\ell',
  ℜ: '\\Re',
  ℑ: '\\Im',
  ℵ: '\\aleph',
  ℝ: '\\mathbb{R}',
  ℂ: '\\mathbb{C}',
  ℤ: '\\mathbb{Z}',
  ℕ: '\\mathbb{N}',
  ℚ: '\\mathbb{Q}',
  ℙ: '\\mathbb{P}',
  '†': '\\dagger',
  '□': '\\square',
  '∎': '\\blacksquare',
  '−': '-',
  '∗': '*',
  '′': "'",
  '″': "''",
  '\u00a0': ' ',
  // What a formula is made of, and nobody sees.
  '\u2061': '',
  '\u2062': '',
  '\u2063': '',
  '\u2064': '',
};
const SMALL_GREEK =
  'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho varsigma sigma tau upsilon phi chi psi omega'.split(
    ' ',
  );
const OTHER_GREEK: Record<string, string> = {
  Γ: '\\Gamma',
  Δ: '\\Delta',
  Θ: '\\Theta',
  Λ: '\\Lambda',
  Ξ: '\\Xi',
  Π: '\\Pi',
  Σ: '\\Sigma',
  Υ: '\\Upsilon',
  Φ: '\\Phi',
  Ψ: '\\Psi',
  Ω: '\\Omega',
  ϵ: '\\epsilon',
  ϕ: '\\phi',
  ϑ: '\\vartheta',
  ϱ: '\\varrho',
  ϖ: '\\varpi',
};
const NAMES = new Set(
  'sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan log ln exp lim max min sup inf det dim ker gcd arg deg hom'.split(
    ' ',
  ),
);
const VARIANTS: Record<string, string> = {
  bold: '\\mathbf',
  'bold-italic': '\\boldsymbol',
  'double-struck': '\\mathbb',
  script: '\\mathcal',
  fraktur: '\\mathfrak',
  'sans-serif': '\\mathsf',
  monospace: '\\mathtt',
};
/** What stands over or under a letter, by its sign. */
const OVER: Record<string, string> = {
  '^': '\\hat',
  ˆ: '\\hat',
  '\u0302': '\\hat',
  '~': '\\tilde',
  '˜': '\\tilde',
  '\u0303': '\\tilde',
  '¯': '\\overline',
  '‾': '\\overline',
  '―': '\\overline',
  '\u0304': '\\bar',
  '\u0305': '\\overline',
  '→': '\\vec',
  '⃗': '\\vec',
  '˙': '\\dot',
  '¨': '\\ddot',
  ˇ: '\\check',
  '⏞': '\\overbrace',
};
const UNDER: Record<string, string> = {
  _: '\\underline',
  '¯': '\\underline',
  '‾': '\\underline',
  '―': '\\underline',
  '⏟': '\\underbrace',
};
/** What grows with what is between two of them. */
const FENCES: Record<string, string> = {
  '(': '(',
  ')': ')',
  '[': '[',
  ']': ']',
  '{': '\\{',
  '}': '\\}',
  '|': '|',
  '∣': '|',
  '‖': '\\|',
  '∥': '\\|',
  '⟨': '\\langle',
  '⟩': '\\rangle',
  '〈': '\\langle',
  '〉': '\\rangle',
  '⌊': '\\lfloor',
  '⌋': '\\rfloor',
  '⌈': '\\lceil',
  '⌉': '\\rceil',
};
/** Their limits stand above and below by themselves. */
const WITH_LIMITS = /^(?:[∑∏∐⋃⋂⨁⨂∫∬∭∮]|lim|max|min|sup|inf|det|gcd)$/;

const partsOf = (element: Element): Element[] => element.children.filter(isTag);
const lettersOf = (node: AnyNode): string =>
  isText(node) ? node.data : isTag(node) ? node.children.map(lettersOf).join('') : '';
const signOf = (element: Element | undefined): string => (element ? lettersOf(element).trim() : '');

function written(text: string): string {
  let tex = '';
  for (const sign of text) {
    const code = sign.codePointAt(0)!;
    const greek = code >= 0x3b1 && code <= 0x3c9 ? `\\${SMALL_GREEK[code - 0x3b1]}` : undefined;
    const name = SIGNS[sign] ?? OTHER_GREEK[sign] ?? greek;
    // “\pi r” and not “\pir”.
    if (name !== undefined) tex += /^\\[a-z]+$/i.test(name) ? `${name} ` : name;
    else if ('{}%$#&_'.includes(sign)) tex += `\\${sign}`;
    else if (sign === '\\') tex += '\\backslash ';
    else tex += sign;
  }
  return tex;
}

const texOf = (element: Element | undefined): string => (element ? tex(element).trim() : '');
const group = (element: Element | undefined): string => `{${texOf(element)}}`;
/** An index: “x^2” needs no braces. */
const index = (element: Element | undefined): string => {
  const inner = texOf(element);
  return inner.length === 1 ? inner : `{${inner}}`;
};
/** What stands above. Primes are above by themselves: “f'” and not “f^'”. */
const above = (element: Element | undefined): string => {
  const inner = texOf(element);
  return /^'+$/.test(inner) ? inner : `^${index(element)}`;
};
/** What has an index: what is more than one sign goes in braces. */
function base(element: Element | undefined): string {
  if (!element) return '{}';
  const inner = texOf(element);
  const isOne = ['mi', 'mn', 'mo'].includes(element.name) || /^(?:\w|\\[a-z]+)$/i.test(inner);
  return isOne && inner ? inner : `{${inner}}`;
}

/** The indexes of `mmultiscripts`: below and above, in turn. */
function indexPairs(all: readonly Element[]): string {
  let tex = '';
  for (let i = 0; i < all.length; i += 2) {
    const [below, above] = [texOf(all[i]), texOf(all[i + 1])];
    if (below) tex += `_{${below}}`;
    if (above) tex += `^{${above}}`;
  }
  return tex;
}

function tex(element: Element): string {
  const parts = partsOf(element);
  const [first, second, third] = parts;
  switch (element.name) {
    case 'mphantom':
    case 'annotation':
    case 'annotation-xml':
    case 'none':
    case 'mprescripts':
      return '';
    case 'semantics':
    case 'maction':
      return first ? tex(first) : '';
    case 'mi':
    case 'mn':
    case 'mo':
    case 'ms': {
      const text = lettersOf(element).replace(/\s+/g, ' ').trim();
      const variant = VARIANTS[element.attribs['mathvariant'] ?? ''];
      if (element.name !== 'mn' && /^[a-z]{2,}$/i.test(text)) {
        return NAMES.has(text) ? `\\${text} ` : `${variant ?? '\\mathrm'}{${text}}`;
      }
      return variant && text ? `${variant}{${written(text).trim()}}` : written(text);
    }
    case 'mtext': {
      const text = lettersOf(element).replace(/\s+/g, ' ');
      const safe = text.replaceAll('\\', '').replace(/[{}%$#&_]/g, '\\$&');
      return text.trim() ? `\\text{${safe}}` : ' ';
    }
    case 'mspace':
      return ' ';
    case 'mfrac': {
      const isBinomial = element.attribs['linethickness']?.startsWith('0');
      return `${isBinomial ? '\\binom' : '\\frac'}${group(first)}${group(second)}`;
    }
    case 'msqrt':
      return `\\sqrt{${row(parts).trim()}}`;
    case 'mroot':
      return `\\sqrt[${texOf(second)}]${group(first)}`;
    case 'msup':
      return `${base(first)}${above(second)}`;
    case 'msub':
      return `${base(first)}_${index(second)}`;
    case 'msubsup':
      return `${base(first)}_${index(second)}${above(third)}`;
    case 'mover': {
      const over = OVER[signOf(second)];
      if (over) return `${over}${group(first)}`;
      return WITH_LIMITS.test(signOf(first))
        ? `${base(first)}^${index(second)}`
        : `\\overset${group(second)}${group(first)}`;
    }
    case 'munder': {
      const under = UNDER[signOf(second)];
      if (under) return `${under}${group(first)}`;
      return WITH_LIMITS.test(signOf(first))
        ? `${base(first)}_${index(second)}`
        : `\\underset${group(second)}${group(first)}`;
    }
    case 'munderover': {
      const sign = WITH_LIMITS.test(signOf(first))
        ? base(first)
        : `\\mathop${group(first)}\\limits`;
      return `${sign}_${index(second)}^${index(third)}`;
    }
    case 'mtable': {
      const rows = parts
        .filter(({ name }) => name === 'mtr' || name === 'mlabeledtr')
        .map((line) =>
          partsOf(line)
            .slice(line.name === 'mlabeledtr' ? 1 : 0)
            .map((cell) => row(partsOf(cell)).trim())
            .join(' & '),
        );
      return `\\begin{matrix}${rows.join(' \\\\ ')}\\end{matrix}`;
    }
    case 'mmultiscripts': {
      const [what, ...indexes] = parts;
      const before = indexes.findIndex(({ name }) => name === 'mprescripts');
      const after = before < 0 ? indexes : indexes.slice(0, before);
      const prefix = before < 0 ? '' : `{}${indexPairs(indexes.slice(before + 1))}`;
      return `${prefix}${base(what)}${indexPairs(after)}`;
    }
    default:
      return row(parts);
  }
}

const isTall = (element: Element): boolean =>
  ['mtable', 'mfrac', 'munderover'].includes(element.name) || partsOf(element).some(isTall);

/** One thing after the other, with brackets as tall as what is between them. */
function row(parts: readonly Element[]): string {
  const [first, last] = [parts[0], parts.at(-1)];
  if (first && last && parts.length > 1 && parts.some(isTall)) {
    const open = first.name === 'mo' ? FENCES[signOf(first)] : undefined;
    const close = last.name === 'mo' ? FENCES[signOf(last)] : undefined;
    if (open || close) {
      const inner = parts.slice(open ? 1 : 0, close ? -1 : undefined);
      return `\\left${open ?? '.'} ${inner.map(tex).join('').trim()} \\right${close ?? '.'}`;
    }
  }
  return parts.map(tex).join('');
}

/** The LaTeX of a `<math>`, without what goes around it. */
export const texOfFormula = (math: Element): string =>
  row(partsOf(math)).replace(/ {2,}/g, ' ').trim();
