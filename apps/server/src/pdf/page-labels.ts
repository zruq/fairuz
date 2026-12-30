import { hasOwnNumbering, hasOwnText, latinDigits, type ResourceKind } from '@fairuz/contracts';

/** Reading the printed page numbers a PDF stores; see `page-labels.ts` in the contracts package. */

/** Longer or odder labels are not page numbers; they are also text from an untrusted file. */
const PAGE_LABEL_RE = /^[\p{L}\p{M}\p{N} .:/()–-]{1,16}$/u;
const ROMAN_RE = /^(?=.)m{0,4}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i;
const ROMAN_VALUES: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
const MAX_RANGES = 8;

/** Empty when the PDF stores no labels at all; labels equal to the page order are kept. */
export function cleanPageLabels(raw: readonly string[]): string[] {
  const labels = raw.map((label) => {
    const trimmed = label.trim();
    return PAGE_LABEL_RE.test(trimmed) ? trimmed : '';
  });
  return labels.some((label) => label !== '') ? labels : [];
}

function romanValue(text: string): number {
  const digits = Array.from(text.toLowerCase(), (ch) => ROMAN_VALUES[ch] ?? 0);
  return digits.reduce((sum, n, i) => sum + (n < (digits[i + 1] ?? 0) ? -n : n), 0);
}

/** Splits a label into the part that stays and the number that counts up. */
function sequenceOf(label: string): { series: string; value: number } | null {
  const decimal = /^(.*?)(\d+)$/.exec(latinDigits(label));
  if (decimal) return { series: `${decimal[1] ?? ''}#`, value: Number(decimal[2]) };
  return ROMAN_RE.test(label) ? { series: 'roman', value: romanValue(label) } : null;
}

/**
 * The numbering as short ranges, e.g. `i–xvi` on PDF pages `1–16`. Only the first few; `complete`
 * says whether that is all of them.
 */
export function describePageNumbering(labels: readonly string[]): {
  ranges: Array<{ printed: string; pdfPages: string }>;
  complete: boolean;
} {
  const runs: Array<{ first: number; last: number }> = [];
  labels.forEach((label, i) => {
    if (!label) return;
    const run = runs.at(-1);
    const before = run?.last === i ? sequenceOf(labels[i - 1] ?? '') : null;
    const here = sequenceOf(label);
    if (run && before && here?.series === before.series && here.value === before.value + 1) {
      run.last = i + 1;
    } else {
      runs.push({ first: i + 1, last: i + 1 });
    }
  });
  const range = (from: string | number, to: string | number) =>
    from === to ? String(from) : `${from}–${to}`;
  return {
    ranges: runs.slice(0, MAX_RANGES).map(({ first, last }) => ({
      printed: range(labels[first - 1] ?? '', labels[last - 1] ?? ''),
      pdfPages: range(first, last),
    })),
    complete: runs.length <= MAX_RANGES,
  };
}

const OWN_PAGES_NOTE =
  'This file has no page numbers of its own: Fairuz cut it into pages, and they mean nothing outside it. Link citations with that page as usual, but in prose name the chapter or section instead of a page number, and never present one as the number of a printed page.';

const TABLE_NOTE =
  'This file is a table, and Fairuz cut it into pages of rows, which mean nothing outside it. Link citations with that page as usual, but in prose name the sheet and the row or cell, such as B12. The letters and numbers around the table are those of a spreadsheet, and below the letters the header is repeated on each page. To calculate, use run_python_sandbox, which gets all of the table: never add up or count rows by reading them.';

/** How a PDF is numbered, for tool results; nothing when printed numbers match the PDF pages. */
export function numberingFields(
  labels: readonly string[],
  kind: ResourceKind = 'pdf',
): {
  pageNumbering?: Array<{ printed: string; pdfPages: string }>;
  pageNumberingNote?: string;
} {
  if (kind === 'table') return { pageNumberingNote: TABLE_NOTE };
  if (hasOwnText(kind) && !labels.some(Boolean)) return { pageNumberingNote: OWN_PAGES_NOTE };
  if (!hasOwnNumbering(labels)) return {};
  const { ranges, complete } = describePageNumbering(labels);
  return {
    pageNumbering: ranges,
    ...(complete
      ? {}
      : {
          pageNumberingNote: `Only the first ${MAX_RANGES} ranges; the numbering goes on after them. open_item takes any printedPage, and page and search results name each page's printedPage.`,
        }),
  };
}
