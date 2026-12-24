/** A command to pick while writing. */
export interface LatexCommand {
  name: string;
  /** What is written: `|` is where the caret goes. */
  insert: string;
  /** How it is shown in the list. */
  sample: string;
}

const symbol = (name: string): LatexCommand => ({ name, insert: name, sample: name });
const symbols = (names: string) =>
  names
    .trim()
    .split(/\s+/)
    .map((name) => symbol(`\\${name}`));
const over = (names: string) =>
  names
    .trim()
    .split(/\s+/)
    .map((name) => ({ name: `\\${name}`, insert: `\\${name}{|}`, sample: `\\${name}{x}` }));
const letters = (names: string) =>
  names
    .trim()
    .split(/\s+/)
    .map((name) => ({ name: `\\${name}`, insert: `\\${name}{|}`, sample: `\\${name}{R}` }));
const command = (name: string, insert: string, sample: string): LatexCommand => ({
  name,
  insert,
  sample,
});
const grid = (name: string, cells: string, sample: string): LatexCommand => ({
  name: `\\begin{${name}}`,
  insert: `\\begin{${name}}\n${cells}\n\\end{${name}}`,
  sample,
});

const TWO_BY_TWO = '| &  \\\\\n & ';
const small = (name: string) => `\\begin{${name}} a & b \\\\ c & d \\end{${name}}`;

/** The most used come first: they are what a lone `\` offers. */
export const LATEX_COMMANDS: readonly LatexCommand[] = [
  command('\\frac', '\\frac{|}{}', '\\frac{a}{b}'),
  command('\\sqrt', '\\sqrt{|}', '\\sqrt{x}'),
  command('\\sum', '\\sum_{|}^{}', '\\sum'),
  command('\\int', '\\int_{|}^{}', '\\int'),
  command('\\lim', '\\lim_{|}', '\\lim'),
  ...symbols('infty pi alpha beta theta lambda mu sigma Delta'),
  ...symbols('times cdot pm leq geq neq approx to in'),
  command('\\text', '\\text{|}', '\\text{abc}'),
  command('\\vec', '\\vec{|}', '\\vec{v}'),
  command('\\left(', '\\left(|\\right)', '\\left(x\\right)'),
  grid('pmatrix', TWO_BY_TWO, small('pmatrix')),
  grid('bmatrix', TWO_BY_TWO, small('bmatrix')),
  grid('vmatrix', TWO_BY_TWO, small('vmatrix')),
  grid('cases', '| & \\text{if } \\\\\n & ', '\\begin{cases} a \\\\ b \\end{cases}'),
  grid('aligned', ' |&=  \\\\\n &= ', '\\begin{aligned} a &= b \\\\ &= c \\end{aligned}'),
  grid('matrix', TWO_BY_TWO, small('matrix')),
  ...symbols('gamma delta epsilon varepsilon zeta eta vartheta iota kappa nu xi rho tau upsilon'),
  ...symbols('phi varphi chi psi omega Gamma Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'),
  ...symbols('partial nabla div mp ast star circ bullet oplus otimes wedge vee cap cup setminus'),
  ...symbols('equiv sim simeq cong propto ll gg prec succ mid nmid parallel perp'),
  ...symbols('subset subseteq supset supseteq notin ni emptyset varnothing forall exists nexists'),
  ...symbols('neg land lor implies iff therefore because vdash models top bot'),
  ...symbols('rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow mapsto'),
  ...symbols('longrightarrow uparrow downarrow rightleftharpoons hookrightarrow gets'),
  ...symbols('ldots cdots vdots ddots prime degree angle triangle square hbar ell Re Im aleph'),
  ...symbols('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln exp'),
  ...symbols('min max sup inf det dim ker gcd arg deg Pr'),
  command('\\prod', '\\prod_{|}^{}', '\\prod'),
  command('\\iint', '\\iint_{|}', '\\iint'),
  command('\\iiint', '\\iiint_{|}', '\\iiint'),
  command('\\oint', '\\oint_{|}', '\\oint'),
  command('\\bigcup', '\\bigcup_{|}^{}', '\\bigcup'),
  command('\\bigcap', '\\bigcap_{|}^{}', '\\bigcap'),
  command('\\dfrac', '\\dfrac{|}{}', '\\dfrac{a}{b}'),
  command('\\tfrac', '\\tfrac{|}{}', '\\tfrac{a}{b}'),
  command('\\binom', '\\binom{|}{}', '\\binom{n}{k}'),
  command('\\sqrt[n]', '\\sqrt[|]{}', '\\sqrt[n]{x}'),
  command('\\left[', '\\left[|\\right]', '\\left[x\\right]'),
  command('\\left\\{', '\\left\\{|\\right\\}', '\\left\\{x\\right\\}'),
  command('\\left|', '\\left\\vert |\\right\\vert', '\\left|x\\right|'),
  ...symbols('lfloor rfloor lceil rceil langle rangle lvert rvert lVert rVert'),
  ...over('hat bar tilde dot ddot overline underline widehat widetilde overrightarrow'),
  command('\\overbrace', '\\overbrace{|}^{}', '\\overbrace{x}'),
  command('\\underbrace', '\\underbrace{|}_{}', '\\underbrace{x}'),
  command('\\overset', '\\overset{|}{}', '\\overset{a}{x}'),
  command('\\underset', '\\underset{|}{}', '\\underset{a}{x}'),
  command('\\xrightarrow', '\\xrightarrow{|}', '\\xrightarrow{a}'),
  command('\\boxed', '\\boxed{|}', '\\boxed{x}'),
  command('\\cancel', '\\cancel{|}', '\\cancel{x}'),
  ...symbols('R N Z'),
  ...letters('mathbb mathcal mathfrak mathrm mathbf mathsf boldsymbol'),
  command('\\operatorname', '\\operatorname{|}', '\\operatorname{f}'),
  command('\\quad', '\\quad ', 'a\\quad b'),
  command('\\qquad', '\\qquad ', 'a\\qquad b'),
];

const MAX_FOUND = 40;

/** Commands for what is written so far, such as `\al`; the same comes first, then those that start with it. */
export function findCommands(written: string): readonly LatexCommand[] {
  // `\matrix` finds `\begin{pmatrix}`.
  const word = written.replace(/^\\(?:begin\{)?/, '').toLowerCase();
  const isEnvironment = written.startsWith('\\begin{');
  const among = isEnvironment
    ? LATEX_COMMANDS.filter(({ name }) => name.startsWith('\\begin{'))
    : LATEX_COMMANDS;
  if (!word) return among.slice(0, MAX_FOUND);
  const exact: LatexCommand[] = [];
  const starts: LatexCommand[] = [];
  const holds: LatexCommand[] = [];
  for (const item of among) {
    const name = item.name.toLowerCase();
    if (item.name === written) exact.push(item);
    else if (item.name.startsWith(written)) starts.push(item);
    else if (name.startsWith(`\\${word}`) || name.startsWith(`\\begin{${word}`))
      holds.unshift(item);
    else if (word.length > 1 && name.includes(word)) holds.push(item);
  }
  return [...exact, ...starts, ...holds].slice(0, MAX_FOUND);
}
