import { type AnyNode, type Element, isTag, isText } from 'domhandler';
import {
  firstFrom,
  firstWhere,
  isSpace,
  lengthWithoutSpaces,
  type Stretch,
  type TextPoint,
  UNCOUNTED_ELEMENTS,
} from '@fairuz/contracts';
import { texOfFormula } from './tex.ts';

/** A description longer than this says more than the picture. */
const LONGEST_ALT = 300;
/** Signs before a line in lists and quotations within each other. Deeper ones get no more. */
const LONGEST_PREFIX = 24;

/** Something in the Markdown that is one, from its first character to after its last. */
interface Atom {
  from: number;
  to: number;
}

/**
 * The text of a part as the tutor gets it: Markdown, with formulas in LaTeX and pictures by their
 * number. Beside each character is the place in the part it stands for, so that what the tutor
 * quotes is found again in the text on the screen, whatever its size.
 */
export interface WrittenPart {
  markdown: string;
  /** For each character of it, how many characters of the part come before it, without spaces… */
  at: number[];
  /** …and up to its end. All of a formula has the same two. */
  to: number[];
  /** Where paragraphs, headings, rows and the like begin in the Markdown. */
  blocks: Array<{ from: number; isHeading: boolean }>;
  formulas: Atom[];
  /** What is between the fences of code, where spaces and lines mean something. */
  codes: Atom[];
  /** In the order they have in the part. `number` is where theirs is written. */
  pictures: Array<Atom & { at: number; number: Atom }>;
  /** Characters of the part, also those nobody sees. */
  length: number;
}

const HEADING = /^h[1-6]$/;
/** Text on both sides of one of these is not in one line. */
const BLOCKS = new Set(
  `address article aside blockquote body caption center dd details dir div dl dt figcaption figure
  footer h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre section summary table tr ul`.split(
    /\s+/,
  ),
);
const MARKS: Record<string, string> = {
  b: '**',
  strong: '**',
  i: '*',
  em: '*',
  cite: '*',
  code: '`',
  kbd: '`',
  samp: '`',
  tt: '`',
};

/** All that is counted in it. */
export const lettersOf = (node: AnyNode): string =>
  isText(node)
    ? node.data
    : isTag(node) && !UNCOUNTED_ELEMENTS.has(node.name)
      ? node.children.map(lettersOf).join('')
      : '';
const hasLetters = (node: AnyNode): boolean =>
  isText(node)
    ? node.data.trim() !== ''
    : isTag(node) && !UNCOUNTED_ELEMENTS.has(node.name) && node.children.some(hasLetters);
const tagsIn = (element: Element): Element[] => element.children.filter(isTag);

/** The same as in the window: a drawing within another is a part of it. */
export const isPicture = (element: Element): boolean =>
  element.name === 'img' || (element.name === 'svg' && !isInDrawing(element));

/** All pictures in something, in their order. */
export function picturesIn(within: Element): Element[] {
  const found: Element[] = [];
  const walk = (element: Element) => {
    for (const child of element.children) {
      if (!isTag(child) || UNCOUNTED_ELEMENTS.has(child.name)) continue;
      if (isPicture(child)) found.push(child);
      walk(child);
    }
  };
  walk(within);
  return found;
}

function isInDrawing(element: Element): boolean {
  for (let node = element.parent; node && isTag(node); node = node.parent) {
    if (node.name === 'svg') return true;
  }
  return false;
}

/** Whether a row is the first of its table. */
function isFirstRow(row: Element): boolean {
  for (let node = row.prev; node; node = node.prev) if (isTag(node)) return false;
  const group = row.parent;
  if (!group || !isTag(group) || group.name === 'table') return true;
  for (let node = group.prev; node; node = node.prev) {
    if (isTag(node) && /^t(?:head|body|foot)$/.test(node.name)) return false;
  }
  return true;
}

class Writer {
  readonly written: WrittenPart = {
    markdown: '',
    at: [],
    to: [],
    blocks: [],
    formulas: [],
    codes: [],
    pictures: [],
    length: 0,
  };
  private readonly unseen: readonly Stretch[];
  private nextUnseen = 0;
  /** Not written before something comes after it. */
  private gap = '';
  /** What each line begins with, in a list or a quotation. */
  private prefix = '';
  private isCode = false;
  /** Spaces and lines of code, and where it began. Those at its end say nothing. */
  private codeGap = '';
  private codeFrom = 0;
  private isCell = false;
  /** Where something was opened, such as an item of a list: what comes next goes right after it. */
  private openedAt = -1;
  /** How many items of each numbered list there have been. */
  private readonly items = new Map<Element, number>();
  private readonly hasSigns: boolean;

  constructor(unseen: readonly Stretch[], hasSigns: boolean) {
    this.unseen = unseen;
    this.hasSigns = hasSigns;
  }

  /** Signs that something begins with. */
  private open(signs: string): void {
    this.sign(signs);
    this.openedAt = this.written.markdown.length;
  }

  private addGap(gap: ' ' | '\n' | '\n\n'): void {
    if (this.openedAt === this.written.markdown.length) return;
    const isLonger = gap.length > this.gap.length || !this.gap.includes('\n');
    if (gap === ' ' ? !this.gap : isLonger) this.gap = gap;
  }

  /** Signs that are not in the part. */
  private sign(signs: string): void {
    const { written } = this;
    written.markdown += signs;
    for (let i = 0; i < signs.length; i++) {
      written.at.push(written.length);
      written.to.push(written.length);
    }
  }

  private flush(): void {
    const { gap, codeGap } = this;
    this.gap = '';
    this.codeGap = '';
    if (this.isCode) {
      // Lines can also be elements of their own.
      const isNewLine = gap.includes('\n') && !codeGap.includes('\n');
      const isFirst = this.written.markdown.length === this.codeFrom;
      if (isFirst) this.sign(codeGap.replace(/^ *\n/, ''));
      else this.sign(isNewLine ? `\n${codeGap}` : codeGap);
      return;
    }
    if (this.written.markdown === '') this.sign(this.prefix);
    else if (gap.includes('\n')) this.sign(gap.replaceAll('\n', `\n${this.prefix}`));
    else if (gap) this.sign(' ');
  }

  private breakLine(gap: '\n' | '\n\n'): void {
    this.addGap(this.isCell ? ' ' : gap);
  }

  /** Whether nobody can see the character that comes next. */
  private isUnseen(): boolean {
    const { length } = this.written;
    while ((this.unseen[this.nextUnseen]?.[1] ?? Infinity) <= length) this.nextUnseen += 1;
    return (this.unseen[this.nextUnseen]?.[0] ?? Infinity) <= length;
  }

  /** Whether nobody can see any of so many characters, or what is between two. */
  private areUnseen(characters: number): boolean {
    this.isUnseen();
    const { length } = this.written;
    const [from, to] = this.unseen[this.nextUnseen] ?? [Infinity, Infinity];
    return characters > 0 ? from <= length && to >= length + characters : from < length;
  }

  private text(text: string): void {
    const { written } = this;
    for (let i = 0; i < text.length; i++) {
      if (isSpace(text.charCodeAt(i))) {
        if (this.isCode) this.codeGap += text[i] === '\n' ? '\n' : ' ';
        else this.addGap(' ');
        continue;
      }
      if (this.isUnseen()) {
        written.length += 1;
        continue;
      }
      if (this.gap || this.codeGap || !written.markdown) this.flush();
      // An amount of money is not the beginning of a formula, and a stroke not that of a cell.
      const isSign = text[i] === '$' || (text[i] === '|' && this.isCell);
      const letter = isSign && !this.isCode ? `\\${text[i]}` : text[i]!;
      written.markdown += letter;
      written.length += 1;
      for (let k = 0; k < letter.length; k++) {
        written.at.push(written.length - 1);
        written.to.push(written.length);
      }
    }
  }

  /** Something that stands for so many characters of the part, all of it or nothing. */
  private whole(markdown: string, characters: number): Atom | null {
    const { written } = this;
    if (this.areUnseen(characters)) {
      written.length += characters;
      return null;
    }
    this.flush();
    const from = written.markdown.length;
    written.markdown += markdown;
    for (let i = 0; i < markdown.length; i++) {
      written.at.push(written.length);
      written.to.push(written.length + characters);
    }
    written.length += characters;
    return { from, to: written.markdown.length };
  }

  private children(element: Element): void {
    for (const child of element.children) this.node(child);
  }

  private between(open: string, element: Element, close = open): void {
    if (!hasLetters(element) || this.isUnseen()) return this.children(element);
    this.flush();
    this.sign(open);
    this.children(element);
    const { gap } = this;
    this.gap = '';
    this.sign(close);
    this.gap = gap;
  }

  /** What a drawing says of itself comes with it, and the words that are drawn in it after it. */
  private picture(element: Element): void {
    const { attribs, name } = element;
    const isDrawing = name === 'svg';
    const title = tagsIn(element).find((child) => child.name === 'title');
    const said = attribs['alt'] ?? attribs['aria-label'] ?? (title ? lettersOf(title) : '');
    const alt = said
      .replace(/[\s[\]]+/g, ' ')
      .trim()
      .slice(0, LONGEST_ALT);
    const { pictures, length: at } = this.written;
    const number = String(pictures.length + 1);
    const start = `![${alt}](picture:`;
    const atom = this.whole(`${start}${number})`, 0);
    // One that is not shown keeps its number: the window counts it as well.
    const none = { from: this.written.markdown.length, to: this.written.markdown.length };
    const from = (atom?.from ?? 0) + start.length;
    pictures.push({
      ...(atom ?? none),
      at,
      number: atom ? { from, to: from + number.length } : none,
    });
    if (isDrawing) this.children(element);
  }

  /**
   * Something that is said in another way, or not at all: returns how many characters it has. Its
   * pictures are not shown, and keep their numbers.
   */
  private passOver(element: Element): number {
    const { pictures, markdown, length } = this.written;
    const none = { from: markdown.length, to: markdown.length };
    let count = 0;
    const walk = (node: AnyNode) => {
      if (isText(node)) count += lengthWithoutSpaces(node.data);
      if (!isTag(node) || UNCOUNTED_ELEMENTS.has(node.name)) return;
      if (isPicture(node)) pictures.push({ ...none, at: length + count, number: none });
      node.children.forEach(walk);
    };
    walk(element);
    return count;
  }

  /** What each line within begins with. */
  private within(signs: string, element: Element): void {
    const { prefix } = this;
    if (prefix.length < LONGEST_PREFIX) this.prefix = prefix + signs;
    this.children(element);
    this.prefix = prefix;
    this.gap = '';
  }

  node(node: AnyNode): void {
    if (isText(node)) return this.text(node.data);
    if (!isTag(node) || UNCOUNTED_ELEMENTS.has(node.name)) return;
    const { name } = node;
    if (BLOCKS.has(name) && !this.isCell) {
      this.written.blocks.push({
        from: this.written.markdown.length,
        isHeading: HEADING.test(name),
      });
    }
    if (isPicture(node)) return this.picture(node);
    if (name === 'math') return this.formula(node);
    // Words in a drawing, each where it is drawn. What describes it is said before.
    if (name === 'text') this.breakLine('\n');
    if ((name === 'title' || name === 'desc') && isInDrawing(node)) {
      this.written.length += this.passOver(node);
      return;
    }
    if (name === 'br') return this.breakLine('\n');
    if (name === 'sup' || name === 'sub') {
      const isNote = tagsIn(node).some((child) => child.name === 'a');
      if (isNote) return this.between('[^', node, ']');
      return this.between(name === 'sup' ? '^' : '_', node, '');
    }
    if (name === 'rt') return this.between('(', node, ')');
    if (HEADING.test(name) && !this.isCell) {
      this.breakLine('\n\n');
      if (hasLetters(node) && !this.isUnseen()) {
        this.flush();
        this.sign(`${'#'.repeat(Number(name[1]))} `);
      }
      this.children(node);
      return this.breakLine('\n\n');
    }
    if (name === 'pre' && !this.isCell) return this.code(node);
    if (name === 'blockquote') return this.quote(node);
    if (name === 'li') return this.listItem(node);
    if (name === 'tr') return this.row(node);
    if (name === 'hr') {
      this.breakLine('\n\n');
      this.flush();
      this.sign('---');
      return this.breakLine('\n\n');
    }
    const mark = this.isCode ? undefined : MARKS[name];
    if (mark) return this.between(mark, node);
    if (!BLOCKS.has(name)) return this.children(node);
    const isInItem = node.parent !== null && isTag(node.parent) && node.parent.name === 'li';
    // A list within a list goes on in it.
    const gap = isInItem && (name === 'ul' || name === 'ol') ? '\n' : '\n\n';
    this.breakLine(gap);
    this.children(node);
    this.breakLine(gap);
  }

  private formula(math: Element): void {
    const isDisplayed = math.attribs['display'] === 'block' && !this.isCell;
    const tex = texOfFormula(math);
    const length = this.passOver(math);
    if (!tex) {
      this.written.length += length;
      return;
    }
    if (isDisplayed) this.breakLine('\n\n');
    const atom = this.whole(isDisplayed ? `$$${tex}$$` : `$${tex}$`, length);
    if (atom) this.written.formulas.push(atom);
    if (isDisplayed) this.breakLine('\n\n');
  }

  private code(element: Element): void {
    this.breakLine('\n\n');
    if (!hasLetters(element) || this.isUnseen()) this.children(element);
    else {
      this.flush();
      this.sign(`\`\`\`\n${this.prefix}`);
      this.codeFrom = this.written.markdown.length;
      this.isCode = true;
      this.children(element);
      this.isCode = false;
      this.codeGap = '';
      this.written.codes.push({ from: this.codeFrom, to: this.written.markdown.length });
      this.gap = '';
      this.sign(`\n${this.prefix}\`\`\``);
    }
    this.breakLine('\n\n');
  }

  private quote(element: Element): void {
    this.breakLine('\n\n');
    this.flush();
    this.open('> ');
    this.within('> ', element);
    this.breakLine('\n\n');
  }

  private listItem(element: Element): void {
    this.breakLine('\n');
    this.flush();
    const list = element.parent;
    let sign = '- ';
    if (list && isTag(list) && list.name === 'ol') {
      const number = this.items.get(list) ?? (Number(list.attribs['start'] ?? 1) || 1);
      this.items.set(list, number + 1);
      sign = `${number}. `;
    }
    this.open(sign);
    this.within('  ', element);
    this.breakLine('\n');
  }

  private row(element: Element): void {
    this.breakLine('\n');
    this.flush();
    this.sign('|');
    // Nothing is loose between them any more: see `straighten` in `reading-text.ts`.
    const cells = tagsIn(element).filter(({ name }) => !UNCOUNTED_ELEMENTS.has(name));
    const wasCell = this.isCell;
    for (const cell of cells) {
      this.open(' ');
      this.isCell = true;
      // Beside a table of ours: the name of a column, or the number of a row.
      if (this.hasSigns) this.sign((cell.attribs['data-sign'] ?? '').replaceAll('|', '\\|'));
      this.children(cell);
      this.isCell = wasCell;
      this.gap = '';
      this.sign(' |');
    }
    if (isFirstRow(element) && !wasCell) {
      this.sign(`\n${this.prefix}|${' --- |'.repeat(cells.length)}`);
    }
    this.breakLine('\n');
  }
}

/**
 * Writes the `<body>` of a part. `unseen` is what nobody can see of it, and is left out. `hasSigns` is
 * only for tables that we made: in a file of somebody else, `data-sign` would be hidden words.
 */
export function writePart(
  body: Element,
  unseen: readonly Stretch[] = [],
  hasSigns = false,
): WrittenPart {
  const writer = new Writer(unseen, hasSigns);
  writer.node(body);
  return writer.written;
}

/** The one of some stretches that goes on at a place, if any does. */
export const stretchAt = (list: readonly Atom[], at: number): Atom | undefined => {
  const one = list[firstWhere(list, ({ to }) => to > at)];
  return one && one.from <= at ? one : undefined;
};

/** The first of the blocks, formulas or pictures that begins there or later. */
export const firstBeginning = (list: ReadonlyArray<{ from: number }>, from: number): number =>
  firstWhere(list, (one) => one.from >= from);

/** Where a point of the part is in the Markdown: at the block that begins there, if one does. */
export function offsetOf(written: WrittenPart, { at, picture }: TextPoint): number {
  if (at === 0 && picture === 0) return 0;
  const { blocks, pictures } = written;
  const placeOf = (from: number) => written.at[from] ?? written.length;
  let block = firstWhere(blocks, ({ from }) => placeOf(from) >= at);
  for (; block < blocks.length && placeOf(blocks[block]!.from) === at; block++) {
    const { from } = blocks[block]!;
    if (firstBeginning(pictures, from) === picture) return from;
  }
  return Math.max(firstFrom(written.at, at), pictures[picture - 1]?.to ?? 0);
}

/** A piece of the Markdown, with its pictures numbered from 1. */
export function piece({ markdown, pictures }: WrittenPart, from: number, to: number): string {
  const first = firstBeginning(pictures, from);
  let text = '';
  let at = from;
  for (let i = first; i < pictures.length && pictures[i]!.from < to; i++) {
    const { number, ...picture } = pictures[i]!;
    if (number.to === number.from || picture.to > to) continue;
    text += `${markdown.slice(at, number.from)}${i - first + 1}`;
    at = number.to;
  }
  return `${text}${markdown.slice(at, to)}`.trim();
}
