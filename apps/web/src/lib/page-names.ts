import { findPrintedPage, latinDigits, printedPageOf } from '@fairuz/contracts';
import { useMemo } from 'react';
import { create } from 'zustand';

/**
 * How pages are named on screen: by the number printed in the book when the PDF stores one,
 * else by their place in the file. Pages that Fairuz made are “42/430”, so that nobody takes their
 * number for one of the printed book. Page numbers in data, URLs and `[p. N]` always count PDF
 * pages; only what the learner reads or types goes through here.
 */

type Labels = readonly string[];

interface PageLabelsState {
  /** Per PDF; only those with printed numbers of their own. */
  byResource: ReadonlyMap<string, Labels>;
  /** The project's PDFs, with or without printed numbers. */
  pdfs: readonly string[];
  /** How many pages those have that Fairuz made. */
  made: ReadonlyMap<string, number>;
  set: (
    entries: ReadonlyArray<readonly [string, Labels]>,
    pdfs?: readonly string[],
    made?: ReadonlyArray<readonly [string, number]>,
  ) => void;
}

const NO_LABELS: Labels = [];

export const usePageLabels = create<PageLabelsState>()((set, get) => ({
  byResource: new Map(),
  pdfs: [],
  made: new Map(),
  set: (entries, pdfs = [], made = []) => {
    const { byResource: before, pdfs: pdfsBefore, made: madeBefore } = get();
    if (
      pdfsBefore.length === pdfs.length &&
      pdfs.every((id, i) => pdfsBefore[i] === id) &&
      before.size === entries.length &&
      entries.every(([id, labels]) => before.get(id) === labels) &&
      madeBefore.size === made.length &&
      made.every(([id, count]) => madeBefore.get(id) === count)
    ) {
      return;
    }
    set({ byResource: new Map(entries), pdfs, made: new Map(made) });
  },
}));

function labelsOf(resourceId: string | null | undefined): Labels {
  return (resourceId && usePageLabels.getState().byResource.get(resourceId)) || NO_LABELS;
}

/** The printed number of a page, or null when there is none or it is the PDF page itself. */
export function printedPage(resourceId: string | null | undefined, pageNum: number): string | null {
  return printedPageOf(labelsOf(resourceId), pageNum);
}

/** What a page is called where its file is in view: "26", "xii", or its PDF page. */
export function shortPageName(resourceId: string | null | undefined, pageNum: number): string {
  return printedPage(resourceId, pageNum) ?? String(pageNum);
}

/** What a page is called: "26", "xii", its PDF page, or "42/430" when Fairuz made the pages. */
export function pageName(resourceId: string | null | undefined, pageNum: number): string {
  const made = resourceId ? usePageLabels.getState().made.get(resourceId) : undefined;
  return nameOfPage(labelsOf(resourceId), pageNum, made);
}

/** The same for a file of any project. `made` is how many pages it has when Fairuz made them. */
export function nameOfPage(labels: Labels, pageNum: number, made: number | undefined): string {
  const name = printedPageOf(labels, pageNum) ?? String(pageNum);
  return made && !labels[pageNum - 1] ? `${name}/${made}` : name;
}

/** Several pages: "12–26", or "12–26/430". */
export function pageSpan(resourceId: string | null | undefined, from: number, to: number): string {
  return `${shortPageName(resourceId, from)}–${pageName(resourceId, to)}`;
}

/** A stored citation label ("Artin, p. 42") with its PDF page swapped for the page's name. */
export function citationLabel(
  label: string,
  resourceId: string | null | undefined,
  pageNum: number,
): string {
  const ending = /^(|.*[^\p{L}\p{N}])(p\.\s*)(\d+)$/su.exec(label);
  return ending && Number(ending[3]) === pageNum
    ? `${ending[1]}${ending[2]}${pageName(resourceId, pageNum)}`
    : label;
}

/**
 * The PDF page a typed number means. Printed numbers win; a number printed on no page is a PDF
 * page. In a book that restarts its numbering, the nearest match to `currentPage` is meant.
 */
export function findPage(labels: Labels, typed: string, currentPage: number): number | null {
  const text = typed.trim();
  if (!text) return null;
  const [first, ...others] = findPrintedPage(labels, text);
  if (first !== undefined) {
    const distance = (page: number) => Math.abs(page - currentPage);
    return others.reduce((best, page) => (distance(page) < distance(best) ? page : best), first);
  }
  const digits = latinDigits(text);
  return /^\d{1,6}$/.test(digits) && Number(digits) > 0 ? Number(digits) : null;
}

/** The functions above for components: they re-render when printed numbers arrive. */
export function usePageNames() {
  const byResource = usePageLabels((s) => s.byResource);
  const pdfs = usePageLabels((s) => s.pdfs);
  const made = usePageLabels((s) => s.made);
  return useMemo(
    () => ({
      name: pageName,
      short: shortPageName,
      printed: printedPage,
      citation: citationLabel,
      /** The project's PDF when it has just one: a citation that names no PDF means that one. */
      onlyPdf: pdfs.length === 1 ? (pdfs[0] ?? null) : null,
      /** Whether this is a PDF of the project: a link the tutor wrote can name anything. */
      isPdf: (resourceId: string) => pdfs.includes(resourceId),
      /** Whether any PDF here has printed numbers, so a bare page number needs explaining. */
      twoNumberings: byResource.size > 0,
      labels: (resourceId: string | null | undefined) =>
        (resourceId && byResource.get(resourceId)) || NO_LABELS,
    }),
    // `made` is read by the functions themselves.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [byResource, pdfs, made],
  );
}

export type PageNames = ReturnType<typeof usePageNames>;
