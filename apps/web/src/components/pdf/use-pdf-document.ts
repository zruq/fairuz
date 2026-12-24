import { msg } from '@lingui/core/macro';
import type { ReadPage, Resource, TocEntry } from '@fairuz/contracts';
import { useEffect, useState } from 'react';
import { i18n } from '../../i18n/i18n.ts';
import { covers, type PageLine, readingOrder, textOf, union } from '../../lib/page-text.ts';
import {
  BrowserPdfDocument,
  type PdfLink,
  type PdfPageSize,
  type PdfTextBox,
  UnreadablePdfError,
} from '../../lib/pdfium-browser.ts';

export interface PageText {
  /** In reading order. */
  words: PdfTextBox[];
  lines: PageLine[];
}

/** A link and the text it lies on; empty over a picture. */
export interface LabelledLink extends PdfLink {
  text: string;
}

/** An open PDF: what the reader needs to know up front, and each page's text when asked. */
export interface OpenPdf {
  doc: BrowserPdfDocument;
  sizes: PdfPageSize[];
  outline: TocEntry[];
  text: (page: number) => PageText;
  /** The same without keeping it: for going through every page. */
  read: (page: number) => PageText;
  links: (page: number) => LabelledLink[];
  /** The text of pages that was read from their picture, in place of the file's own. */
  putSeen: (pages: readonly ReadPage[]) => void;
  isSeen: (page: number) => boolean;
}

/**
 * Such a page as any other, after the text the file has there when that is right. Its lines are in
 * the order they are read already.
 */
export function seenText({ lines }: ReadPage, own?: PageText): PageText {
  const text: PageText = { words: [...(own?.words ?? [])], lines: [...(own?.lines ?? [])] };
  for (const line of lines) {
    const words = line.map(([word, x, y, width, height]): PdfTextBox => ({
      text: word,
      bbox: { x, y, width, height },
    }));
    const from = text.words.length;
    text.words.push(...words);
    text.lines.push({
      box: words.map(({ bbox }) => bbox).reduce(union),
      from,
      to: from + words.length - 1,
    });
  }
  return text;
}

export function usePdfDocument(
  pdfBytes: Uint8Array | null,
  resource: Resource | null,
): { pdf: OpenPdf | null; error: string | null } {
  const [state, setState] = useState<{ pdf: OpenPdf | null; error: string | null }>({
    pdf: null,
    error: null,
  });
  const toc = resource?.toc;

  useEffect(() => {
    setState({ pdf: null, error: null });
    if (!pdfBytes || pdfBytes.byteLength === 0) return;
    let cancelled = false;
    let opened: BrowserPdfDocument | null = null;
    BrowserPdfDocument.open(pdfBytes)
      .then((doc) => {
        if (cancelled) {
          doc.dispose();
          return;
        }
        opened = doc;
        const cache = new Map<number, PageText>();
        const linkCache = new Map<number, LabelledLink[]>();
        const seen = new Map<number, ReadPage>();
        const ownText = (page: number) => {
          const size = sizes[page - 1];
          return readingOrder(doc.getPageTextBoxes(page), size && size.height / size.width);
        };
        const outline = doc.getOutline();
        const sizes = doc.getPageSizes();
        const read = (page: number) => {
          const known = cache.get(page);
          if (known) return known;
          const seenThere = seen.get(page);
          if (!seenThere) return ownText(page);
          return seenText(seenThere, seenThere.adds ? ownText(page) : undefined);
        };
        setState({
          error: null,
          pdf: {
            doc,
            sizes,
            outline: outline.length > 0 ? outline : (toc ?? []),
            read,
            text: (page) => {
              const text = read(page);
              cache.set(page, text);
              return text;
            },
            links: (page) => {
              const known = linkCache.get(page);
              if (known) return known;
              const { words } = read(page);
              const links = doc.getPageLinks(page).map((link) => {
                const inside = words.filter(({ bbox }) => link.boxes.some((b) => covers(b, bbox)));
                return { ...link, text: textOf(inside, 0, inside.length - 1) };
              });
              linkCache.set(page, links);
              return links;
            },
            isSeen: (page) => seen.has(page),
            putSeen: (pages) => {
              for (const page of pages) {
                seen.set(page.pageNum, page);
                cache.delete(page.pageNum);
                linkCache.delete(page.pageNum);
              }
            },
          },
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error('[fairuz] could not open the PDF:', err);
        setState({
          pdf: null,
          error: i18n._(
            err instanceof UnreadablePdfError
              ? msg`This PDF can’t be opened. It may be damaged or password-protected.`
              : msg`Failed to open this file`,
          ),
        });
      });
    return () => {
      cancelled = true;
      opened?.dispose();
    };
    // The contents found at import only fill in for a PDF without its own: no reason to reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfBytes]);

  return state;
}
