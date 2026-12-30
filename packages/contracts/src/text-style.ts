import { z } from 'zod';
import type { PageSize, ReadingPart, ReadingSheet } from './reading-text.ts';

/**
 * How the text of a file is set. The window shows a part of it in a frame, and the shell lays the
 * same document out for the tutor's picture of a chapter with ink on it: what is said here
 * decides where every line breaks, so both take it from here.
 *
 * Drawings on a chapter are saved with these settings and go by its lines. So another font, size or
 * margin moves what people have drawn already.
 */

/**
 * How the learner wants to read text. The same for every file. It is also saved with each stroke
 * on a text (`ChapterLayoutSchema`), and one that no longer fits this is left out: so a new setting
 * needs a default there, and a choice never goes away.
 */
export const TextSettingsSchema = z.object({
  /** Of body text, in CSS pixels. */
  size: z.number().min(4).max(200),
  /** `normal` is the book's own. `extra` is what WCAG 1.4.12 asks a reader to allow. */
  spacing: z.enum(['normal', 'wide', 'extra']),
  /** `book` is the book's own, or a serif for text that names none. */
  font: z.enum(['book', 'serif', 'sans']),
});
export type TextSettings = z.infer<typeof TextSettingsSchema>;

/** The widest a line of text gets, in sizes of its letters. */
export const TEXT_COLUMN = 42;

/** What a browser takes for text without a size, and most books build on. */
export const BROWSER_SIZE = 16;

/** The app's own fonts, as `app.css` names them. */
export const TEXT_FONTS = {
  serif:
    "'Literata Variable', 'Noto Naskh Arabic Variable', 'Noto Serif', Georgia, 'Times New Roman', serif",
  sans: "'Onest Variable', 'Noto Sans Arabic Variable', ui-sans-serif, system-ui, 'Segoe UI', sans-serif",
} as const;

/** Colours and fonts of the window, for a frame that has no access to them. */
export interface TextTheme {
  dark: boolean;
  text: string;
  link: string;
  line: string;
  serif: string;
  sans: string;
  /** The window's `@font-face` rules, with whole addresses. */
  fontFaces: string;
}

/** What text without a style of its own looks like: comes before the file's own styles. */
const BASE = `
:root { font: 16px/1.55 var(--fairuz-serif); }
math { font-family: 'STIX Two Math', math; }
math[display='block'] { margin-block: 0.75em; }
a[href] { color: var(--fairuz-link); }
`;

/** Otherwise the tint of words that are drawn cuts off the lower half of their letters. */
const DRAWN_WORDS = `
svg :is(text, tspan) { text-rendering: geometricPrecision !important; }
`;

/** What stays true whatever the file says. The space beside the text has room for margin marks. */
const RULES = `
html { overflow: hidden !important; background: none !important; color: var(--fairuz-text); overflow-wrap: break-word; }
body { color: var(--fairuz-text) !important; }
html, body { width: auto !important; height: auto !important; min-height: 0 !important; max-height: none !important; position: static !important; float: none !important; columns: auto !important; writing-mode: horizontal-tb !important; }
/* A chapter that keeps its lines does not go by the window. */
html { width: var(--fairuz-width, auto) !important; }
body { box-sizing: border-box; zoom: var(--fairuz-zoom, 1); max-width: ${TEXT_COLUMN}em !important; margin: 0 auto !important; padding: 2.5em max(1.75em, 36px / var(--fairuz-zoom, 1)) !important; background: none !important; }
img, svg, video { max-width: 100% !important; }
img, svg:not(svg svg) { max-height: calc(0.9 * var(--fairuz-window-height)) !important; object-fit: contain; }
img { height: auto; }
pre { white-space: pre-wrap !important; overflow-wrap: anywhere; }
math { max-width: 100%; }
/* Marked by fitWide, in in-page.ts. */
[data-fairuz-wide='smaller'] { zoom: var(--fairuz-fit) !important; }
[data-fairuz-wide='scrolls'] { max-width: 100% !important; overflow-x: auto !important; overflow-y: hidden !important; scrollbar-width: thin; }
table[data-fairuz-wide='scrolls'] { display: block !important; }
:root[data-fairuz-overflows] { overflow-x: auto !important; scrollbar-width: thin; }
a[href] { cursor: pointer; }
${DRAWN_WORDS}
/* What is on its own in a small frame: a footnote. It has no way back to where it is shown. */
:root[data-fairuz-note] body { padding: 0.75em 1em !important; }
:root[data-fairuz-note] body > * { display: block !important; position: static !important; transform: none !important; width: auto !important; height: auto !important; margin: 0 !important; }
:root[data-fairuz-note] body > li { list-style: none !important; }
:root[data-fairuz-note] :is([role~='doc-backlink'], [epub\\:type~='backlink']) { display: none !important; }
:root[data-fairuz-spacing='wide'] :is(body, p, li, dd, dt, blockquote, div, section, article, td, th) { line-height: 1.8 !important; }
:root[data-fairuz-spacing='extra'] :is(body, p, li, dd, dt, blockquote, div, section, article, td, th) { line-height: 2.1 !important; }
:root[data-fairuz-spacing='extra'] body { word-spacing: 0.16em !important; }
:root[data-fairuz-spacing='extra']:not(:is(:lang(ar), :lang(fa), :lang(ur), :lang(ps), :lang(ug), :lang(ckb), :lang(syr), :lang(zh), :lang(ja), :lang(ko))) body { letter-spacing: 0.06em !important; }
:root[data-fairuz-spacing='extra'] p { margin-block-end: 1.2em !important; }
:root:is([data-fairuz-font='serif'], [data-fairuz-font='sans']) :is(body, body *:not(pre, code, kbd, samp, tt, math, svg, :is(pre, code, kbd, samp, tt, math, svg) *)) { font-family: var(--fairuz-font) !important; }
/* A book writes for white paper. On a dark one its text is all of one colour, and what it drew
   keeps the paper it was drawn for. */
:root[data-fairuz-dark], :root[data-fairuz-dark] body { color: var(--fairuz-text) !important; }
:root[data-fairuz-dark] body *:not(img, svg, svg *) { color: inherit !important; background-color: transparent !important; border-color: var(--fairuz-line) !important; text-shadow: none !important; }
:root[data-fairuz-dark] :is(img, svg:not(svg svg)) { background-color: #fff !important; color: #000; }
:root[data-fairuz-dark] a[href], :root[data-fairuz-dark] a[href] *:not(img, svg, svg *) { color: var(--fairuz-link) !important; }
`;

/** The same for a page that says where everything on it is: only what we draw on it is ours. */
const pageRules = ({ width, height }: PageSize): string => `
html, body { width: ${width}px !important; height: ${height}px !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }
a[href] { cursor: pointer; }
${DRAWN_WORDS}
`;

/** The letters of a table, as a share of those of a text: more of it has to fit on a screen. */
const TABLE_LETTERS = 0.85;
/** Room on both sides of a table, for the marks in the margin. */
export const BESIDE_TABLE = 36;

/** What is multiplied by the sizes in a document, as the browser gets it. */
const zoomAt = (size: number, ratio = 1): string => ((size / BROWSER_SIZE) * ratio).toFixed(3);

/** How many CSS pixels a width in letters of a table is, for text of a size. */
export const tableUnit = (size: number): number =>
  BROWSER_SIZE * TABLE_LETTERS * Number(zoomAt(size));

/** How wide a table is, with the room beside it. It is never made narrower to fit. */
export function tableWidth(
  { numbersWidth, columns }: Pick<ReadingSheet, 'numbersWidth' | 'columns'>,
  size: number,
): number {
  const letters = columns.reduce((sum, { width }) => sum + width, numbersWidth);
  // A pixel more: with one too few, the frame would take the table for one that has to be fitted.
  return Math.ceil(letters * tableUnit(size)) + 1 + 2 * BESIDE_TABLE;
}

/**
 * What a page of a table looks like (`tables/pages.ts` in the server). What stands around the cells,
 * such as the numbers of the rows, is only drawn: it is no text of the file, and can't be selected.
 */
export const TABLE_STYLE = `
body { font-family: var(--fairuz-sans, sans-serif); }
table { table-layout: fixed; border-collapse: collapse; margin: 0 auto; font-size: ${TABLE_LETTERS}em; line-height: 1.45; font-variant-numeric: tabular-nums; }
caption { padding: 0 0 0.75em; text-align: start; }
caption h2 { margin: 0; font-size: 1.35em; line-height: 1.3; unicode-bidi: plaintext; }
td, th { border: 1px solid var(--fairuz-line, #d6d3d1); padding: 0.25em 0.5em; vertical-align: top; font-weight: 400; white-space: pre-wrap; overflow-wrap: anywhere; }
td { text-align: left; unicode-bidi: plaintext; }
table[dir='rtl'] td { text-align: right; }
td.n { direction: ltr; text-align: right; }
table[dir='rtl'] td.n { text-align: left; }
th { text-align: center; }
[data-sign]::before { content: attr(data-sign); opacity: 0.62; }
.head td, thead .head th { font-weight: 600; }
thead .head th:not(:first-child)::before { opacity: 1; }
`;

/** The same in a frame, where the pages of a table lie one right below the other. */
const TABLE_RULES = `
${TABLE_STYLE}
body { display: flow-root !important; max-width: none !important; padding: 0 calc(${BESIDE_TABLE}px / var(--fairuz-zoom, 1)) !important; }
.first { margin-top: 1.75em; }
.last { margin-bottom: 4em; }
/* The reader keeps the names of the columns above the rows. For who has it read out, they are here. */
.more thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.more tbody tr:first-child > * { border-top: 0; }
`;

/** For the value of an attribute. */
export const inAttribute = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/** What of the `<html>` says how its text is set. An attribute that is null is taken away. */
export interface TextDressing {
  style: Readonly<Record<string, string>>;
  attributes: Readonly<Record<string, string | null>>;
}

/** The learner's settings and the window's colours, for the document of a part. */
export function dressingOf({
  settings,
  theme,
  ratio,
  windowHeight,
  width = null,
}: {
  settings: TextSettings;
  theme: Omit<TextTheme, 'fontFaces'>;
  ratio: number;
  windowHeight: number;
  /** Of a chapter that keeps its lines, whatever the window does. */
  width?: number | null;
}): TextDressing {
  const zoom = (settings.size / BROWSER_SIZE) * ratio;
  return {
    style: {
      '--fairuz-zoom': zoomAt(settings.size, ratio),
      // In the units of the zoomed text.
      '--fairuz-window-height': `${Math.round(windowHeight / zoom)}px`,
      '--fairuz-width': width === null ? 'auto' : `${width}px`,
      '--fairuz-serif': theme.serif,
      '--fairuz-sans': theme.sans,
      '--fairuz-font': settings.font === 'sans' ? theme.sans : theme.serif,
      '--fairuz-text': theme.text,
      '--fairuz-link': theme.link,
      '--fairuz-line': theme.line,
      'color-scheme': theme.dark ? 'dark' : 'light',
    },
    attributes: {
      'data-fairuz-dark': theme.dark ? '' : null,
      'data-fairuz-spacing': settings.spacing,
      'data-fairuz-font': settings.font,
    },
  };
}

/**
 * The document of one part. The window dresses it once it is there; elsewhere it comes dressed.
 */
export function frameDocument(
  part: ReadingPart,
  {
    head = '',
    mathFont,
    fontFaces,
    more = '',
    dressing,
  }: {
    /** What has to come before anything of the file. */
    head?: string;
    /** The address of the font for formulas. */
    mathFont: string;
    fontFaces: string;
    /** Rules of whoever shows it, which must not change where anything is. */
    more?: string;
    dressing?: TextDressing;
  },
): string {
  const attributes: Record<string, string> = { ...part.root };
  if (dressing) {
    const style = Object.entries(dressing.style).map(([name, value]) => `${name}: ${value}`);
    attributes['style'] = [part.root['style'], ...style].filter(Boolean).join('; ');
    for (const [name, value] of Object.entries(dressing.attributes)) {
      if (value !== null) attributes[name] = value;
    }
  }
  const root = Object.entries(attributes)
    .map(([name, value]) => ` ${name}="${inAttribute(value)}"`)
    .join('');
  return `<!doctype html><html${root}><head><meta charset="utf-8">${head}<style>${fontFaces}
@font-face { font-family: 'STIX Two Math'; src: url('${mathFont}') format('woff2'); }
${part.page ? 'html { background-color: #fff; }' : BASE}</style>${part.head}<style>${part.page ? pageRules(part.page) : RULES}${part.isTable ? TABLE_RULES : ''}${more}</style></head>${part.body}</html>`;
}
