/** Markdown that makes a block of its own, or a part of one: not a plain line of text. */
const BLOCK = /^\s*(?:[-*+]\s|\d+[.)]\s|[|>#]|`{3}|~{3}|\${2}|$)|^(?: {4}|\t)/;
const FENCE = /^\s*(`{3}|~{3}|\${2})/;
/** A formula that ends on its line, also with more behind it, is a line like any other. */
const FORMULA = /^\s*\${2}.+\${2}/;

const isPlain = (line: string) => FORMULA.test(line) || !BLOCK.test(line);

/**
 * What a note begins with, each line on one of its own: “71”, “80” and “94” are three things to
 * answer. Markdown would join them.
 */
export function eachOnItsLine(markdown: string): string {
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  let fence: string | null = null;
  return lines
    .map((line, i) => {
      const opens = FORMULA.test(line) ? undefined : FENCE.exec(line)?.[1];
      const isIn = fence !== null;
      if (fence === null) fence = opens ?? null;
      // A formula can end behind its last line.
      else if (opens === fence || (fence === '$$' && line.trimEnd().endsWith('$$'))) fence = null;
      const next = lines[i + 1];
      return !isIn && isPlain(line) && next !== undefined && isPlain(next) ? `${line}\n` : line;
    })
    .join('\n');
}
