import type { ResourceKind } from './primitives.ts';

/**
 * Printed page numbers. Many PDFs store the number printed on each page ("xii", "42",
 * "A-3") next to the plain page order. `labels[i]` belongs to PDF page `i + 1`; an empty string
 * means that page has none, and an empty list means the PDF stores none.
 * A page that holds the start of several printed ones, as in an e-book, has them all: “14–16”.
 * Everything saved or sent counts PDF pages; printed numbers are only shown and looked up.
 */

const TEXTS: ReadonlySet<ResourceKind> = new Set(['epub', 'markdown', 'text', 'web', 'table']);

/**
 * Files with a text of their own; the others are PDFs, or were turned into one. Their pages
 * are pieces that Fairuz cut, so on their own those numbers mean nothing outside it.
 */
export const hasOwnText = (kind: ResourceKind): boolean => TEXTS.has(kind);

/** Whether printed numbers differ from the page order anywhere, so both are worth showing. */
export function hasOwnNumbering(labels: readonly string[]): boolean {
  return labels.some((label, i) => label !== '' && label !== String(i + 1));
}

/** The number printed on a PDF page, or null when there is none or it is the page number itself. */
export function printedPageOf(labels: readonly string[], pageNum: number): string | null {
  const label = labels[pageNum - 1];
  return label && label !== String(pageNum) ? label : null;
}

/** Arabic-Indic and Persian digits as 0-9, so "٤٢" finds page 42. */
export function latinDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (d) => String((d.codePointAt(0) ?? 0) & 0xf));
}

function isWithin(wanted: string, label: string): boolean {
  const [first, last] = label.toLowerCase().split('–');
  if (first === undefined || last === undefined) return false;
  if (wanted === first || wanted === last) return true;
  const isNumber = [wanted, first, last].every((text) => /^\d+$/.test(text));
  return isNumber && Number(wanted) > Number(first) && Number(wanted) < Number(last);
}

/** PDF pages carrying a printed number. More than one when a book restarts its numbering. */
export function findPrintedPage(labels: readonly string[], printed: string): number[] {
  const wanted = latinDigits(printed.trim());
  const pagesWhere = (matches: (label: string) => boolean) =>
    labels.flatMap((label, i) => (label && matches(latinDigits(label)) ? [i + 1] : []));
  const exact = pagesWhere((label) => label === wanted);
  if (exact.length > 0) return exact;
  const loose = pagesWhere((label) => label.toLowerCase() === wanted.toLowerCase());
  return loose.length > 0 ? loose : pagesWhere((label) => isWithin(wanted.toLowerCase(), label));
}
