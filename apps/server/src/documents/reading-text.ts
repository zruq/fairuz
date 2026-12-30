import {
  type AnyNode,
  type ChildNode,
  type Document,
  Element,
  isTag,
  isText,
  Text,
} from 'domhandler';
import { DomUtils, parseDocument } from 'htmlparser2';
import {
  addressOf,
  lengthWithoutSpaces,
  placeAt,
  type ReadingPart,
  type TextPoint,
  UNCOUNTED_ELEMENTS,
} from '@fairuz/contracts';
import { elementsIn, outerHtml, setChildren, type SourceDocument } from './source-document.ts';

/**
 * The text of a file made ready for a frame of the window. It comes from anywhere, and that
 * frame is near to the learner's things: only what is known to be text, picture or formula stays.
 * The frame runs no script and reaches nothing but the file's own parts, so this is not all that
 * stands between a hostile book and the app.
 */

export interface MeasuredPart extends ReadingPart {
  /** Its text as the frame has it, with more spaces: between blocks there is always one. */
  text: string;
  /** For each `id`, what comes before it. */
  ids: Record<string, TextPoint>;
  /** How many characters come before each of its pictures, in order. */
  pictures: number[];
}

const words = (text: string): string[] => text.trim().split(/\s+/);

const TEXT_ELEMENTS = `a abbr acronym address article aside b bdi bdo big blockquote br caption
  center cite code col colgroup dd del details dfn dir div dl dt em figcaption figure font footer
  h1 h2 h3 h4 h5 h6 header hgroup hr i img ins kbd li main mark menu nav ol p pre q rb rp rt rtc
  ruby s samp section small span strike strong style sub summary sup table tbody td tfoot th thead
  time tr tt u ul var wbr`;
const FORMULA_ELEMENTS = `math maction menclose merror mfenced mfrac mi mmultiscripts mn mo mover
  mpadded mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext
  mtr mlabeledtr munder munderover none semantics`;
const DRAWING_ELEMENTS = `svg circle clippath defs desc ellipse feblend fecolormatrix
  fecomponenttransfer fecomposite feconvolvematrix fediffuselighting fedisplacementmap
  fedistantlight fedropshadow feflood fefunca fefuncb fefuncg fefuncr fegaussianblur feimage
  femerge femergenode femorphology feoffset fepointlight fespecularlighting fespotlight fetile
  feturbulence filter foreignobject g image line lineargradient marker mask path pattern polygon
  polyline radialgradient rect stop switch symbol text textpath title tspan use`;
/** Formulas with others in them. Space between those is only the file's own, and some have a lot. */
const FORMULA_PARTS = new Set(words(FORMULA_ELEMENTS.replace(/\b(?:mi|mn|mo|ms|mtext)\b/g, '')));
const KEPT = new Set(words(`${TEXT_ELEMENTS} ${FORMULA_ELEMENTS} ${DRAWING_ELEMENTS}`));
/** Those of a text that end a drawing or a formula for a browser, which goes on after it. */
const ONLY_IN_TEXT = new Set(words(TEXT_ELEMENTS.replace(/\b(?:a|style)\b/g, '')));
/** What is nothing outside of a drawing, or something else. */
const ONLY_DRAWN = new Set(words(DRAWING_ELEMENTS.replace(/\bsvg\b/, '')));
/** Text can be in these again. */
const TEXT_AGAIN = {
  svg: new Set(words('foreignobject desc title')),
  math: new Set(words('mi mn mo ms mtext')),
};
/**
 * Gone with all that is in them. The text of others stays without them. This also goes for files that
 * were added long ago (`cleanAgain`): one with letters or pictures in it must not be added here, or
 * every highlight after it is in another place.
 */
const DROPPED = new Set(
  words(`script template iframe object embed applet audio video canvas noembed noframes frameset
    base meta link annotation annotation-xml animate animatemotion animatetransform set`),
);
const DROPPED_ATTRIBUTES = new Set(
  words(`accesskey action autofocus background contenteditable download draggable form formaction
    inputmode name nonce ping popover popovertarget popovertargetaction slot srcdoc srcset tabindex
    target xml:base`),
);

/**
 * In a frame as tall as its text, the height of the window is the height of the text, so a picture
 * “as high as the window” would grow with it for ever.
 */
export function withoutWindowHeights(css: string): string {
  return css.replace(
    /(?<![\d.])(-?(?:\d+(?:\.\d+)?|\.\d+))[sld]?v(?:h|b|max)\b/gi,
    'calc($1 * var(--fairuz-window-height, 600px) / 100)',
  );
}

/** `toTop` leads from the part to the root of the file. */
function cleanAttributes(element: Element, toTop: string): void {
  const { attribs, name } = element;
  if (name === 'a' && attribs['name'] && !attribs['id']) attribs['id'] = attribs['name'];
  for (const [attribute, value] of Object.entries(attribs)) {
    const plain = attribute.toLowerCase();
    if (/^on|^data-fairuz/.test(plain) || DROPPED_ATTRIBUTES.has(plain)) {
      delete attribs[attribute];
    } else if (plain === 'src' || plain === 'href' || plain === 'xlink:href') {
      const isPicture = name === 'img' || name === 'image' || name === 'feimage';
      const isLink = name === 'a' && /^(?:https?:|mailto:|#)/i.test(value.trim());
      const isOwn = isPicture && /^(?:data:image\/|[^:]*$)/i.test(value.trim());
      if (isOwn) attribs[attribute] = value.trim().replace(/^\/(?!\/)/, toTop);
      else if (!isLink && !value.startsWith('#')) delete attribs[attribute];
    } else if (plain === 'style') {
      attribs[attribute] = withoutWindowHeights(value);
    }
  }
}

const isLetters = (node: AnyNode): boolean => isText(node) && node.data.trim() !== '';

const PICTURED = new Set(['img', 'svg', 'math', 'table']);
/** Whether it shows nothing itself, like the anchor of a page. */
const isNothing = (node: AnyNode): boolean =>
  isTag(node) ? !PICTURED.has(node.name) && node.children.every(isNothing) : !isLetters(node);

/** An element that is being made, with what goes into it. */
interface Open {
  element: Element;
  children: ChildNode[];
}

/**
 * Makes of a table what a browser makes of it, which goes by the tags as they come: a row or a cell
 * ends what is open, and begins, whatever stands around it. Only what is loose between the cells
 * goes into a cell of its own here, where a browser moves it to above the table.
 */
function straighten(table: Element): void {
  const root: Open = { element: table, children: [] };
  const all = [root];
  let group: Open | null = null;
  let row: Open | null = null;
  /** The cell or the caption that is open, and what is open in it. */
  let path: Open[] = [];
  /** Goes into the next cell: by itself it would make the row longer. */
  let waiting: ChildNode[] = [];

  const open = (element: Element, within: Open): Open => {
    const made = { element, children: [] };
    all.push(made);
    within.children.push(element);
    return made;
  };
  const openCell = (element: Element): void => {
    row ??= open(new Element('tr', {}), group ?? root);
    path = [open(element, row)];
    path[0]!.children.push(...waiting);
    waiting = [];
  };
  const place = (node: ChildNode): void => {
    if (path.length === 0) {
      if (isNothing(node)) {
        if (isTag(node)) waiting.push(node);
        else (row ?? group ?? root).children.push(node);
        return;
      }
      openCell(new Element('td', {}));
    }
    path.at(-1)!.children.push(node);
  };
  const endRow = () => {
    path = [];
    row = null;
  };

  const walk = (children: readonly ChildNode[]): void => {
    for (const child of children) {
      if (!isTag(child)) {
        if (isText(child)) place(child);
        continue;
      }
      const { name } = child;
      const inside = child.children;
      if (DROPPED.has(name)) continue;
      if (name === 'td' || name === 'th') {
        openCell(child);
        walk(inside);
        path = [];
      } else if (name === 'tr') {
        endRow();
        row = open(child, group ?? root);
        walk(inside);
        endRow();
      } else if (Object.hasOwn(PART_OF, name)) {
        endRow();
        group = null;
        const isPlain =
          name === 'col' ||
          inside.every((one) => (isTag(one) ? one.name === 'col' : isNothing(one)));
        if (name.startsWith('col')) {
          if (isPlain) root.children.push(child);
          else walk(inside);
          continue;
        }
        const made = open(child, root);
        if (name === 'caption') path = [made];
        else group = made;
        walk(inside);
        endRow();
        group = null;
      } else if (name === 'style' && path.length === 0) {
        (row ?? group ?? root).children.push(child);
      } else if (!holdsPart(child)) place(child);
      else if (path.length === 0) walk(inside);
      else {
        const within = path;
        within.push(open(child, within.at(-1)!));
        walk(inside);
        // Otherwise its cell has ended, and it with it.
        if (path === within) path.pop();
      }
    }
  };
  walk(table.children);
  if (waiting.length > 0) {
    const last = all.findLast(({ element }) => /^t[dh]$/.test(element.name));
    if (last) last.children.push(...waiting);
    else openCell(new Element('td', {}));
  }
  for (const { element, children } of all) setChildren(element, children);
}

/** Whether it has a part of the table that it is in itself. */
const holdsPart = ({ name, children }: Element): boolean =>
  !PICTURED.has(name) &&
  !DROPPED.has(name) &&
  children.some((one) => isTag(one) && (Object.hasOwn(PART_OF, one.name) || holdsPart(one)));

/** What each part of a table has to be in. Outside of a table a browser ignores it. */
const PART_OF: Record<string, RegExp> = {
  caption: /^table$/,
  colgroup: /^table$/,
  thead: /^table$/,
  tbody: /^table$/,
  tfoot: /^table$/,
  col: /^(?:table|colgroup)$/,
  tr: /^(?:table|thead|tbody|tfoot)$/,
  td: /^(?:table|thead|tbody|tfoot|tr)$/,
  th: /^(?:table|thead|tbody|tfoot|tr)$/,
};

/** Where something is in what stays of the document. */
interface Surroundings {
  parent: string;
  /** What it is directly in, when that is not text. */
  foreign: 'svg' | 'math' | null;
}

const isInPlace = (name: string, { parent, foreign }: Surroundings): boolean =>
  !(foreign !== null && ONLY_IN_TEXT.has(name)) &&
  !(foreign !== 'svg' && ONLY_DRAWN.has(name)) &&
  (PART_OF[name]?.test(parent) ?? true);

/**
 * Leaves of the children of an element what may stay, each made safe. A browser puts what is not
 * where it belongs somewhere else, and then counts the text in another order: here it is put in
 * order before that.
 */
function clean(
  node: Document | Element,
  toTop: string,
  around: Surroundings = { parent: 'body', foreign: null },
): void {
  const isInFormula = isTag(node) && FORMULA_PARTS.has(node.name);
  const kept: ChildNode[] = [];
  for (const child of node.children) {
    if (isText(child)) {
      // A browser drops this character, which would move all places after it.
      if (child.data.includes('\0')) child.data = child.data.replaceAll('\0', '');
      if (!isInFormula || child.data.trim()) kept.push(child);
      continue;
    }
    if (!isTag(child)) continue;
    const name = child.name.toLowerCase();
    if (DROPPED.has(name)) continue;
    const stays = KEPT.has(name) && isInPlace(name, around);
    if (stays && name === 'table') straighten(child);
    const { foreign } = around;
    const opened = name === 'svg' || name === 'math' ? name : null;
    const isTextAgain = foreign !== null && TEXT_AGAIN[foreign].has(name);
    const within: Surroundings = {
      parent: name,
      // One directly in the other is only an element of it that nobody knows.
      foreign: isTextAgain ? null : (foreign ?? opened),
    };
    clean(child, toTop, stays ? within : around);
    if (stays) {
      cleanAttributes(child, toTop);
      if (name === 'style') {
        for (const text of child.children) {
          if (isText(text)) text.data = withoutWindowHeights(text.data);
        }
      }
      kept.push(child);
    } else for (const inner of child.children) kept.push(inner);
  }
  setChildren(node, kept);
}

/** Text on both sides of one of these is not one word, though nothing may stand between. */
const BLOCKS = new Set(
  words(`address article aside blockquote br caption center dd details dir div dl dt figcaption
    figure footer h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre section summary table
    tbody td tfoot th thead tr ul`),
);

/** The text of a part and the places in it, counted as the window counts them. */
function measure(body: Element): Pick<MeasuredPart, 'text' | 'ids' | 'pictures'> {
  const ids: Record<string, TextPoint> = {};
  const pictures: number[] = [];
  let text = '';
  let length = 0;
  const walk = (nodes: readonly AnyNode[], isDrawing: boolean) => {
    for (const node of nodes) {
      if (isText(node)) {
        text += node.data;
        length += lengthWithoutSpaces(node.data);
      } else if (isTag(node) && !UNCOUNTED_ELEMENTS.has(node.name)) {
        const { id } = node.attribs;
        // Not a name that an object can have.
        if (id && id !== '__proto__' && !Object.hasOwn(ids, id)) {
          ids[id] = { at: length, picture: pictures.length };
        }
        const isSvg = node.name === 'svg';
        if (node.name === 'img' || (isSvg && !isDrawing)) pictures.push(length);
        // Spaces count nowhere, so this moves no place.
        if (BLOCKS.has(node.name)) text += '\n';
        walk(node.children, isDrawing || isSvg);
        if (BLOCKS.has(node.name)) text += '\n';
      }
    }
  };
  walk([body], false);
  return { text, ids, pictures };
}

/** The `<body>` of a part, as it is saved or served. */
export function bodyOf(html: string): Element {
  const body = parseDocument(html).children.find(
    (node): node is Element => isTag(node) && node.name === 'body',
  );
  return body ?? new Element('body', {});
}

/** A style of the file, or the address of one in it. Anything else is nothing. */
function styleSheet({ name, attribs, children }: Element): string {
  if (name === 'link') {
    const { href, media } = attribs;
    if (!href || /^[a-z][a-z\d+.-]*:|^\/\//i.test(href)) return '';
    const link = { rel: 'stylesheet', href, ...(media ? { media } : {}) };
    return outerHtml(new Element('link', link));
  }
  if (name !== 'style') return '';
  const css = children.map((child) => (isText(child) ? child.data : '')).join('');
  return css.trim()
    ? outerHtml(new Element('style', {}, [new Text(withoutWindowHeights(css))]))
    : '';
}

/**
 * A part that was saved, made safe once more before it is shown: what is dropped can have changed
 * since its file was added, and a saved one can come out of somebody else's backup. No letter
 * goes that was counted.
 */
export function cleanAgain(part: ReadingPart): Pick<ReadingPart, 'head' | 'body'> {
  const body = bodyOf(part.body);
  const toTop = topOf(part.path);
  clean(body, toTop);
  cleanAttributes(body, toTop);
  const styles = parseDocument(part.head).children.filter(isTag);
  return { head: styles.map(styleSheet).join(''), body: outerHtml(body) };
}

/** Leads from a part to the root of its file. */
const topOf = (path: string): string => '../'.repeat(path.split('/').length - 1) || './';

/** The parts of a file, ready to be shown. */
export function readingParts({ sources }: Pick<SourceDocument, 'sources'>): MeasuredPart[] {
  const parts = sources.map(({ path, html, page, isTable = false }): MeasuredPart => {
    const parsed = parseDocument(html);
    const toTop = topOf(path);
    const all = elementsIn(parsed);
    const root = all.find((element) => element.name === 'html');
    const styles = all.filter(
      ({ name, parent }) =>
        (name === 'style' || name === 'link') && !(parent && isTag(parent) && inBody(parent)),
    );
    const found = all.find((element) => element.name === 'body');
    const body =
      found ??
      new Element(
        'body',
        {},
        parsed.children.filter((node) => !styles.includes(node as Element)),
      );
    clean(body, toTop);
    cleanAttributes(body, toTop);
    const { class: name, lang, dir, id } = root?.attribs ?? {};
    return {
      path,
      root: Object.fromEntries(
        Object.entries({ class: name, lang, dir, id }).filter((entry): entry is [string, string] =>
          Boolean(entry[1]),
        ),
      ),
      head: styles.map(styleSheet).join(''),
      body: outerHtml(body),
      page,
      isTable,
      ...measure(body),
    };
  });
  const [only] = parts;
  const isLong = only && !only.isTable && only.text.length > LONGEST_PART;
  return parts.length === 1 && isLong ? splitPart(only) : parts;
}

/** A browser lays out a page only so tall, and a novel in one file is taller at large sizes. */
const LONGEST_PART = 200_000;

/** The same as several, cut between its paragraphs, for a file that is one long text. */
function splitPart(part: MeasuredPart): MeasuredPart[] {
  const body = bodyOf(part.body);
  const pieces: AnyNode[][] = [[]];
  let length = 0;
  for (const child of body.children) {
    if (length > LONGEST_PART / 2) {
      pieces.push([]);
      length = 0;
    }
    pieces.at(-1)!.push(child);
    length += DomUtils.textContent(child).length;
  }
  const bodies = pieces.map((children) => new Element('body', { ...body.attribs }, children));
  const measured = bodies.map(measure);
  // Links within it lead to one of several now.
  for (const link of bodies.flatMap(elementsIn)) {
    const place = placeAt(link.attribs['href'] ?? '');
    if (link.name === 'a' && place) link.attribs['href'] = addressOf(placeAmong(measured, place));
  }
  return bodies.map((one, i) => ({ ...part, body: outerHtml(one), ...measured[i]! }));
}

/** A place of a file that was one part, in the part it is in now. */
export function placeAmong<P extends { source: number; id: string | null }>(
  parts: ReadonlyArray<Pick<MeasuredPart, 'ids'>>,
  place: P,
): P {
  const { source, id } = place;
  if (id === null || (parts[source] && Object.hasOwn(parts[source].ids, id))) return place;
  const found = source === 0 ? parts.findIndex(({ ids }) => Object.hasOwn(ids, id)) : -1;
  return found < 0 ? place : { ...place, source: found };
}

function inBody(element: Element): boolean {
  for (let node: Element | null = element; node;) {
    if (node.name === 'body') return true;
    node = node.parent && isTag(node.parent) ? node.parent : null;
  }
  return false;
}
