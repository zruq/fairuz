/** Reads LaTeX as it is being written: its tokens, and which brackets and rows they belong to. */

export type LatexTokenKind =
  | 'command'
  | 'open'
  | 'close'
  /** `^` and `_`. */
  | 'script'
  /** `&` and `\\`, between the cells of a matrix. */
  | 'separator'
  | 'comment'
  | 'space'
  | 'text';

export interface LatexToken {
  kind: LatexTokenKind;
  from: number;
  to: number;
  text: string;
}

const TOKEN =
  /(\\\\|&)|(\\(?:[a-zA-Z]+|[\s\S]|$))|(\{)|(\})|([\^_])|(%[^\n]*)|(\s+)|([\uD800-\uDBFF][\uDC00-\uDFFF]|[\s\S])/g;
const KINDS: readonly LatexTokenKind[] = [
  'separator',
  'command',
  'open',
  'close',
  'script',
  'comment',
  'space',
  'text',
];

function tokensFrom(text: string, offset: number): LatexToken[] {
  return Array.from(text.matchAll(TOKEN), (match) => ({
    kind: KINDS[match.slice(1).findIndex((group) => group !== undefined)] ?? 'text',
    from: offset + match.index,
    to: offset + match.index + match[0].length,
    text: match[0],
  }));
}

/**
 * `slash` is where a `\` ends that was typed just now and has no name yet: it is not one with what
 * follows, as in `\sqrt{\}`.
 */
export function latexTokens(source: string, slash: number | null = null): LatexToken[] {
  if (slash === null) return tokensFrom(source, 0);
  return [...tokensFrom(source.slice(0, slash), 0), ...tokensFrom(source.slice(slash), slash)];
}

/** What stands between two brackets, or in one cell; without the brackets themselves. */
export interface LatexPart {
  from: number;
  to: number;
  /** A cell of this environment, such as `pmatrix`; null for what is in braces. */
  environment: string | null;
}

export interface LatexOutline {
  tokens: LatexToken[];
  /** Inner parts come before those around them. */
  parts: LatexPart[];
  /** What is missing for every bracket to be closed, and where. */
  closers: { at: number; text: string }[];
  /** `{name}` after `\begin` and `\end`. */
  names: { from: number; to: number }[];
  /** A `}` that closes nothing. */
  stray: LatexToken | null;
}

type Opened =
  | { kind: 'group'; from: number }
  | { kind: 'left' }
  | { kind: 'environment'; name: string; cell: number };

const closerOf = (opened: Opened) =>
  opened.kind === 'group' ? '}' : opened.kind === 'left' ? '\\right.' : `\\end{${opened.name}}`;

/** The name in `\begin{name}`, and where its brace ends. */
function environmentAt(source: string, from: number): { name: string; to: number } | null {
  const match = /^\s*\{([a-zA-Z]+\*?)\}/.exec(source.slice(from));
  return match ? { name: match[1]!, to: from + match[0].length } : null;
}

export function latexOutline(source: string, slash: number | null = null): LatexOutline {
  const tokens = latexTokens(source, slash);
  const parts: LatexPart[] = [];
  const closers: LatexOutline['closers'] = [];
  const names: LatexOutline['names'] = [];
  const open: Opened[] = [];
  let stray: LatexToken | null = null;
  let skipTo = 0;

  /** Closes what is still open inside of `index`, then that itself. */
  function closeTo(index: number, at: number) {
    while (open.length > index) {
      const opened = open.pop()!;
      if (opened.kind === 'group') parts.push({ from: opened.from, to: at, environment: null });
      if (opened.kind === 'environment') {
        parts.push({ from: opened.cell, to: at, environment: opened.name });
      }
      if (open.length > index) closers.push({ at, text: closerOf(opened) });
    }
  }

  for (const token of tokens) {
    if (token.from < skipTo) continue;
    const last = open.at(-1);
    if (token.kind === 'open') {
      open.push({ kind: 'group', from: token.to });
    } else if (token.kind === 'close') {
      const index = open.findLastIndex((opened) => opened.kind === 'group');
      if (index < 0) stray ??= token;
      else closeTo(index, token.from);
    } else if (token.kind === 'separator' && last?.kind === 'environment') {
      parts.push({ from: last.cell, to: token.from, environment: last.name });
      last.cell = token.to;
    } else if (token.text === '\\left') {
      open.push({ kind: 'left' });
    } else if (token.text === '\\right') {
      const index = open.findLastIndex((opened) => opened.kind === 'left');
      if (index >= 0) closeTo(index, token.from);
    } else if (token.text === '\\begin') {
      const environment = environmentAt(source, token.to);
      if (!environment) continue;
      skipTo = environment.to;
      names.push({ from: token.to, to: environment.to });
      open.push({ kind: 'environment', name: environment.name, cell: environment.to });
    } else if (token.text === '\\end') {
      const environment = environmentAt(source, token.to);
      if (!environment) continue;
      skipTo = environment.to;
      names.push({ from: token.to, to: environment.to });
      const index = open.findLastIndex(
        (opened) => opened.kind === 'environment' && opened.name === environment.name,
      );
      if (index >= 0) closeTo(index, token.from);
    }
  }
  while (open.length > 0) {
    const opened = open.at(-1)!;
    closeTo(open.length - 1, source.length);
    closers.push({ at: source.length, text: closerOf(opened) });
  }
  return { tokens, parts, closers, names, stray };
}

/** The innermost part around the caret. */
export function partAt(outline: LatexOutline, caret: number): LatexPart | null {
  return outline.parts.find((part) => part.from <= caret && caret <= part.to) ?? null;
}

const isBlank = (source: string, from: number, to: number) => source.slice(from, to).trim() === '';

/** Environments whose empty cells are left to fill in; in `aligned` one is often meant to be empty. */
const IS_GRID = /matrix\*?$|^cases$/;

/** Parts with nothing in them yet: `{}` after a command or a script, and the cells of a matrix. */
export function emptyParts(source: string, outline: LatexOutline): LatexPart[] {
  return outline.parts
    .filter((part) => {
      if (!isBlank(source, part.from, part.to)) return false;
      if (part.environment === null) return ownerOf(source, outline, part.from - 1) !== null;
      if (!IS_GRID.test(part.environment)) return false;
      // The last row may end with `\\`: nothing is missing after that.
      const before = source.slice(0, part.from);
      const isAfterLastRow = before.endsWith('\\\\') && source.startsWith('\\end', part.to);
      return !isAfterLastRow;
    })
    .toSorted((a, b) => a.from - b.from);
}

/** The command or script that the brace at `at` holds a value of; null when it is a loose `{}`. */
function ownerOf(source: string, outline: LatexOutline, at: number): LatexToken | null {
  let end = at;
  for (;;) {
    const before = outline.tokens.findLast((token) => token.to <= end && token.kind !== 'space');
    if (!before) return null;
    if (before.kind === 'script' || before.kind === 'command') return before;
    if (before.text === ']') {
      // `\sqrt[3]{}`
      end = source.lastIndexOf('[', before.from);
      if (end < 0) return null;
      continue;
    }
    // The value before this one: `\frac{a}{}`.
    const value = outline.parts.find(
      (part) => part.environment === null && part.to === before.from,
    );
    if (before.kind !== 'close' || !value) return null;
    end = value.from - 1;
  }
}

/** Widens a selection until it cuts no command in two: with half of `\frac{a}{b}` goes the rest. */
export function wholeSelection(
  source: string,
  outline: LatexOutline,
  selected: { start: number; end: number },
): { start: number; end: number } {
  let { start, end } = selected;
  for (const part of outline.parts) {
    if (part.environment !== null) continue;
    const holdsStart = part.from <= start && start <= part.to;
    const holdsEnd = part.from <= end && end <= part.to;
    if (holdsStart === holdsEnd) continue;
    start = Math.min(start, ownerOf(source, outline, part.from - 1)?.from ?? part.from - 1);
    end = Math.max(end, part.to + 1);
    // The values that follow.
    while (source[end] === '{') {
      const next = outline.parts.find(({ from, environment }) => !environment && from === end + 1);
      if (!next) break;
      end = next.to + 1;
    }
  }
  return { start, end: Math.min(end, source.length) };
}

/** With each row of a matrix on a line of its own, as it is written. */
export function rowsOnLines(latex: string): string {
  const breaks = new Set<number>();
  for (const { from, to, environment } of latexOutline(latex).parts) {
    if (environment === null) continue;
    const before = latex.slice(0, from);
    // What belongs to it stays beside it: the columns of an `array`, the space of `\\[2pt]`.
    if (before.endsWith('\\\\'))
      breaks.add(from + /^(?:\[[^\]]*\])?/.exec(latex.slice(from))![0].length);
    else if (!before.endsWith('&'))
      breaks.add(from + /^(?:\{[^{}]*\}|\[[^\]]*\])*/.exec(latex.slice(from))![0].length);
    if (latex.startsWith('\\end', to)) breaks.add(to);
  }
  let out = '';
  let last = 0;
  for (const at of [...breaks].toSorted((a, b) => a - b)) {
    out += `${latex.slice(last, at).replace(/^ +|(?<!\\) +$/g, '')}\n`;
    last = at;
  }
  return last === 0 ? latex : out + latex.slice(last).replace(/^ +/, '');
}
