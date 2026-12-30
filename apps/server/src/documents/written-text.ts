import { addressOf, decoded, type Place } from '@fairuz/contracts';
import { analyse } from 'chardet';
import { Marked, type TokenizerAndRendererExtension } from 'marked';
import { userError } from '../user-error.ts';
import { readText } from './epub.ts';
import { formulaHtml } from './formulas.ts';
import { escapeHtml, type SourceDocument, TEXT_STYLE } from './source-document.ts';

function page(body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${TEXT_STYLE}</style></head><body dir="auto">${body}</body></html>`;
}

/** Read in the wrong encoding, rather than damaged in a few places. */
function isMisread(text: string): boolean {
  let lost = 0;
  let kept = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0xfffd) lost += 1;
    else if (code > 0x7f) kept += 1;
  }
  return lost > kept;
}

const isAscii = (byte: number): boolean => byte < 0x80;

/** How much of a text is enough to tell its encoding. */
const SAMPLE_BYTES = 64 * 1024;
const EURO = 0x80;
/** A euro sign and a word or two with an accent, as in a list of prices. */
const FEW_SIGNS = 4;
/** What `chardet` says of East Asian encodings when it has no reason to. */
const GUESSWORK = 10;

/** Text from before Unicode, when each part of the world had an encoding of its own. */
function readOldText(bytes: Uint8Array): string {
  const first = bytes.findIndex((byte) => !isAscii(byte));
  const from = bytes.lastIndexOf(0x0a, first) + 1;
  const sample = bytes.subarray(from, from + SAMPLE_BYTES);
  // A short text, or a table with a few words in it, can fit several. Files come from Windows far
  // more often, and most of all from the west of Europe.
  const usual = (name: string) =>
    new TextDecoder(name).encoding === 'windows-1252' ? 2 : Number(name.startsWith('windows'));
  // French prices look a little more like Romanian. Most who pay in euros write in this one. It must
  // not be more than a little, nor for other texts: short ones in Czech or Turkish would be misread.
  const signs = sample.filter((byte) => !isAscii(byte));
  const hasPrices = signs.length < FEW_SIGNS && signs.includes(EURO);
  const sureness = ({ name, confidence }: { name: string; confidence: number }) =>
    hasPrices && usual(name) === 2 ? confidence * 1.4 : confidence;
  const likely = analyse(sample)
    .filter(
      ({ name, confidence }) =>
        confidence > (/^(?:windows|ISO-8859|KOI8)/.test(name) ? 0 : GUESSWORK) &&
        !/^(?:UTF|ISO-2022)/.test(name),
    )
    .toSorted((a, b) => sureness(b) - sureness(a) || usual(b.name) - usual(a.name))
    .map(({ name }) => name);
  // One in which some of the bytes mean nothing is not the one it was written in. As a stream: the
  // sample can end in the middle of a letter.
  const fits = (name: string) =>
    !new TextDecoder(name).decode(sample, { stream: true }).includes('\ufffd');
  return new TextDecoder(likely.find(fits) ?? likely[0] ?? 'windows-1252').decode(bytes);
}

/** What no text in UTF-8 has a lot of. */
// oxlint-disable-next-line no-control-regex
const NOT_TEXT = /[\0-\u0008\u000e-\u001f\ufffd]/g;

/**
 * UTF-16, which may say so at its beginning. Else zeros give it away, with spaces and lines at least, and it makes no
 * sense as anything else. Read from the wrong end, it has no spaces.
 */
function utf16Of(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const sample = bytes.subarray(0, SAMPLE_BYTES & ~1);
  if (!sample.includes(0)) return null;
  const plain = new TextDecoder().decode(sample);
  if ((plain.match(NOT_TEXT)?.length ?? 0) * 20 < plain.length) return null;
  // Every sign of ASCII counts, not only spaces: a 0 from the wrong end is a wide space.
  const plainIn = (encoding: string) =>
    new TextDecoder(encoding).decode(sample).match(/[\t\n\r -~\u3000]/g)?.length ?? 0;
  return plainIn('utf-16be') > plainIn('utf-16le') ? 'utf-16be' : 'utf-16le';
}

/** The text of a file, in whatever encoding it is, with one sign for a new line. */
export function textIn(bytes: Uint8Array): string {
  const utf16 = utf16Of(bytes);
  const text = utf16 ? new TextDecoder(utf16).decode(bytes) : readText(bytes);
  const readable = isMisread(text) ? readOldText(bytes) : text;
  if (!readable.trim()) throw userError('file_unreadable', {}, 'Nothing in the text file');
  return readable.replace(/\r\n?/g, '\n');
}

const onePage = (html: string): SourceDocument => ({
  sources: [{ path: 'text.html', html: page(html), page: null }],
  assets: new Map(),
  outline: [],
  printedPages: [],
});

/** A line as long as this was ended by the edge of a window, not by the writer. */
const WRAPPED_LINE = 50;

/** Plain text: paragraphs run on where the file only broke them to fit a screen. */
export function readPlainText(bytes: Uint8Array): SourceDocument {
  const paragraphs = textIn(bytes)
    .split(/\n[\t \f]*\n|\f/)
    .map((paragraph) => paragraph.replace(/^\n+|\s+$/g, ''))
    .filter((paragraph) => paragraph.trim());
  const html = paragraphs.map((paragraph) => {
    const lines = paragraph.split('\n');
    const isWrapped =
      lines.length > 1 &&
      lines.slice(0, -1).every((line) => line.length >= WRAPPED_LINE && !/^\s{2,}/.test(line));
    return isWrapped
      ? `<p>${escapeHtml(lines.map((line) => line.trim()).join(' '))}</p>`
      : `<p class="lines">${escapeHtml(paragraph)}</p>`;
  });
  return onePage(html.join('\n'));
}

/** What GitHub calls a heading in links: “Install & setup” is `install--setup`. */
const slugOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, '')
    .replace(/\s/g, '-');

/** The same for others, which put a single hyphen between two words and none at the ends. */
const looseSlugOf = (title: string): string =>
  slugOf(title).replace(/-+/g, '-').replace(/^-|-$/g, '');

const plain = (html: string): string =>
  html
    .replace(/<annotation[\s\S]*?<\/annotation>|<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) =>
      name === 'amp'
        ? '&'
        : name === 'lt'
          ? '<'
          : name === 'gt'
            ? '>'
            : name === 'quot'
              ? '"'
              : "'",
    )
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Notes apps keep their own facts about a note above it, as YAML between two lines of dashes. Such
 * a line is also how a text draws a rule, so what is between them has to look like facts.
 */
function withoutFacts(text: string): string {
  const match = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text);
  const lines = match?.[1]?.split('\n') ?? [];
  const isKey = (line: string) => /^[^\s:#-][^:]{0,40}:(?:\s|$)/.test(line);
  const isFacts =
    isKey(lines.find((line) => !line.startsWith('#')) ?? '') &&
    lines.every((line) => isKey(line) || /^(?:$|\s|#|- |[\]}])/.test(line));
  const rest = match && isFacts ? text.slice(match[0].length) : '';
  return rest.trim() ? rest : text;
}

/** Between two `$$`: no other `$$`. */
const DISPLAYED = String.raw`\$\$((?:\\[\s\S]|\$(?!\$)|[^$\\])+?)\$\$`;
const FORMULA_LINES = new RegExp(
  String.raw`^ {0,3}(?:${DISPLAYED}|\\\[((?:(?!\\\])[\s\S])+)\\\])[ \t]*(?:\n|$)`,
);
const FORMULA_DISPLAYED = new RegExp(`^${DISPLAYED}`);
/** Touching what it holds on both sides, with no digit after: “$5 and $6” is about money. */
const FORMULA =
  /^(?:\$(?![\s$])((?:\\[\s\S]|[^$\\])*?(?:\\[\s\S]|[^\s$\\]))\$(?!\d)|\\\(([\s\S]+?)\\\))/;
/** An amount and then words, as in “$10 today, or 5$”. */
const IS_PRICE = /^\d[\d.,]*\s[^\\{}^_=]*\p{L}{3}/u;

/** Has links that name a heading in another way than GitHub's lead to it all the same. */
function withLooseLinks(
  html: string,
  links: readonly Place[],
  { outline }: SourceDocument,
): string {
  // With those the text gives itself, in HTML.
  const named = new Set(Array.from(html.matchAll(/ (?:id|name)="([^"]*)"/g), ([, id]) => id));
  const headings = new Map(
    outline
      .flatMap(({ place }) => (place?.id ? [[looseSlugOf(place.id), place.id] as const] : []))
      .toReversed(),
  );
  const moved = new Map<string, string>();
  for (const place of links) {
    if (!place.id || named.has(escapeHtml(place.id))) continue;
    const heading = headings.get(looseSlugOf(place.id));
    if (!heading) continue;
    const from = escapeHtml(addressOf(place));
    place.id = heading;
    moved.set(from, escapeHtml(addressOf(place)));
  }
  if (moved.size === 0) return html;
  return html.replace(/ href="([^"]*)"/g, (all, address: string) => {
    const to = moved.get(address);
    return to ? ` href="${to}"` : all;
  });
}

export function readMarkdown(bytes: Uint8Array): SourceDocument {
  const text = withoutFacts(textIn(bytes));
  const document = onePage('');
  const links: Place[] = [];
  const slugs = new Map<string, number>();

  const formula = (
    name: string,
    { level, displayed, rule }: { level: 'block' | 'inline'; displayed: boolean; rule: RegExp },
  ): TokenizerAndRendererExtension => ({
    name,
    level,
    start(source) {
      if (level === 'inline') return /\$|\\\(/.exec(source)?.index;
      // Only a line that starts with one ends the paragraph above it.
      const lineEnd = /\n {0,3}(?:\$\$|\\\[)/.exec(source)?.index;
      return lineEnd === undefined ? undefined : lineEnd + 1;
    },
    tokenizer(source) {
      const match = rule.exec(source);
      const tex = match?.[1] ?? match?.[2] ?? '';
      if (!match || (source.startsWith('$') && !displayed && IS_PRICE.test(tex))) return undefined;
      return { type: name, raw: match[0], tex };
    },
    renderer: ({ tex }) => formulaHtml(String(tex), displayed),
  });

  const marked = new Marked({
    gfm: true,
    extensions: [
      formula('formulaLines', { level: 'block', displayed: true, rule: FORMULA_LINES }),
      formula('formulaDisplayed', { level: 'inline', displayed: true, rule: FORMULA_DISPLAYED }),
      formula('formula', { level: 'inline', displayed: false, rule: FORMULA }),
    ],
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const title = plain(html);
        const slug = slugOf(title);
        const seen = slugs.get(slug) ?? 0;
        slugs.set(slug, seen + 1);
        const id = seen === 0 ? slug : `${slug}-${seen}`;
        if (title) document.outline.push({ title, level: depth, place: { source: 0, id } });
        return `<h${depth} id="${escapeHtml(id)}">${html}</h${depth}>\n`;
      },
      link({ href, tokens }) {
        const html = this.parser.parseInline(tokens);
        if (/^(?:https?|mailto):/i.test(href)) return `<a href="${escapeHtml(href)}">${html}</a>`;
        if (!href.startsWith('#')) return html;
        const place = { source: 0, id: decoded(href.slice(1)) };
        links.push(place);
        return `<a href="${escapeHtml(addressOf(place))}">${html}</a>`;
      },
      // Only its address came along, not the picture itself.
      image({ href, text }) {
        return href.startsWith('data:')
          ? `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}">`
          : `<em>${escapeHtml(text)}</em>`;
      },
    },
  });
  const html = marked.parse(text, { async: false });
  document.sources[0]!.html = page(withLooseLinks(html, links, document));
  return document;
}
