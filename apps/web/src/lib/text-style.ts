import {
  BROWSER_SIZE,
  dressingOf,
  frameDocument as documentOf,
  inAttribute,
  type ReadingPart,
  TEXT_COLUMN,
  type TextSettings,
  type TextTheme,
} from '@fairuz/contracts';
import { type Tint, tintName } from './text-marks.ts';

export const TEXT_SIZES = [14, 15, 16, 17, 18, 20, 22, 24, 28, 32, 40, 48, 64];
export const USUAL_TEXT: TextSettings = { size: 18, spacing: 'normal', font: 'book' };
/** The next size up or down. */
export function nextTextSize(size: number, direction: 1 | -1): number {
  return direction === 1
    ? (TEXT_SIZES.find((next) => next > size) ?? TEXT_SIZES.at(-1)!)
    : (TEXT_SIZES.findLast((next) => next < size) ?? TEXT_SIZES[0]!);
}

/**
 * The same colours as on pages (see `page-marks.tsx`), and what they become on a dark ground.
 * What is not only a colour is underlined too, for who can't tell them apart.
 */
const TINT_COLOURS: Record<
  Tint,
  { light: string; dark: string; line?: string; darkLine?: string; isOver?: boolean }
> = {
  mark: {
    light: 'transparent',
    dark: 'transparent',
    line: 'solid #017e99',
    darkLine: '#3ac2dd',
  },
  passage: {
    light: 'rgb(1 126 153 / 0.16)',
    dark: 'rgb(58 194 221 / 0.16)',
    line: 'solid #017e99',
    darkLine: '#3ac2dd',
  },
  saved: { light: 'rgb(255 216 77 / 0.55)', dark: 'rgb(255 201 31 / 0.28)' },
  open: { light: 'rgb(255 201 31 / 0.8)', dark: 'rgb(255 201 31 / 0.4)' },
  found: { light: 'rgb(255 185 161 / 0.65)', dark: 'rgb(255 158 125 / 0.35)' },
  current: {
    light: 'rgb(255 158 125 / 0.75)',
    dark: 'rgb(255 158 125 / 0.45)',
    line: 'solid var(--fairuz-text)',
  },
  pending: { light: 'rgb(1 126 153 / 0.25)', dark: 'rgb(58 194 221 / 0.3)' },
  // A strip over words that are to be remembered: nothing of them is seen.
  covered: { light: '#114858', dark: '#2b5a68', isOver: true },
};
const TINT_RULES = Object.entries(TINT_COLOURS)
  .map(
    ([tint, { light, dark, line, darkLine, isOver }]) =>
      `::highlight(${tintName(tint as Tint)}) { background-color: ${light};${isOver ? ' color: transparent;' : ''}${line ? ` text-decoration: underline 2px ${line};` : ''} }
:root[data-fairuz-dark] ::highlight(${tintName(tint as Tint)}) { background-color: ${dark};${darkLine ? ` text-decoration-color: ${darkLine};` : ''} }`,
  )
  .join('\n');

/** Only colours: what decides where a line breaks is in `text-style.ts` of the contracts. */
const COLOUR_RULES = `
::selection { background: ${TINT_COLOURS.pending.light}; }
:root[data-fairuz-dark] ::selection { background: ${TINT_COLOURS.pending.dark}; }
${TINT_RULES}
`;

/** Beside a page of a fixed size, for the marks in the margin. */
const PAGE_MARGIN = 36;

/** How wide a page of a fixed size is shown: like a column of text, so its size does the same. */
export const pageWidth = ({ size }: TextSettings, view: number): number =>
  Math.max(200, Math.min(view - 2 * PAGE_MARGIN, size * TEXT_COLUMN));

/** All that a frame with a stranger's book in it may load. It runs nothing: see `text-frame.tsx`. */
export function framePolicy(files: string, appOrigin: string): string {
  return [
    "default-src 'none'",
    `style-src 'unsafe-inline' ${files}`,
    `img-src ${files} data:`,
    `font-src ${files} data: ${appOrigin}`,
    `base-uri ${files}`,
    "form-action 'none'",
  ].join('; ');
}

/** The document of one part. `files` is the address of what the file holds. */
export function frameDocument(
  part: ReadingPart,
  { files, policy, theme }: { files: string; policy: string; theme: TextTheme },
): string {
  const path = part.path.split('/').map(encodeURIComponent).join('/');
  return documentOf(part, {
    head: `<meta http-equiv="Content-Security-Policy" content="${inAttribute(policy)}"><meta name="referrer" content="no-referrer"><meta http-equiv="x-dns-prefetch-control" content="off"><base href="${inAttribute(files + path)}">`,
    mathFont: `${files}fairuz/math.woff2`,
    fontFaces: theme.fontFaces,
    more: COLOUR_RULES,
  });
}

/** Puts the learner's settings and the window's colours on a frame's document. */
export function dressFrame(root: HTMLElement, look: Parameters<typeof dressingOf>[0]): void {
  const { style, attributes } = dressingOf(look);
  for (const [name, value] of Object.entries(style)) root.style.setProperty(name, value);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
}

/** Fewer characters than this may all be a heading. */
const ENOUGH_TEXT = 1500;

/**
 * What to multiply a book's sizes by so that its body text has the size a browser would give it.
 * Null when a part has too little text to tell. Books that are near it keep their own sizes.
 */
export function sizeRatio(document: Document): number | null {
  const lengths = new Map<number, number>();
  let total = 0;
  for (const element of document.querySelectorAll('p, li, dd, blockquote, div')) {
    let own = 0;
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) own += (node as Text).data.trim().length;
    }
    if (own === 0) continue;
    const size = parseFloat(document.defaultView!.getComputedStyle(element).fontSize);
    lengths.set(size, (lengths.get(size) ?? 0) + own);
    total += own;
    if (total > ENOUGH_TEXT * 20) break;
  }
  if (total < ENOUGH_TEXT) return null;
  const [size] = [...lengths].reduce((a, b) => (b[1] > a[1] ? b : a));
  const ratio = BROWSER_SIZE / size;
  return ratio > 0.88 && ratio < 1.15 ? 1 : Math.max(0.5, Math.min(2.5, ratio));
}
