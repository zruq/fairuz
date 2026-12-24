import { emptyParts, type LatexOutline, type LatexPart, partAt } from './latex-source.ts';

export interface Selected {
  start: number;
  end: number;
}

/** Replaces `from`..`to`, then selects. */
export interface LatexEdit {
  from: number;
  to: number;
  text: string;
  select: Selected;
}

const at = (caret: number): Selected => ({ start: caret, end: caret });

/** Whether what comes at `caret` belongs to a `\` in front of it, as the brace in `\{` does. */
const isEscaped = (source: string, caret: number) =>
  /\\*$/.exec(source.slice(0, caret))![0].length % 2 === 1;

/** A brace closes at once, unless what follows would then stand outside of it. */
export function openBrace(source: string, { start, end }: Selected): LatexEdit | null {
  if (isEscaped(source, start)) return null;
  if (start !== end) {
    const text = `{${source.slice(start, end)}}`;
    return { from: start, to: end, text, select: { start: start + 1, end: end + 1 } };
  }
  const next = source[start];
  if (next !== undefined && !/[\s})\]&\\^_=+\-*/,.;:|<>]/.test(next)) return null;
  return { from: start, to: start, text: '{}', select: at(start + 1) };
}

/** Goes past the closing brace that is there already. */
export function closeBrace(
  source: string,
  outline: LatexOutline,
  { start, end }: Selected,
): LatexEdit | null {
  if (start !== end || source[start] !== '}' || isEscaped(source, start)) return null;
  // One is missing further out.
  if (outline.closers.some(({ text }) => text === '}')) return null;
  return { from: start, to: start, text: '', select: at(start + 1) };
}

/** Deletes both braces when nothing is between them. */
export function deleteBraces(source: string, { start, end }: Selected): LatexEdit | null {
  if (start !== end || source.slice(start - 1, start + 1) !== '{}') return null;
  if (isEscaped(source, start - 1)) return null;
  return { from: start - 1, to: start + 1, text: '', select: at(start - 1) };
}

/** The environment around the caret, whose rows are on lines of their own. */
export function environmentAround(outline: LatexOutline, caret: number): LatexPart | null {
  return partAt({ ...outline, parts: outline.parts.filter((part) => part.environment) }, caret);
}

/** What a row starts after: the one before, a line, or the environment with what belongs to it. */
const BEFORE_ROW =
  /(?:\\\\(?:\[[^\]]*\])?|\\h(?:dash)?line|\\begin\{[^}]*\}(?:\{(?:[^{}]|\{[^{}]*\})*\}|\[[^\]]*\])*)\s*$/;

/** A new line in an environment is a new row of it. */
export function newRow(source: string, { start, end }: Selected): LatexEdit {
  const before = source.slice(0, start);
  const isRowEnd = /^[ \t]*(?:\n|$|\\end)/.test(source.slice(end));
  const text =
    isRowEnd && !BEFORE_ROW.test(before) ? `${/\s$/.test(before) ? '' : ' '}\\\\\n` : '\n';
  return { from: start, to: end, text, select: at(start + text.length) };
}

/** Where to write in an empty part: in a cell after the space that sets it off, or on its line. */
function writingPlace(source: string, { from, environment }: LatexPart): number {
  if (!environment) return from;
  const space = source[from - 1] === '&' ? ' ' : '\n';
  return source[from] === space ? from + 1 : from;
}

/** Where Tab goes: to the next empty part, else out of the one the caret is in. */
export function nextStop(source: string, outline: LatexOutline, caret: number): number | null {
  const empty = emptyParts(source, outline).find((part) => part.from > caret);
  if (empty) return writingPlace(source, empty);
  const group = outline.parts.find(
    (part) => part.environment === null && part.from <= caret && caret <= part.to,
  );
  if (!group || group.to >= source.length) return null;
  const after = group.to + 1;
  // Into the next value of the same command.
  return source[after] === '{' ? after + 1 : after;
}

/** Where Shift+Tab goes: to the empty part before, else to the start of the one the caret is in. */
export function previousStop(source: string, outline: LatexOutline, caret: number): number | null {
  const empty = emptyParts(source, outline).findLast((part) => part.to < caret);
  if (empty) return writingPlace(source, empty);
  const group = outline.parts.find(
    (part) => part.environment === null && part.from <= caret && caret <= part.to,
  );
  if (!group) return null;
  return group.from < caret ? group.from : group.from - 1;
}

/** The command being written in front of the caret. */
export function commandBefore(
  source: string,
  caret: number,
): { from: number; name: string } | null {
  const match = /\\(?:begin\{[a-zA-Z]*|[a-zA-Z]*)$/.exec(source.slice(0, caret));
  if (!match) return null;
  // The second of two is a new row, `\\`.
  if (isEscaped(source, match.index)) return null;
  // In front of a sign that needs one, as in `50\%`, it is no command to come.
  if (match[0] === '\\' && /[%#$]/.test(source[caret] ?? '')) return null;
  return { from: match.index, name: match[0] };
}

/**
 * Writes a command out. In `insert`, `|` is where the caret goes; without one it goes to the end.
 * A selection becomes the first value.
 */
export function insertCommand(source: string, from: number, to: number, insert: string): LatexEdit {
  // The brace of `\begin{` was closed at once, and the command brings its own.
  const end = insert.startsWith('\\begin') && source[to] === '}' ? to + 1 : to;
  const caret = insert.indexOf('|');
  let text = insert.replace('|', '');
  const next = source[end];
  // `\pi` and `x` must not become `\pix`.
  if (/\\[a-zA-Z]+$/.test(text) && next !== undefined && /[a-zA-Z]/.test(next)) text += ' ';
  return { from, to: end, text, select: at(from + (caret < 0 ? text.length : caret)) };
}

const WRAPPERS: readonly [string, string][] = [
  ['$$', '$$'],
  ['\\[', '\\]'],
  ['\\(', '\\)'],
  ['$', '$'],
];

/** LaTeX copied from elsewhere, without the signs that set it apart from the text there. */
export function pastedLatex(text: string): string {
  const trimmed = text.trim();
  for (const [open, close] of WRAPPERS) {
    if (trimmed.length < open.length + close.length) continue;
    if (!trimmed.startsWith(open) || !trimmed.endsWith(close)) continue;
    const inner = trimmed.slice(open.length, -close.length);
    // `$a$ and $b$` is a text with two formulas.
    if (!inner.includes(open)) return inner.trim();
  }
  return text;
}
