import { DomUtils, parseDocument } from 'htmlparser2';
import type { AnyNode, ChildNode, Document, Element, ParentNode } from 'domhandler';
import { isTag } from 'domhandler';
import type { PageSize, Place } from '@fairuz/contracts';
import type { SavedSheet } from '../texts/saved-text.ts';

/** What is read out of a file with a text of its own, before anything is done with it. */
export interface SourceDocument {
  /**
   * Whole HTML documents, in reading order. `path` is what relative addresses in it start from.
   * `page` is the size of one that is a page, with everything in its place on it. One of a table is
   * a page of its own, too.
   */
  sources: Array<{ path: string; html: string; page: PageSize | null; isTable?: boolean }>;
  /** What the sources show, by path. */
  assets: Map<string, Asset>;
  outline: Array<{ title: string; level: number; place: Place | null }>;
  /** Where the pages of the printed book start, for one that says so. */
  printedPages: Array<{ label: string; place: Place }>;
  /** For a file that is a table or several. */
  sheets?: SavedSheet[];
}

export interface Asset {
  bytes: Uint8Array;
  type: string;
}

export function elementsIn(node: Document | Element): Element[] {
  const found: Element[] = [];
  const walk = (children: readonly AnyNode[]) => {
    for (const child of children) {
      if (!isTag(child)) continue;
      found.push(child);
      walk(child.children);
    }
  };
  walk(node.children);
  return found;
}

/** Gives an element other children, in one go: one by one takes for ever when there are many. */
export function setChildren(parent: ParentNode, children: readonly ChildNode[]): void {
  parent.children = [...children];
  parent.children.forEach((child, i) => {
    child.parent = parent;
    child.prev = children[i - 1] ?? null;
    child.next = children[i + 1] ?? null;
  });
}

/**
 * With an end for every tag: in a drawing or a formula `<title/>` is allowed, but our own parser then
 * takes what comes after it for ordinary text.
 */
export const outerHtml = (node: AnyNode): string =>
  DomUtils.getOuterHTML(node, { encodeEntities: 'utf8', selfClosingTags: false });

/** Takes elements away with all that is in them, however many they are. */
export function removeAll(elements: readonly ChildNode[]): void {
  const going = new Set(elements);
  for (const parent of new Set(elements.map((element) => element.parent))) {
    if (parent)
      setChildren(
        parent,
        parent.children.filter((child) => !going.has(child)),
      );
  }
}

/** An element's name without its prefix: `opf:item` is an `item`. */
export function localName({ name }: Element): string {
  return name.slice(name.indexOf(':') + 1).toLowerCase();
}

export const parseXml = (text: string): Document => parseDocument(text, { xmlMode: true });

/** The languages written from right to left that have more than a few books. */
export function isRtlLanguage(language: string | null | undefined): boolean {
  return /^(?:ar|he|iw|fa|ur|ps|sd|ug|yi|dv|ckb|syr)\b/i.test(language ?? '');
}

/** Where sources find the font for formulas, which most computers lack. */
export const MATH_FONT_PATH = 'fairuz/math.woff2';

/** What text without a style of its own looks like. */
export const TEXT_STYLE = `
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.4em 0 0.5em; }
h1:first-child, h2:first-child { margin-top: 0; }
p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote { unicode-bidi: plaintext; text-align: start; }
p { margin: 0 0 0.8em; }
p.lines { white-space: pre-wrap; }
pre, code { font-family: monospace; font-size: 0.85em; }
pre { padding: 0.7em 0.9em; border: 0.5pt solid #ccc; border-radius: 3pt; direction: ltr; }
blockquote { margin: 0 0 0.8em; padding-inline-start: 1em; border-inline-start: 2pt solid #ccc; }
table { border-collapse: collapse; margin: 0 0 0.8em; }
td, th { border: 0.5pt solid #bbb; padding: 0.25em 0.6em; }
math[display='block'] { margin: 0.8em 0; }
`;

export const escapeHtml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** Nothing to read comes of these. Older books repeat a formula in `epub:case`. */
export const REMOVED = new Set(
  'script iframe embed audio video base meta link epub:case'.split(' '),
);
