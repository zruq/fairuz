const IS_ROW = /^[> ]*\|(.*)\|\s*$/;
const IS_RULE = /^[ :|-]*$/;

/**
 * A passage that is Markdown (`Crop.written`), for a single line: its formulas stay, and the signs
 * that make a table or code of it go.
 */
export function writtenLine(written: string): string {
  return written
    .split('\n')
    .map((line) => {
      const [, cells] = IS_ROW.exec(line) ?? [];
      if (cells === undefined) return line.replace(/^(?:```.*|[> ]*(?:#{1,6} |[-*] )?)/, '');
      return IS_RULE.test(cells) ? '' : cells.replace(/ \| /g, ' ');
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
