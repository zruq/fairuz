import { Readability } from '@mozilla/readability';
import { type Element, Text } from 'domhandler';
import { DomUtils, parseDocument } from 'htmlparser2';
import { parseHTML } from 'linkedom';
import { shownWebAddress, addressOf, decoded } from '@fairuz/contracts';
import { userError } from '../user-error.ts';
import { formulaHtml, writeOutFences } from './formulas.ts';
import {
  elementsIn,
  escapeHtml,
  isRtlLanguage,
  outerHtml,
  REMOVED,
  removeAll,
  type SourceDocument,
  TEXT_STYLE,
} from './source-document.ts';

/** A web page as it was on screen. */
export interface SeenPage {
  address: string;
  title: string;
  /** Without what is hidden, and with whole addresses. */
  html: string;
  /** By their address in the page. */
  pictures: ReadonlyMap<string, { bytes: Uint8Array; type: string }>;
  savedAt: Date;
}

/** Less text than this is a notice, or a page that could not be read, unless it has pictures. */
const LEAST_TEXT = 200;
/** Pixels on screen. */
const LEAST_DRAWING = 200 * 200;
/** An article is found when it has at least this much; on a page of links it is something else. */
const LEAST_ARTICLE = 1500;

const WEB_STYLE = `
h1 { font-size: 1.6em; }
h2 { font-size: 1.3em; }
h3 { font-size: 1.12em; }
h4, h5, h6 { font-size: 1em; }
.about { margin: 0 0 0.4em; font-size: 0.8em; line-height: 1.4; color: #57534e; }
.top { margin-bottom: 1.4em; padding-bottom: 0.6em; border-bottom: 0.5pt solid #ccc; }
figure { margin: 0 0 1em; }
figcaption, caption { font-size: 0.85em; color: #57534e; }
img { height: auto; }
table { font-size: 0.85em; }
table.plain > * > tr > * { border: none; }
a { color: inherit; text-decoration: underline #a8a29e; }
:is(h1, h2, h3, h4, h5, h6) a { text-decoration: none; }
`;

/** What is used of an element here: the server has no types for a browser's page. */
interface DomElement {
  textContent: string | null;
  innerHTML: string;
  outerHTML: string;
  readonly localName: string;
  readonly parentElement: DomElement | null;
  readonly children: Iterable<DomElement>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
  closest(selector: string): DomElement | null;
  querySelectorAll(selector: string): Iterable<DomElement>;
  cloneNode(deep: boolean): DomElement;
  remove(): void;
}
interface Dom {
  documentElement: DomElement;
  body: DomElement;
}
type ReadableDom = ConstructorParameters<typeof Readability>[0];

const all = (within: DomElement, selector: string): DomElement[] =>
  Array.from(within.querySelectorAll(selector));
const lengthOf = (element: DomElement): number =>
  (element.textContent ?? '').replace(/\s+/g, ' ').length;
const oneLine = (text: string | null | undefined): string =>
  (text ?? '').replace(/\s+/g, ' ').trim();

const FORMULA = 'data-fairuz-formula';
/** What the snapshot says stands before an item of a list, see `page-snapshot.ts`. */
const MARKER = 'data-fairuz-marker';
/** The name of a kind of number or sign, or the sign itself. */
const IS_MARKER = /^(?:[a-z]+(?:-[a-z]+)*|"[^"\\]{1,8}")$/;

/**
 * Takes the formulas out, as MathML, and leaves their places: a page can be made of little else,
 * and what is looked for here is not in them.
 */
function takeFormulas(document: Dom): string[] {
  return all(document.body, `math, [${FORMULA}]`).map((element, i) => {
    const [, kind, source = ''] =
      /^(\w+):([\s\S]*)$/.exec(element.getAttribute(FORMULA) ?? '') ?? [];
    const math =
      kind === undefined
        ? element.outerHTML
        : kind === 'mathml'
          ? source
          : formulaHtml(source, kind === 'block');
    element.outerHTML = `<span ${FORMULA}="${i}">x</span>`;
    return math.replace(/<(annotation(?:-xml)?)\b[\s\S]*?<\/\1>/g, '');
  });
}

const withFormulas = (html: string, formulas: readonly string[]): string =>
  html.replace(
    new RegExp(`<span ${FORMULA}="(\\d+)">x</span>`, 'g'),
    (_, i) => formulas[Number(i)] ?? '',
  );

/** What surrounds every page of a site, and what sites themselves leave out on paper. */
const FRAME =
  'nav, form, dialog, [role=navigation], [role=banner], [role=contentinfo], [role=search], [role=dialog], [role=menu], [aria-hidden=true], .noprint, .no-print, .d-print-none, .hidden-print, .mw-editsection, .vector-dropdown';
const MARK = 'data-fairuz-block';
const BLOCKS = 'p, li, dd, dt, td, th, pre, blockquote, h1, h2, h3, h4, h5, h6';

/**
 * The part of the page that is its text. Readability finds where that is, and also drops what
 * looks like an advertisement to it: introductions, references, pictures. So it only points to
 * the place, and what is there is kept.
 */
function findText(document: Dom): { root: DomElement; article: ReturnType<Readability['parse']> } {
  // Some sites put all of a page in a form, or hide it from screen readers behind a question.
  const half = lengthOf(document.body) / 2;
  for (const element of all(document.body, `${FRAME}, header, footer`)) {
    const isPart =
      /^(?:header|footer)$/.test(element.localName) &&
      element.closest('main, article, section, [role=main]') !== null;
    if (!isPart && lengthOf(element) < half) element.remove();
  }
  for (const [i, block] of all(document.body, BLOCKS).entries()) {
    block.setAttribute(MARK, String(i));
  }
  const body = document.body.cloneNode(true);
  // It takes the page apart.
  const article = new Readability(document as unknown as ReadableDom).parse();
  const kept = new Set(
    Array.from((article?.content ?? '').matchAll(/ data-fairuz-block="(\d+)"/g), ([, i]) => i),
  );

  const [main, second] = all(body, 'main, [role=main]');
  let found = 0;
  const textOf = new Map<DomElement, number>();
  for (const block of all(body, `[${MARK}]`)) {
    if (!kept.has(block.getAttribute(MARK) ?? '')) continue;
    const length = lengthOf(block);
    found += length;
    for (let up: DomElement | null = block; up; up = up.parentElement) {
      textOf.set(up, (textOf.get(up) ?? 0) + length);
    }
  }
  if (found < LEAST_ARTICLE) return { root: main && !second ? main : body, article };

  removeLists(body, kept);
  let root = body;
  for (let next: DomElement | undefined = body; next && !next.hasAttribute(MARK);) {
    root = next;
    next = Array.from(root.children).find((child) => (textOf.get(child) ?? 0) >= found * 0.9);
  }
  // Out again, to what stands before and after it, as long as that is little.
  const most = lengthOf(root) * 1.25 + 500;
  while (root !== main && root.parentElement && lengthOf(root.parentElement) <= most) {
    root = root.parentElement;
  }
  return { root, article };
}

/** Lists of other pages: “Related”, “Next”, “Most read”. */
function removeLists(root: DomElement, kept: ReadonlySet<string | undefined>): void {
  for (const element of all(root, 'ul, ol, div, section, aside, table')) {
    const links = all(element, 'a[href]').filter(
      (link) => !link.getAttribute('href')?.includes('#'),
    );
    if (links.length < 3) continue;
    const isText = all(element, `[${MARK}]`).some((block) =>
      kept.has(block.getAttribute(MARK) ?? ''),
    );
    if (isText) continue;
    const linked = links.reduce((sum, link) => sum + lengthOf(link), 0);
    if (linked > lengthOf(element) * 0.7) element.remove();
  }
}

/** Takes out the page's own title, which does not have the name of the site in it. */
function takeTitle(root: DomElement, page: SeenPage, formulas: readonly string[]): string | null {
  const title = oneLine(page.title);
  /** The title is that, or goes on with something else: “Cells | Biology”. */
  const isTitle = ({ textContent }: DomElement) => {
    const text = oneLine(textContent).toLowerCase();
    const rest = title.slice(text.length);
    return title.toLowerCase().startsWith(text) && /^\s*(?:$|[^\s\p{L}\p{N}])/u.test(rest);
  };
  const [main, lower] = ['h1', 'h2'].map((name) =>
    all(root, name).filter(({ textContent }) => oneLine(textContent)),
  ) as [DomElement[], DomElement[]];
  const own = [...main, ...lower].find(isTitle) ?? (main.length === 1 ? main[0] : null);
  if (!own) return null;
  own.remove();
  return oneLine(DomUtils.textContent(parseDocument(withFormulas(own.innerHTML, formulas))));
}

function dateIn(language: string, date: Date, timeZone?: string): string {
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone }).format(date);
  }
}

/** A day without a time, which many pages give as midnight in UTC. */
const ONLY_A_DAY = /^\d{4}-\d\d-\d\d(?:T00:00(?::00(?:\.0+)?)?(?:Z|[+-]00:?00))?$/;

/** When a page came out. A day without a time is that day wherever it is read. */
const publishedIn = (language: string, time: string): string =>
  dateIn(language, new Date(time), ONLY_A_DAY.test(time.trim()) ? 'UTC' : undefined);

/** The words of a web page and its pictures, with where it comes from at the top. */
export function readWebPage(
  page: SeenPage,
  /** The address to show. */
  webAddress: string,
): { title: string; document: SourceDocument } {
  const dom: Dom = parseHTML(page.html).document;
  const formulas = takeFormulas(dom);
  const [givenLanguage, givenDirection] = ['lang', 'dir'].map((name) =>
    dom.documentElement.getAttribute(name),
  );
  const { root, article } = findText(dom);
  const title =
    takeTitle(root, page, formulas) ||
    oneLine(article?.title) ||
    oneLine(page.title) ||
    shownWebAddress(webAddress);
  const language = givenLanguage || article?.lang || 'en';
  const direction = givenDirection || article?.dir || (isRtlLanguage(language) ? 'rtl' : 'ltr');

  const document: SourceDocument = {
    sources: [],
    assets: new Map(),
    outline: [],
    printedPages: [],
  };
  const body = parseDocument(withFormulas(root.innerHTML, formulas));
  const elements = elementsIn(body);
  const hasDrawing = elements.some(isDrawing);
  prepare(elements, page, document);
  const hasPicture = hasDrawing || document.assets.size > 0;
  if (oneLine(DomUtils.textContent(body)).length < LEAST_TEXT && !hasPicture) {
    throw userError('page_empty', {}, `Nothing to read at ${page.address}`);
  }

  const about = [
    oneLine(article?.byline),
    oneLine(article?.siteName),
    article?.publishedTime ? publishedIn(language, article.publishedTime) : '',
  ];
  const from = `<bdi dir="ltr"><a href="${escapeHtml(webAddress)}">${escapeHtml(shownWebAddress(webAddress))}</a></bdi>`;
  const top = [
    title ? `<h1 id="fairuz-title">${escapeHtml(title)}</h1>` : '',
    about.some(Boolean)
      ? `<p class="about">${escapeHtml(about.filter(Boolean).join(' · '))}</p>`
      : '',
    `<p class="about">${from} · ${escapeHtml(dateIn(language, page.savedAt))}</p>`,
  ];
  if (title) {
    document.outline.unshift({ title, level: 1, place: { source: 0, id: 'fairuz-title' } });
  }
  const html = outerHtml(body);
  document.sources.push({
    path: 'page.html',
    html: `<!doctype html><html lang="${escapeHtml(language)}" dir="${direction === 'rtl' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>${TEXT_STYLE}${WEB_STYLE}</style></head><body><div class="top">${top.join('')}</div>${html}</body></html>`,
    page: null,
  });
  return { title, document };
}

/**
 * A diagram that the page drew itself, which comes within the page rather than as a file. A notice
 * with nothing to read often has a drawing too: its logo.
 */
function isDrawing({ name, attribs }: Element): boolean {
  if (name !== 'img' || !attribs['src']?.startsWith('data:')) return false;
  return Number(attribs['width']) * Number(attribs['height']) >= LEAST_DRAWING;
}

/** Makes the text ready to be shown, and notes its headings. */
function prepare(elements: Element[], page: SeenPage, document: SourceDocument): void {
  const [ownAddress] = page.address.split('#');
  const ids = new Set(elements.flatMap(({ attribs }) => attribs['id'] ?? []));
  const unwanted: Element[] = [];
  for (const element of elements) {
    const { name, attribs } = element;
    if (REMOVED.has(name) || name === 'style') {
      unwanted.push(element);
      continue;
    }
    const marker = attribs[MARKER] ?? '';
    for (const attribute of Object.keys(attribs)) {
      if (attribute === 'class' || attribute.startsWith('data-')) delete attribs[attribute];
    }
    if (IS_MARKER.test(marker)) attribs['style'] = `list-style-type: ${marker}`;
    if (name === 'mfenced') writeOutFences(element);
    if (name === 'img') showPicture(element, page, document);
    if (name === 'table') fitTable(element);
    if (name === 'a') {
      const [address, id] = (attribs['href'] ?? '').split('#');
      if (id && address === ownAddress && ids.has(decoded(id))) {
        attribs['href'] = addressOf({ source: 0, id: decoded(id) });
      } else if (!/^(?:https?|mailto):/i.test(attribs['href'] ?? '')) {
        delete attribs['href'];
      }
    }
    if (/^h[1-6]$/.test(name)) {
      const title = oneLine(DomUtils.textContent(element.children));
      if (!title) continue;
      attribs['id'] ||= `fairuz-heading-${document.outline.length}`;
      const level = Math.max(2, Number(name[1]));
      document.outline.push({ title, level, place: { source: 0, id: attribs['id'] } });
    }
  }
  removeAll(unwanted);
}

/** Without lines when it only puts things side by side. */
function fitTable(table: Element): void {
  const inside = elementsIn(table);
  const rows = inside.filter(({ name }) => name === 'tr');
  const cells = inside.filter(({ name }) => name === 'td' || name === 'th');
  const isPlain =
    /^(?:presentation|none)$/.test(table.attribs['role'] ?? '') ||
    (!inside.some(({ name }) => name === 'th' || name === 'caption') &&
      (rows.length === 1 || cells.some((cell) => !DomUtils.textContent(cell).trim())));
  if (isPlain) table.attribs['class'] = 'plain';
}

function showPicture(image: Element, { pictures }: SeenPage, document: SourceDocument): void {
  const { src = '', alt = '', width } = image.attribs;
  const picture = pictures.get(src);
  const name = picture && pictureName([...pictures.keys()].indexOf(src));
  if (name) document.assets.set(name, picture);
  if (!name && !src.startsWith('data:image/')) {
    return DomUtils.replaceElement(image, new Text(alt));
  }
  image.attribs = { src: name ? `/${name}` : src, alt, ...(width ? { width } : {}) };
}

/** What a picture is called in the text, by its place among those that were saved with the page. */
const pictureName = (index: number): string => `pictures/${index}`;

/** The pictures of a page, for its text that was made ready before. */
export const picturesOf = ({ pictures }: SeenPage): SourceDocument['assets'] =>
  new Map([...pictures.values()].map((picture, i) => [pictureName(i), picture]));
