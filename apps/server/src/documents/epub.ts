import { addressOf, decoded, type PageSize, type Place } from '@fairuz/contracts';
import { posix } from 'node:path';
import { type AnyNode, type Document, Element, isTag, Text } from 'domhandler';
import { unzipSync } from 'fflate';
import { DomUtils, parseDocument } from 'htmlparser2';
import { userError } from '../user-error.ts';
import { writeOutFences } from './formulas.ts';
import {
  elementsIn,
  isRtlLanguage,
  localName,
  outerHtml,
  parseXml,
  REMOVED,
  removeAll,
  type SourceDocument,
} from './source-document.ts';

const MAX_UNZIPPED_BYTES = 1024 ** 3;
const MAX_ENTRIES = 20_000;

/** What a page can show, by the ending of its name. */
const ASSET_TYPES: Record<string, string> = {
  css: 'text/css; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

const typeOf = (path: string): string | undefined =>
  ASSET_TYPES[posix.extname(path).slice(1).toLowerCase()];

/** Fonts scrambled so that they cannot be taken out of the book: no protection of its text. */
const FONT_SCRAMBLING = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
]);

/** Where a book says which of its files are encrypted. */
const ENCRYPTED_LIST = 'META-INF/encryption.xml';

interface ManifestItem {
  path: string;
  type: string;
  properties: string[];
}

type Entries = Record<string, Uint8Array>;

function openZip(bytes: Uint8Array, isNeeded = (_name: string): boolean => true): Entries {
  let total = 0;
  let count = 0;
  try {
    return unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        total += originalSize;
        count += 1;
        if (total > MAX_UNZIPPED_BYTES || count > MAX_ENTRIES) throw new Error('Too much inside');
        return isNeeded(name) && !/\.(?:js|mp3|m4a|m4v|mp4|og[agv]|webm|smil)$/i.test(name);
      },
    });
  } catch (err) {
    throw userError('file_unreadable', {}, `EPUB not opened: ${String(err)}`);
  }
}

/** Text in the encoding it says it is in, UTF-8 when it says nothing. */
export function readText(bytes: Uint8Array): string {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const named = /^\s*(?:<\?xml[^>]*encoding=["']([\w.:-]+)["']|@charset "([\w.:-]+)")/.exec(start);
  const isUtf16 =
    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const encoding = isUtf16
    ? bytes[0] === 0xff
      ? 'utf-16le'
      : 'utf-16be'
    : (named?.[1] ?? named?.[2] ?? 'utf-8');
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** Where an address in the file `from` leads, within the book. */
function resolvePath(from: string, address: string): string {
  const path = posix.join('/', posix.dirname(from), decoded(address));
  return path.slice(1);
}

const titleOf = (nodes: AnyNode | AnyNode[]): string =>
  DomUtils.textContent(nodes).replace(/\s+/g, ' ').trim();

const childrenOf = (node: Element, name: string): Element[] =>
  node.children.filter((child): child is Element => isTag(child) && localName(child) === name);

/** What the book says is encrypted: fonts that are only scrambled, and everything else. */
function encryptedFiles(entries: Entries) {
  const fonts = new Set<string>();
  const others = new Set<string>();
  const listed = entries[ENCRYPTED_LIST];
  for (const data of listed ? elementsIn(parseXml(readText(listed))) : []) {
    if (localName(data) !== 'encrypteddata') continue;
    const [method] = childrenOf(data, 'encryptionmethod');
    const reference = elementsIn(data).find((el) => localName(el) === 'cipherreference');
    const isFont = FONT_SCRAMBLING.has(method?.attribs['Algorithm'] ?? '');
    (isFont ? fonts : others).add(decoded(reference?.attribs['URI'] ?? ''));
  }
  return { fonts, others };
}

/** An encrypted chapter is noise, full of control characters. */
function isMarkup(bytes: Uint8Array): boolean {
  const start = readText(bytes.subarray(0, 1000));
  return /^\s*(?:<|$)/.test(start) && !/[^\P{Cc}\s]/u.test(start);
}

/**
 * Refuses a book with a chapter that only its store's app can read. Signs of a lock are not enough:
 * they can be there when every chapter is readable. Neither is one readable chapter a sign that the
 * others are: the contents of a locked book are left open.
 */
function refuseLocked(entries: Entries, chapters: ManifestItem[], encrypted: Set<string>): void {
  const hasLock =
    encrypted.size > 0 || entries['META-INF/license.lcpl'] || entries['META-INF/sinf.xml'];
  if (!hasLock) return;
  const isLocked = ({ path, type }: ManifestItem) =>
    type.startsWith('image/') ? encrypted.has(path) : !isMarkup(entries[path]!);
  if (chapters.some(isLocked)) throw userError('file_protected', {}, 'EPUB with DRM');
}

/** The book's list of its files, and what it says about itself. */
function readPackage(entries: Entries) {
  const container = entries['META-INF/container.xml'];
  const named =
    container &&
    elementsIn(parseXml(readText(container))).find((el) => localName(el) === 'rootfile')?.attribs[
      'full-path'
    ];
  const path = named ?? Object.keys(entries).find((name) => name.endsWith('.opf'));
  const file = path ? entries[path] : undefined;
  if (!path || !file) throw userError('file_unreadable', {}, 'EPUB without a package file');

  const items = new Map<string, ManifestItem>();
  const order: Array<{ id: string; linear: boolean; properties: string }> = [];
  let language: string | null = null;
  let ncx: string | undefined;
  let isFixed = false;
  for (const element of elementsIn(parseXml(readText(file)))) {
    const { attribs } = element;
    switch (localName(element)) {
      case 'item':
        if (!attribs['id'] || !attribs['href']) break;
        items.set(attribs['id'], {
          path: resolvePath(path, attribs['href']),
          type: attribs['media-type'] ?? '',
          properties: (attribs['properties'] ?? '').split(/\s+/),
        });
        break;
      case 'spine':
        ncx = attribs['toc'];
        break;
      case 'itemref':
        order.push({
          id: attribs['idref'] ?? '',
          linear: attribs['linear'] !== 'no',
          properties: attribs['properties'] ?? '',
        });
        break;
      case 'language':
        language ??= titleOf(element) || null;
        break;
      case 'meta':
        if (attribs['property'] === 'rendition:layout') {
          isFixed = titleOf(element) === 'pre-paginated';
        }
        break;
    }
  }
  // Notes and the like that the text only links to come last.
  const spine = [...order.filter((ref) => ref.linear), ...order.filter((ref) => !ref.linear)]
    .map(({ id, properties }) => ({
      item: items.get(id),
      fixed: properties.includes('layout-pre-paginated')
        ? true
        : properties.includes('layout-reflowable')
          ? false
          : isFixed,
    }))
    .filter((ref): ref is { item: ManifestItem; fixed: boolean } =>
      Boolean(ref.item && entries[ref.item.path]),
    );
  if (spine.length === 0) throw userError('file_unreadable', {}, 'EPUB with nothing to read');
  const all = [...items.values()];
  return {
    spine,
    language,
    contents: all.find((item) => item.properties.includes('nav')),
    oldContents:
      (ncx ? items.get(ncx) : undefined) ?? all.find((item) => item.type.includes('dtbncx')),
  };
}

/** The size of a page that says how big it is. */
function fixedSize(document: Document): PageSize | null {
  for (const { name, attribs } of elementsIn(document)) {
    if (name === 'meta' && attribs['name'] === 'viewport') {
      const size = (side: string) =>
        Number(new RegExp(`${side}\\s*=\\s*([\\d.]+)`).exec(attribs['content'] ?? '')?.[1]);
      const [width, height] = [size('width'), size('height')];
      if (width > 0 && height > 0) return { width, height };
    }
    if (name === 'svg') {
      const [, , width, height] = (attribs['viewBox'] ?? '').split(/[\s,]+/).map(Number);
      if (width && height && width > 0 && height > 0) return { width, height };
    }
  }
  return null;
}

const modernCss = (css: string): string =>
  css.replaceAll('-epub-', '').replace(/@charset\s[^;]*;/gi, '');

/** The pictures, styles and fonts of a book, by path. */
function assetsIn(entries: Entries, scrambled: ReadonlySet<string>): SourceDocument['assets'] {
  const assets: SourceDocument['assets'] = new Map();
  for (const [path, file] of Object.entries(entries)) {
    const type = typeOf(path);
    if (!type || scrambled.has(path)) continue;
    const isCss = type.startsWith('text/css');
    assets.set(path, { type, bytes: isCss ? Buffer.from(modernCss(readText(file))) : file });
  }
  return assets;
}

/** The same without the chapters, for a book whose text was made ready before. */
export function readEpubAssets(bytes: Uint8Array): SourceDocument['assets'] {
  const entries = openZip(bytes, (name) => name === ENCRYPTED_LIST || typeOf(name) !== undefined);
  return assetsIn(entries, encryptedFiles(entries).fonts);
}

/** A book's chapters, each as the book wrote it. */
export function readEpub(bytes: Uint8Array): SourceDocument {
  const entries = openZip(bytes);
  const encrypted = encryptedFiles(entries);
  const { spine, language, contents, oldContents } = readPackage(entries);
  refuseLocked(
    entries,
    spine.map(({ item }) => item),
    encrypted.others,
  );
  const sourceOf = new Map<string, number>();
  spine.forEach(({ item }, index) => {
    if (!sourceOf.has(item.path)) sourceOf.set(item.path, index);
  });
  const placeOf = (from: string, address: string | undefined): Place | null => {
    if (!address) return null;
    const [path = '', id] = address.split('#');
    const source = sourceOf.get(path ? resolvePath(from, path) : from);
    return source === undefined ? null : { source, id: id ? decoded(id) : null };
  };

  const document: SourceDocument = {
    sources: [],
    assets: assetsIn(entries, encrypted.fonts),
    outline: [],
    printedPages: [],
  };
  const pageBreaks: SourceDocument['printedPages'] = [];

  /** Nothing is fetched from the internet, and some books name pictures they don't have. */
  const canShow = (address: string | undefined, from: string): boolean =>
    /^data:/i.test(address ?? '') || Boolean(address && entries[resolvePath(from, address)]);

  /** Makes the text ready to be shown, and notes where printed pages start. */
  function prepare(root: Element, path: string, source: number): void {
    const unwanted: Element[] = [];
    for (const element of elementsIn(root)) {
      const { attribs } = element;
      // `m:math` means nothing outside XML, and `svg:script` is a script like any other.
      if (/^(?:m|mml|svg):/.test(element.name)) element.name = localName(element);
      if (REMOVED.has(element.name)) {
        unwanted.push(element);
        continue;
      }
      if (element.name === 'img' && !canShow(attribs['src'], path)) {
        DomUtils.replaceElement(element, new Text(attribs['alt'] ?? ''));
        continue;
      }
      if (element.name === 'mfenced') writeOutFences(element);
      if (element.name === 'object') {
        const { data = '', type } = attribs;
        const shown = /^data:([^;,]*)/i.exec(data)?.[1] ?? type ?? typeOf(data) ?? '';
        delete attribs['data'];
        if (/^image\//i.test(shown) && canShow(data, path)) {
          element.name = 'img';
          attribs['src'] = data;
          attribs['alt'] ??= attribs['aria-label'] ?? titleOf(element);
          element.children = [];
        } else {
          // What the book has for readers that cannot show it.
          element.name = 'div';
        }
      }
      if (element.name === 'a') {
        const address = (attribs['href'] ?? attribs['xlink:href'])?.trim();
        delete attribs['xlink:href'];
        if (address !== undefined && !/^(?:https?|mailto):/i.test(address)) {
          const place = placeOf(path, address);
          if (place) attribs['href'] = addressOf(place);
          else delete attribs['href'];
        }
      }
      if (attribs['xml:lang']) attribs['lang'] ??= attribs['xml:lang'];
      if (attribs['style']) attribs['style'] = modernCss(attribs['style']);
      const { id } = attribs;
      const startsPage =
        /\bpagebreak\b/.test(attribs['epub:type'] ?? '') || attribs['role'] === 'doc-pagebreak';
      if (startsPage && id) {
        const label = attribs['title'] ?? attribs['aria-label'] ?? titleOf(element);
        if (label) pageBreaks.push({ label, place: { source, id } });
      }
    }
    removeAll(unwanted);
  }

  spine.forEach(({ item, fixed }, index) => {
    const { path } = item;
    if (item.type.startsWith('image/')) {
      const image = new Element('img', {
        src: `/${path.split('/').map(encodeURIComponent).join('/')}`,
      });
      const html = `<!doctype html><meta charset="utf-8">${DomUtils.getOuterHTML(image)}`;
      // It has the size of the picture, and fills the column like any other.
      document.sources.push({ path: `${path}.html`, html, page: null });
      return;
    }
    const parsed = parseDocument(readText(entries[path]!), {
      recognizeSelfClosing: true,
      lowerCaseAttributeNames: false,
    });
    const all = elementsIn(parsed);
    const root = all.find((element) => element.name === 'html');
    const styles = all.filter(
      ({ name, attribs }) =>
        name === 'style' ||
        // One to choose instead, such as for the night, is not for everybody.
        (name === 'link' && /^(?!.*\balternate\b).*\bstylesheet\b/i.test(attribs['rel'] ?? '')),
    );
    const page = fixed ? fixedSize(parsed) : null;
    for (const style of styles) {
      for (const child of style.children) if ('data' in child) child.data = modernCss(child.data);
      DomUtils.removeElement(style);
    }
    let body = all.find((element) => element.name === 'body');
    if (!body) {
      const head = all.find((element) => element.name === 'head');
      if (head) DomUtils.removeElement(head);
      body = new Element(
        'body',
        {},
        (root ?? parsed).children.filter((node) => isTag(node) || node instanceof Text),
      );
    }
    prepare(body, path, index);

    const attribs = { ...root?.attribs };
    const lang = attribs['lang'] ?? attribs['xml:lang'] ?? language;
    if (lang) attribs['lang'] = lang;
    if (!attribs['dir'] && !body.attribs['dir'] && isRtlLanguage(lang)) attribs['dir'] = 'rtl';
    const head = new Element('head', {}, [new Element('meta', { charset: 'utf-8' }), ...styles]);
    const html = new Element('html', attribs, [head, body]);
    document.sources.push({
      path,
      page,
      html: `<!doctype html>${outerHtml(html)}`,
    });
  });

  const read = (item: ManifestItem | undefined) => item && entries[item.path];
  const contentsFile = read(contents);
  const oldContentsFile = read(oldContents);
  if (contents && contentsFile) {
    readContents(readText(contentsFile), document, (address) => placeOf(contents.path, address));
  }
  if (oldContents && oldContentsFile && document.outline.length === 0) {
    readOldContents(readText(oldContentsFile), document, (address) =>
      placeOf(oldContents.path, address),
    );
  }
  if (document.printedPages.length === 0) document.printedPages = pageBreaks;
  return document;
}

type FindPlace = (address: string | undefined) => Place | null;

/** The contents of an EPUB 3: lists of links. */
function readContents(text: string, document: SourceDocument, find: FindPlace): void {
  const parsed = parseDocument(text, { recognizeSelfClosing: true });
  const lists = elementsIn(parsed).filter((element) => element.name === 'nav');
  const listOf = (kind: string) =>
    lists.find((nav) => (nav.attribs['epub:type'] ?? '').split(/\s+/).includes(kind));

  const walk = (list: Element, level: number) => {
    for (const line of childrenOf(list, 'li')) {
      const inner = childrenOf(line, 'ol');
      const own = line.children.filter((child) => !inner.includes(child as Element));
      const link = own.filter(isTag).flatMap((child) => [child, ...elementsIn(child)]);
      const title = titleOf(own);
      const address = link.find((element) => element.name === 'a')?.attribs['href'];
      if (title) document.outline.push({ title, level, place: find(address) });
      for (const list of inner) walk(list, level + 1);
    }
  };
  const contents = listOf('toc') ?? lists[0];
  if (contents) for (const list of childrenOf(contents, 'ol')) walk(list, 1);

  const pages = listOf('page-list');
  for (const link of pages ? elementsIn(pages) : []) {
    const place = link.name === 'a' ? find(link.attribs['href']) : null;
    const label = titleOf(link);
    if (place && label) document.printedPages.push({ label, place });
  }
}

/** The contents of an EPUB 2, which many EPUB 3 also carry. */
function readOldContents(text: string, document: SourceDocument, find: FindPlace): void {
  const labelOf = (point: Element) =>
    childrenOf(point, 'navlabel').map((label) => titleOf(label))[0];
  const addressOfPoint = (point: Element) => childrenOf(point, 'content')[0]?.attribs['src'];
  const walk = (parent: Element, level: number) => {
    for (const point of childrenOf(parent, 'navpoint')) {
      const title = labelOf(point);
      if (title) document.outline.push({ title, level, place: find(addressOfPoint(point)) });
      walk(point, level + 1);
    }
  };
  for (const element of elementsIn(parseXml(text))) {
    if (localName(element) === 'navmap') walk(element, 1);
    if (localName(element) !== 'pagetarget') continue;
    const place = find(addressOfPoint(element));
    const label = labelOf(element) ?? element.attribs['value'];
    if (place && label && document.printedPages.every((page) => page.label !== label)) {
      document.printedPages.push({ label, place });
    }
  }
}
