import { strToU8, zipSync } from 'fflate';

const CONTAINER =
  '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>';

/** For tests: a chapter as an EPUB has it. */
export function chapter(body: string, head = ''): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title/><link rel="stylesheet" href="../css/book.css"/>${head}</head><body class="text">${body}</body></html>`;
}

export interface Book {
  language?: string;
  /** By path below OEBPS; the chapters are `text/*.xhtml`, in this order. */
  files: Record<string, string | Uint8Array>;
  spine?: string;
  manifest?: string;
  meta?: Record<string, string>;
}

/** For tests: an EPUB with these files. */
export function epub({
  language = 'en',
  files,
  spine,
  manifest = '',
  meta = {},
}: Book): Uint8Array {
  const chapters = Object.keys(files).filter((path) => path.startsWith('text/'));
  const items = chapters.map(
    (path, i) => `<item id="c${i}" href="${path}" media-type="application/xhtml+xml"/>`,
  );
  const book = `<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/">
<metadata><dc:language>${language}</dc:language></metadata>
<manifest>${items.join('')}${manifest}</manifest>
<spine>${spine ?? chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`;
  const all: Record<string, string | Uint8Array> = {
    'META-INF/container.xml': CONTAINER,
    'OEBPS/book.opf': book,
    ...meta,
    ...Object.fromEntries(Object.entries(files).map(([path, file]) => [`OEBPS/${path}`, file])),
  };
  return zipSync(
    Object.fromEntries(
      Object.entries(all).map(([path, file]) => [
        path,
        typeof file === 'string' ? strToU8(file) : file,
      ]),
    ),
  );
}

export const NAV =
  '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>';
