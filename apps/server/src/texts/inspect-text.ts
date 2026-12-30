import { pageOfPlace, type TocEntry } from '@fairuz/contracts';
import { detectScriptDirection, type PdfInspectionResult } from '../pdf/pdfium-service.ts';
import type { SavedText } from './saved-text.ts';
import type { TextFile } from './text-file.ts';

/** Pages that a file is judged by. */
const SAMPLE = 5;
/** A page with fewer characters than this is a picture, or a blank. */
const FEW_CHARACTERS = 24;

/** What is known of a file with a text of its own once it is read, as of a PDF. */
export function inspectText(
  file: TextFile,
  { outline }: Pick<SavedText, 'outline'>,
): Omit<PdfInspectionResult, 'pageLabels' | 'samplePages'> & {
  pages: Array<{ pageNum: number; text: string }>;
} {
  const pages = file.pageStarts.map((_, i) => ({ pageNum: i + 1, text: file.wordsOf(i + 1) }));
  const lengthOf = (text: string) => text.replace(/\s+/g, '').length;
  const withWords = pages.filter(({ text }) => lengthOf(text) >= FEW_CHARACTERS);
  // Not by its first pages alone: those of a book can be a cover, a plate and a dedication. A table
  // can be small, and has no pictures.
  const isScanned = file.sheets.length === 0 && withWords.length * 4 < pages.length;
  const sample = (withWords.length > 0 ? withWords : pages).slice(0, SAMPLE);
  const texts = sample.map(({ text }) => text);
  const toc: TocEntry[] = outline
    .filter((entry) => entry.title)
    .map((entry) => ({
      title: entry.title,
      level: entry.level,
      pageNum: pageOfPlace(file.pageStarts, entry),
    }));
  return {
    pageCount: pages.length,
    toc,
    captureProfile: isScanned ? 'vision_first' : 'text_first',
    isScanned,
    scriptDirection: detectScriptDirection(texts),
    pages,
  };
}
