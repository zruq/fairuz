import { type ProjectSearchResult, SEARCH_LIST_MAX } from '@fairuz/contracts';
import { findPage } from './page-names.ts';

/** What the search palette makes of typed text without asking the server. */

/** Question marks of the world's scripts, whatever closes the sentence after them. */
const ENDS_IN_QUESTION = /[?؟？﹖\u037e፧][\s"'»”’)\]]*$/u;

/** Whether typed text is a question for the tutor rather than something to look up. */
export function isQuestion(typed: string): boolean {
  return ENDS_IN_QUESTION.test(typed) && /[\p{L}\p{N}]/u.test(typed);
}

/**
 * Whether Enter opens the highlighted row at once, or waits for the results of the typed text.
 * Until those are in, only a row the learner chose is sure to be the one they mean. With none
 * chosen, so is a row that does not depend on the results.
 */
export function entersNow(
  row: { key: string; ready?: boolean },
  { settled, selected }: { settled: boolean; selected: string | null },
): boolean {
  if (settled) return true;
  return selected === null ? row.ready === true : row.key === selected;
}

/**
 * How many results a search has, those behind "Show all" included, with `others` that did not come
 * from the server. Not all of them when a list was cut short.
 */
export function resultCount(
  { pdfs, contents, pages, items }: ProjectSearchResult,
  others: number,
): { count: number; isAll: boolean } {
  const onPages = pages.reduce((sum, { total }) => sum + total, 0);
  return {
    count: pdfs.length + contents.length + onPages + items.length + others,
    isAll: contents.length < SEARCH_LIST_MAX && items.length < SEARCH_LIST_MAX,
  };
}

/** A page number after a word for "page": "page 89", "p.89", "ص ٨٩". */
const NAMED_PAGE = /^(\p{L}+)(?:\.\s*|\s+|(?=\p{Nd}))(\S+)$/u;

/**
 * The PDF page a typed number means, as in the reader's page box: the page it is printed on, else
 * the page it counts to. "page 900" in a shorter PDF means its last page. `words` are what "page"
 * can be called, in lower case.
 */
export function typedPage(
  typed: string,
  pdf: { labels: readonly string[]; pageCount: number; currentPage: number },
  words: readonly string[],
): number | null {
  const match = NAMED_PAGE.exec(typed.trim());
  const named = match && words.includes(match[1]!.toLowerCase()) ? match[2]! : null;
  const number = named ?? typed.trim();
  const page = findPage(pdf.labels, number, pdf.currentPage);
  if (page === null || page <= pdf.pageCount) return page;
  return named ? pdf.pageCount : null;
}

/** The words of a comma-separated list, in lower case. */
export function wordList(list: string): string[] {
  return list
    .split(/[,،]/)
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean);
}
