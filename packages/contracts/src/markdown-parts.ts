/** A part of a Markdown text: code, a formula, or what is around them. Together they are the text. */
export type MarkdownPart =
  | { kind: 'text'; raw: string }
  | { kind: 'code'; raw: string }
  | { kind: 'formula'; raw: string; tex: string; isDisplay: boolean };

/** What code and formulas can start with. */
const OPENING_RE = /[\\$`]|^ {0,3}(?:`{3}|~{3})/gm;
/** What matters on the way to the end of a formula. */
const IN_FORMULA_RE = /[\\$`{}\n]/g;
const DOLLARS_LINE_RE = /[ \t]*\$\$[ \t\r]*(?:\n|$)/y;
const FENCE_RE = / {0,3}(?:(`{3,})[^`\n]*(?:\n|$)|(~{3,})[^\n]*\n)/y;
const ESCAPED_RE = /\\[\s\S]/g;
/** How a text goes on after `$` of a price: `5, so`, `5 each`, `5 a day`; or after that of `5$`. */
const PRICE_RE =
  /^(?:\d[\d.,]*)?(?:[.,;:!?،؛)]\s|[，。、；：])|^\d[\d.,]*(?:\/|\s+(?:\p{L}\s+)?)\p{L}{2,}/u;

/** Where the next of these signs is, or the end. */
function nextSign(signs: RegExp, markdown: string, from: number): number {
  signs.lastIndex = from;
  return signs.exec(markdown)?.index ?? markdown.length;
}

/** Where the code ends that starts here, or -1. A fence that nothing closes, as in a stream, goes on. */
function codeEnd(markdown: string, at: number): number {
  if (at === 0 || markdown[at - 1] === '\n') {
    FENCE_RE.lastIndex = at;
    const fence = FENCE_RE.exec(markdown);
    if (fence) {
      const mark = fence[1] ?? fence[2] ?? '';
      const closing = new RegExp(`^ {0,3}${mark}${mark[0]}*[ \\t\\r]*$`, 'gm');
      closing.lastIndex = FENCE_RE.lastIndex;
      return closing.exec(markdown) ? closing.lastIndex : markdown.length;
    }
  }
  const ticks = ticksAt(markdown, at);
  if (!ticks) return -1;
  for (let i = at + ticks; i < markdown.length; i++) {
    // Code in a line does not go past the end of its paragraph.
    if (markdown.startsWith('\n\n', i)) return -1;
    const run = ticksAt(markdown, i);
    if (run === ticks) return i + run;
    if (run) i += run - 1;
  }
  return -1;
}

function ticksAt(markdown: string, at: number): number {
  let end = at;
  while (markdown[end] === '`') end++;
  return end - at;
}

/**
 * Where the `$` or `$$` is that closes a formula, or -1. In braces a backtick is a quote,
 * as in \text{``a''}; outside them it starts code, whose dollar signs close nothing.
 */
function closingDollars(markdown: string, from: number, dollars: '$' | '$$'): number {
  let depth = 0;
  for (let i = from; ; i++) {
    i = nextSign(IN_FORMULA_RE, markdown, i);
    if (i === markdown.length) return -1;
    const ch = markdown[i];
    if (markdown.startsWith(dollars, i)) return i;
    // Another formula starts, so that the dollar sign before it was a price.
    if (depth <= 0 && /^\\[([]/.test(markdown.slice(i, i + 2))) return -1;
    if (ch === '\\') i++;
    else if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (ch === '\n') {
      if (dollars === '$') return -1;
      // Only `$$` on a line of its own opens a formula with empty lines in it.
      DOLLARS_LINE_RE.lastIndex = markdown.lastIndexOf('\n', from - 1) + 1;
      if (markdown[i + 1] === '\n' && !DOLLARS_LINE_RE.test(markdown)) return -1;
    } else if (ch === '`' && depth <= 0) {
      const end = codeEnd(markdown, i);
      i = (end === -1 ? i + ticksAt(markdown, i) : end) - 1;
    }
  }
}

/** Where the `\)` or `\]` is that closes a formula, or -1. The end of `\\]` is none. */
function closingBracket(markdown: string, from: number, sign: ')' | ']'): number {
  ESCAPED_RE.lastIndex = from;
  for (let match = ESCAPED_RE.exec(markdown); match; match = ESCAPED_RE.exec(markdown)) {
    if (match[0][1] === sign) return match.index;
  }
  return -1;
}

/** The formula that starts here, and where it ends. */
function formulaAt(
  markdown: string,
  at: number,
): { tex: string; isDisplay: boolean; end: number } | null {
  const opening = markdown.slice(at, at + 2);
  const between = (close: number, isDisplay: boolean) => {
    const tex = close === -1 ? '' : markdown.slice(at + 2, close).trim();
    return tex ? { tex, isDisplay, end: close + 2 } : null;
  };
  if (opening === '\\[') return between(closingBracket(markdown, at + 2, ']'), true);
  if (opening === '\\(') return between(closingBracket(markdown, at + 2, ')'), false);
  if (opening === '$$') return between(closingDollars(markdown, at + 2, '$$'), true);
  // Pandoc's rules, so that prices are none (`$15 and $30`, `$15-$30`): no space inside its dollar
  // signs, and no digit after them.
  if (!/^\$\S/.test(opening)) return null;
  const close = closingDollars(markdown, at + 1, '$');
  if (close === -1) return null;
  const [before = '', , after = ''] = markdown.slice(close - 1, close + 2);
  if (/\s/.test(before) || /[0-9]/.test(after)) return null;
  const tex = markdown.slice(at + 1, close);
  // Nor is a price one: `15$, or 20$`. If its sign is before the number, it is told by the second
  // dollar sign, which opens the next formula: `$15, so **$x$**`, `$15 ($n$)`.
  const isAfterNumber = /[0-9]/.test(markdown[at - 1] ?? '');
  const hasWords = /[\s,.،，、]\p{L}{2,}/u.test(tex);
  const isBeforeNext = /\s[([“«"*]+$/.test(tex);
  const opensNext = /[a-z\\{$]/i.test(after);
  if (PRICE_RE.test(tex) && (isAfterNumber || isBeforeNext || (opensNext && hasWords))) return null;
  const hasNumber = isAfterNumber || /^[0-9]/.test(tex);
  if (hasNumber && opensNext && (isBeforeNext || after === '$')) return null;
  return { tex, isDisplay: false, end: close + 1 };
}

/** Reads a Markdown text once, from its start: what opens first decides what the signs in it are. */
export function markdownParts(markdown: string): MarkdownPart[] {
  const parts: MarkdownPart[] = [];
  let textFrom = 0;
  let i = 0;
  const endText = () => {
    if (i > textFrom) parts.push({ kind: 'text', raw: markdown.slice(textFrom, i) });
  };
  for (;;) {
    i = nextSign(OPENING_RE, markdown, i);
    if (i >= markdown.length) break;
    const code = codeEnd(markdown, i);
    const formula = code === -1 ? formulaAt(markdown, i) : null;
    const end = formula?.end ?? code;
    if (end === -1) {
      // An escaped sign opens nothing, nor does a run of backticks that nothing closes.
      i += /^\\[\\$`]/.test(markdown.slice(i, i + 2)) ? 2 : Math.max(1, ticksAt(markdown, i));
      continue;
    }
    endText();
    const raw = markdown.slice(i, end);
    parts.push(
      formula
        ? { kind: 'formula', raw, tex: formula.tex, isDisplay: formula.isDisplay }
        : { kind: 'code', raw },
    );
    textFrom = i = end;
  }
  endText();
  return parts;
}

// Its words can hold escaped brackets, or a balanced pair as it is.
export const LINK_RE = /(?<!\\)\[((?:\\.|[^\\[\]]|\[(?:\\.|[^\\[\]])*\])*)\]\([^)\s]*\)/g;

/**
 * A text as somebody typed it, for where it is shown as it stands: an editor saves `x_1` as `x\_1`.
 * Everything else of Markdown stays in sight, so that nothing can hide in it, such as in a link.
 */
export const withoutEscapes = (markdown: string): string =>
  markdownParts(markdown)
    .map(({ kind, raw }) =>
      kind === 'text' ? raw.replace(/\\(?:([\\*_`$~[\]=#>+.)-])|(?=\n))/g, '$1') : raw,
    )
    .join('');
