import {
  citationLink,
  citedTextInAddress,
  drawingIdOf,
  LINK_RE,
  type MarkdownPart,
  markdownParts,
  namedWithFormulas,
  parseAttachmentHref,
  parseCitationHref,
  parseMentionHref,
  picturesIn,
} from '@fairuz/contracts';
import { msg, ph } from '@lingui/core/macro';
import katex from 'katex';
import { Marked, type MarkedExtension } from 'marked';
import { i18n } from '../i18n/i18n.ts';

export interface MarkdownBlock {
  index: number;
  text: string;
  complete: boolean;
  kind: 'prose' | 'code' | 'mermaid' | 'display_math';
}

export interface RenderedRichBlock {
  html: string;
  mermaidSource: string | null;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Encoded, and without the marks that `renderText` puts HTML in place of. */
const inAttribute = (text: string) => encodeURIComponent(text).replaceAll('FAIRUZ', '%46AIRUZ');

/** The words of the passage that a page citation on screen names. */
export const citedTextOf = (button: Element) =>
  decodeURIComponent(button.getAttribute('data-fairuz-passage') ?? '');

function isSafeLinkHref(rawHref: string | null | undefined): boolean {
  if (!rawHref) return false;
  try {
    const parsed = new URL(rawHref);
    return (
      parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

/** What a picture without words of its own is called. */
const pictureName = () => i18n._(msg({ message: 'image', context: 'alt text' }));

/** Notes save this for a picture that nobody said anything about. */
const NO_WORDS = 'image';

/**
 * What stands in a text for a picture that is not shown there: “[image: A cell]”. `shown` is its
 * words as they are drawn.
 */
export const pictureInWords = (words: string, shown = words): string =>
  words && words !== NO_WORDS
    ? i18n._(
        msg({
          message: `[image: ${ph({ words: shown })}]`,
          comment: 'In a text, in the place of a picture that is not shown. {words}: what is on it',
        }),
      )
    : `[${pictureName()}]`;

// Escape raw HTML, block unsafe URL schemes (javascript:/data:/file:), and block remote image pixels.
const SAFE: MarkedExtension = {
  gfm: true,
  breaks: false,
  renderer: {
    html(token) {
      return escapeHtml(token.raw);
    },
    link(token) {
      const label = this.parser.parseInline(token.tokens);
      const mention = parseMentionHref(token.href);
      if (mention) {
        // Like a citation, it gets its look in `renderText`.
        return `<fairuz-item kind="${mention.kind}" id="${escapeHtml(mention.id)}">${label}</fairuz-item>`;
      }
      const attachment = parseAttachmentHref(token.href);
      if (attachment) {
        return `<span class="fairuz-mention-chip" dir="auto" data-fairuz-attachment="${attachment.kind}" data-fairuz-attachment-id="${escapeHtml(attachment.id)}"${attachment.itemId ? ` data-fairuz-attachment-item="${escapeHtml(attachment.itemId)}"` : ''}${attachment.text ? ` data-fairuz-attachment-text="${escapeHtml(attachment.text)}"` : ''}>${label}</span>`;
      }
      const cited = parseCitationHref(token.href);
      if (cited?.resourceId && cited.pageNum) {
        // Becomes a link in `renderText`; raw HTML is escaped, so only this can write the tag.
        return `<fairuz-cite pdf="${encodeURIComponent(cited.resourceId)}" page="${cited.pageNum}" text="${inAttribute(cited.text ?? '')}">${label}</fairuz-cite>`;
      }
      if (!isSafeLinkHref(token.href)) {
        return `<span>${label}</span>`;
      }
      const titleAttr = token.title ? ` title="${escapeHtml(token.title)}"` : '';
      return `<a href="${escapeHtml(token.href)}"${titleAttr} target="_blank" rel="noopener noreferrer">${label}</a>`;
    },
    image({ tokens }) {
      const words = this.parser.parseInline(tokens, this.parser.textRenderer);
      const shown = pictureInWords(words, `<bdi>${escapeHtml(words)}</bdi>`);
      return `<span class="text-stone-500">${shown}</span>`;
    },
  },
};
const safeMarked = new Marked(SAFE);

/**
 * A picture that is in its address, or that the window holds, so that showing it asks nobody for
 * anything. No SVG in an address: nothing in one runs or loads, but a few lines of it can keep the
 * window at work for good, and a text can be from a file or a model.
 */
const HELD_PICTURE = /^(?:data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,|blob:)/i;

const markedWithPictures = new Marked(SAFE, {
  renderer: {
    image({ href, tokens }) {
      // The one above goes on from here.
      if (!HELD_PICTURE.test(href)) return false;
      const words = this.parser.parseInline(tokens, this.parser.textRenderer) || pictureName();
      return `<img class="fairuz-picture" src="${escapeHtml(href)}" alt="${escapeHtml(words)}">`;
    },
  },
});

/** How pictures of Fairuz are shown (`fairuz-drawing:`), in the texts that can have some. */
export interface DrawnPictures {
  /** Null for one that can't be shown now. */
  urlOf: (drawingId: string) => string | null;
  /** Each is a button then, that shows it larger. */
  isButton: boolean;
}

const markedWithDrawings = new Marked(SAFE, {
  renderer: {
    image({ href, tokens }) {
      const drawingId = drawingIdOf(href);
      if (!drawingId) return false;
      const words = this.parser.parseInline(tokens, this.parser.textRenderer) || pictureName();
      // Becomes a picture in `drawPictures`; raw HTML is escaped, so only this can write the tag.
      return `<fairuz-picture id="${encodeURIComponent(drawingId)}" alt="${escapeHtml(words)}">`;
    },
  },
});
const DRAWN = /<fairuz-picture id="([^"]*)" alt="([^"]*)">/g;
const ONLY_DRAWN = /^\s*(?:<fairuz-picture [^>]*>\s*){2,}$/;

/**
 * Puts the pictures in their places. `markdown` is what they were written in: Markdown has more ways to
 * write one than are searched for elsewhere, and one that nobody knows of must not be shown.
 */
function drawPictures(html: string, { urlOf, isButton }: DrawnPictures, markdown: string): string {
  const known = new Set(picturesIn(markdown).map(({ address }) => drawingIdOf(address)));
  // `words` are escaped already.
  return html.replace(DRAWN, (_m, encoded: string, words: string) => {
    const id = decodeURIComponent(encoded);
    const src = known.has(id) ? urlOf(id) : null;
    if (!src) {
      const said = words === escapeHtml(pictureName()) ? '' : words;
      return `<span class="text-stone-500">${pictureInWords(said, `<bdi>${said}</bdi>`)}</span>`;
    }
    const picture = `<img src="${escapeHtml(src)}" alt="${words}">`;
    if (!isButton) return `<span class="fairuz-drawing">${picture}</span>`;
    const hint = escapeHtml(i18n._(msg`See it larger`));
    return `<button type="button" class="fairuz-drawing" title="${hint}">${picture}</button>`;
  });
}

/** The picture that a click was on, when it is one to see larger. */
export function pressedPicture(target: EventTarget): { src: string; words: string } | null {
  const button = target instanceof Element ? target.closest('button.fairuz-drawing') : null;
  const picture = button?.querySelector('img');
  return picture ? { src: picture.src, words: picture.alt } : null;
}

/** From the private use area, so no text holds it. */
const PART = '\uE000';

/** The Markdown with each link as the words it shows, for a text that is cut to a length. */
export function linksAsWords(markdown: string): string {
  const parts = markdownParts(citedTextInAddress(markdown));
  return parts
    .map((part, i) => (part.kind === 'text' ? part.raw : `${PART}${i}${PART}`))
    .join('')
    .replace(LINK_RE, '$1')
    .replace(/\uE000(\d+)\uE000/g, (_m, i: string) => parts[Number(i)]?.raw ?? '');
}

/** Puts `\[…\]` on lines of its own. */
const displayOnLines = (part: MarkdownPart): string =>
  part.kind === 'formula' && part.raw.startsWith('\\[') ? `\n$$\n${part.tex}\n$$\n` : part.raw;

/** Writes `\(…\)` as `$…$`, and `\[…\]` as `$$…$$` on lines of its own. */
export function normalizeMathDelimiters(markdown: string): string {
  return markdownParts(markdown)
    .map((part) =>
      part.kind === 'formula' && part.raw.startsWith('\\(')
        ? `$${part.tex}$`
        : displayOnLines(part),
    )
    .join('');
}

function classifyBlockKind(text: string): MarkdownBlock['kind'] {
  const trimmed = text.trim();
  if (trimmed.startsWith('```mermaid') || trimmed.startsWith('~~~mermaid')) {
    return 'mermaid';
  }
  if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
    return 'code';
  }
  if (trimmed.startsWith('$$')) {
    return 'display_math';
  }
  return 'prose';
}

/**
 * Splits Markdown into completed stable blocks (safe to memoize) and an optional trailing
 * in-progress block during streaming, respecting fenced code blocks and `$$` display math.
 */
export function splitMarkdownBlocks(markdown: string, isStreaming = false): MarkdownBlock[] {
  const parts = markdownParts(citedTextInAddress(markdown, isStreaming));
  const lines = parts.map(displayOnLines).join('').split('\n');
  const blocks: MarkdownBlock[] = [];
  let current: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let inDisplayMath = false;

  const pushBlock = (complete: boolean) => {
    const text = current.join('\n').trim();
    if (text.length > 0) {
      blocks.push({
        index: blocks.length,
        text,
        complete,
        kind: classifyBlockKind(text),
      });
    }
    current = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (!inDisplayMath) {
      const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
      if (fenceMatch?.[1]) {
        const marker = fenceMatch[1];
        const ch = marker[0] ?? '`';
        if (!inFence) {
          if (current.length > 0) {
            pushBlock(true);
          }
          inFence = true;
          fenceChar = ch;
          fenceLen = marker.length;
          current.push(line);
          continue;
        }
        if (ch === fenceChar && marker.length >= fenceLen && trimmed === marker) {
          current.push(line);
          inFence = false;
          fenceChar = '';
          fenceLen = 0;
          pushBlock(true);
          continue;
        }
      }
    }

    if (!inFence && trimmed === '$$') {
      if (!inDisplayMath) {
        if (current.length > 0) pushBlock(true);
        inDisplayMath = true;
        current.push(line);
        continue;
      }
      current.push(line);
      inDisplayMath = false;
      pushBlock(true);
      continue;
    }

    if (!inFence && !inDisplayMath && trimmed === '') {
      if (current.length > 0) {
        pushBlock(true);
      }
      continue;
    }

    current.push(line);
  }

  if (current.length > 0) {
    const complete = !isStreaming && !inFence && !inDisplayMath;
    pushBlock(complete);
  }

  return blocks;
}

/**
 * A page mentioned at the end of a citation link's text, in the app's languages, and the signs after
 * it. "The number pi" and "5 p.m." mention none.
 */
const PAGE_REF_RE =
  /(^|>|[\s,;:([]+)(?:pp?\.(?:\s+|(?=\p{Nd}))[^\s<\])&"”»’]{1,16}?|(?:pp?|pages?|ص\.?|صفحة)\s*\p{Nd}+(?:\s*[–—-]\s*\p{Nd}+)?|(?:pp?|pages?)\s+[ivxlcdm]+)((?:[\])"”»’'.,;:!?]|&quot;|&#39;|<\/\w+>)*)$/iu;

/**
 * What a citation link's text has around the page: "Theorem 2, p. 63" has "Theorem 2, " before it,
 * and "p. 63" has nothing. Null for a text without a page.
 */
function aroundPage(label: string): { before: string; after: string } | null {
  const isName = (part: string) => /[^\s,;:([\]]/.test(part.replace(/<[^>]*>/g, ''));
  const page = PAGE_REF_RE.exec(label);
  if (!page) {
    const isPage = !isName(label) || /^\p{Nd}+$/u.test(label.replace(/<[^>]*>/g, '').trim());
    return isPage ? { before: '', after: '' } : null;
  }
  const [, lead = '', after = ''] = page;
  const before = label.slice(0, page.index) + lead;
  return isName(before) ? { before, after } : { before: '', after: '' };
}

/** The rest of a formula, which can hold half of a pair of brackets, but not the end of a link. */
const FORMULA_REST = String.raw`(?:(?!\]\()[^$\n])*\$`;
/** What a name in Markdown can hold: an escaped sign, a formula, a dollar sign alone, brackets. */
const NAME_PART = String.raw`\\(?:.|$)|\$${FORMULA_REST}|\$(?!${FORMULA_REST})|\[[^[\]\n]*(?:\]|$)`;
const HALF_LINK_RE = new RegExp(
  String.raw`\[((?:[^[\]$\\\n]|${NAME_PART})*)\]\((?:fairuz[-:][^\s)]*|f(?:a(?:i(?:r(?:uz?)?)?)?)?|https?:(?:[^\s()]|\([^\s()]*(?:\)|$))*|h(?:t(?:t(?:ps?)?)?)?)?$`,
  'i',
);
const HALF_CITATION_RE = /\[(?:p(?:p|ages?)?\.?\s*[^[\]\s]{0,16})?\]?$/i;
/** What may become the name in a link: it begins like "§13" or "1.2 Sets", and is no `[a, b)`. */
const HALF_NAME_RE = new RegExp(
  String.raw`(?<!\\)\[(?=[*_“"«‘]*(?:[\p{L}§]|\d+(?:\.\d+)*\.?\s+\p{L}))((?:[^[\]()$\\${'`'}\n]|\([^()\n]*(?:\)|$)|${NAME_PART})*)\]?$`,
  'u',
);
/** A text in brackets that is longer is hardly a name. */
const MOST_NAMED = 120;

/**
 * Holds back a link still being streamed: it would show as raw text, and `[p. 63]` could yet become
 * the text of a link to another PDF page.
 */
function withoutHalfLink(text: string): string {
  const withoutPage = (name: string) =>
    (aroundPage(name)?.before ?? name).replace(/[\s,;:([]+$/, '');
  if (HALF_LINK_RE.test(text)) {
    return text.replace(HALF_LINK_RE, (link, name: string) =>
      /\]\(h[^\]]*$/i.test(link) ? name : withoutPage(name),
    );
  }
  const name = HALF_NAME_RE.exec(text);
  const page = HALF_CITATION_RE.exec(text);
  // A bracket in a name can look like the start of a citation.
  if (page && !(name && name.index < page.index)) return text.slice(0, page.index);
  if (!name || name[1]!.length > MOST_NAMED) return text;
  // In code that nothing closes yet, as in `list[index`.
  if (text.slice(0, name.index).split('`').length % 2 === 0) return text;
  return text.slice(0, name.index) + withoutPage(name[1]!);
}

/** How a citation reads: the name of its page, and what hovering adds. */
export interface CitationText {
  page: string;
  title?: string;
}

/**
 * Names a cited PDF page. `linkedPdf` is the PDF a citation link names, absent for a bare `[p. N]`;
 * null when it is not one of the project's, so the link stays plain text.
 */
export type CitationNamer = (pageNum: number, linkedPdf?: string) => CitationText | null;

/** What a click can open where a text is shown. What it cannot is only words there. */
export interface Openable {
  pages: boolean;
  items: boolean;
}
const ALL_OPEN: Openable = { pages: true, items: true };

const LINK = 'role="link" tabindex="0" class="fairuz-link"';

/**
 * A cited page as a link. `label` is its text: "Theorem 2, p. 63", in which the page gets its name
 * here, or words of a sentence, "hated", which stay as they are and have the page on hover.
 * `passage` is already encoded, see `inAttribute`.
 */
function citation(
  page: number,
  { page: name, title }: CitationText,
  isOpen: boolean,
  { pdf, passage, label = '' }: { pdf?: string; passage?: string; label?: string } = {},
): string {
  const pdfAttr = pdf ? ` data-fairuz-pdf="${escapeHtml(pdf)}"` : '';
  const passageAttr = passage ? ` data-fairuz-passage="${passage}"` : '';
  const link = isOpen ? ` ${LINK} data-fairuz-page="${page}"${pdfAttr}${passageAttr}` : '';
  const around = aroundPage(label);
  const hint = [around ? '' : `p. ${name}`, title ?? ''].filter(Boolean).join(' · ');
  const titleAttr = hint ? ` title="${escapeHtml(hint)}"` : '';
  const shown = around
    ? `${around.before}<bdi dir="ltr" class="whitespace-nowrap">p. ${escapeHtml(name)}</bdi>${around.after}`
    : label;
  return `<span${link}${titleAttr}>${shown}</span>`;
}

/**
 * `citationText` names a cited PDF page; by default its number. `showsPictures`: those that the
 * window holds already, and never one from anywhere else. `drawn` is for those that Fairuz has.
 */
export function renderRichBlock(
  block: MarkdownBlock,
  citationText: CitationNamer = (pageNum) => ({ page: String(pageNum) }),
  canOpen: Openable = ALL_OPEN,
  showsPictures = false,
  drawn: DrawnPictures | null = null,
): RenderedRichBlock {
  const text = block.kind === 'prose' && !block.complete ? withoutHalfLink(block.text) : block.text;

  // Fenced Mermaid diagram: defer SVG rendering until the closing fence has arrived
  if (block.kind === 'mermaid') {
    const match = /^(?:```|~~~)mermaid[^\n]*\n([\s\S]*?)(?:\n(?:```|~~~)\s*)?$/.exec(text.trim());
    const hasClosingFence = /\n(?:```|~~~)\s*$/.test(text.trim());
    if (match?.[1] && block.complete && hasClosingFence) {
      return { html: '', mermaidSource: match[1].trim() };
    }
    return {
      html: '<div class="fairuz-mermaid-box text-xs text-stone-500">Streaming Mermaid diagram…</div>',
      mermaidSource: null,
    };
  }

  // Fenced code blocks: keep strictly LTR & literal (never run math parsing inside)
  if (block.kind === 'code') {
    const html = safeMarked.parse(text, { async: false });
    return { html, mermaidSource: null };
  }

  const html = renderText(text, citationText, canOpen, (safe) =>
    // Apply Bidi dir="auto" per prose block element
    (drawn ? markedWithDrawings : showsPictures ? markedWithPictures : safeMarked)
      .parse(safe, { async: false })
      .replace(/<p>(.*?)<\/p>/gs, (paragraph, inside: string) => {
        if (ONLY_DRAWN.test(inside)) return `<p class="fairuz-drawings">${inside}</p>`;
        return hasLetters(inside) ? `<p dir="auto">${inside}</p>` : paragraph;
      })
      .replaceAll('<li>', '<li dir="auto">')
      // Lists too, or an RTL list keeps its markers on the left, outside the text.
      .replace(/<(ol|ul)(?=[\s>])/g, '<$1 dir="auto"')
      .replaceAll('<blockquote>', '<blockquote dir="auto">')
      .replace(/<(h[1-6])>/g, '<$1 dir="auto">'),
  );
  return { html: drawn ? drawPictures(html, drawn, block.text) : html, mermaidSource: null };
}

/**
 * Whether a paragraph says itself in which direction it runs. One with only numbers and formulas goes by
 * what it stands in: by itself it would always run from the left, away from the rest of an Arabic page.
 */
const hasLetters = (html: string): boolean =>
  /\p{L}/u.test(html.replace(/FAIRUZMATHTOK\d+END|<[^>]*>|&#?\w+;/g, ''));

/** A formula with what is written on to it and may not start a line: “$n$,”, “$k$th”, “$n$-tuple”. */
const FORMULA_WITH_SIGNS =
  /FAIRUZMATHTOK\d+END(?:[.,;:!?)\]،؛؟。\p{Pd}]|(?<=END\p{Pd}?)\p{L}{1,4}(?!\p{L}))+/gu;

/** Markdown inside a line: no paragraph around it, and no formula on a line of its own. */
export function renderRichInline(text: string): string {
  return renderText(
    citedTextInAddress(text).replace(/\s+/g, ' '),
    (pageNum) => ({ page: String(pageNum) }),
    { pages: true, items: false },
    (safe) =>
      safeMarked
        .parseInline(safe, { async: false })
        .replace(FORMULA_WITH_SIGNS, '<span class="whitespace-nowrap">$&</span>'),
    true,
  );
}

/**
 * What a citation in a note is called: the name it was given, with formulas in TeX, and in it the
 * page as it is called now. Only the words, without the link.
 */
export function renderCitedPlace(label: string, page: string): string {
  return renderText(
    citationLink(namedWithFormulas(label), 'file', 1),
    () => ({ page }),
    { pages: false, items: false },
    (safe) => safeMarked.parseInline(safe, { async: false }),
    true,
  );
}

/** Markdown with its formulas and page citations drawn; `toHtml` does the rest. */
function renderText(
  text: string,
  citationText: CitationNamer,
  canOpen: Openable,
  toHtml: (safe: string) => string,
  isInLine = false,
): string {
  // A mark in place of each formula, which Markdown leaves alone.
  const mathTokens: Array<{ display: boolean; tex: string }> = [];
  let safe = markdownParts(text)
    .map((part) => {
      if (part.kind !== 'formula') {
        return part.kind === 'code'
          ? part.raw
          : part.raw.replace(/\\([\\$])/g, (pair, sign) => (sign === '$' ? sign : pair));
      }
      mathTokens.push({ display: part.isDisplay && !isInLine, tex: part.tex });
      return `FAIRUZMATHTOK${mathTokens.length - 1}END`;
    })
    .join('');

  // Convert clickable PDF citations `[p. 2]` into safe links (outside code spans).
  // As the text of one of the app's links they say nothing about the PDF page: the link does.
  const citationCodeTokens: string[] = [];
  safe = safe.replace(/(`+)([^`]*?)\1/g, (match) => {
    const id = citationCodeTokens.length;
    citationCodeTokens.push(match);
    return `FAIRUZCITECODE${id}END`;
  });
  const citations: number[] = [];
  safe = safe.replace(
    /(?<!\\)\[p\.\s*(\d+)\](?!\]?\(fairuz-(?:resource|attachment|ref):)/gi,
    (_m, pageStr: string) => {
      const pageNum = Number.parseInt(pageStr, 10);
      if (!Number.isFinite(pageNum) || pageNum <= 0) return _m;
      const id = citations.length;
      citations.push(pageNum);
      return `FAIRUZCITE${id}END`;
    },
  );
  safe = safe.replace(
    /FAIRUZCITECODE(\d+)END/g,
    (_m, idx: string) => citationCodeTokens[Number(idx)] ?? '',
  );

  // What is said of a picture is no place for HTML.
  let html = toHtml(safe).replace(/ alt="[^"]*"/g, (alt) =>
    alt
      .replace(/FAIRUZMATHTOK(\d+)END/g, (_m, i: string) =>
        escapeHtml(mathTokens[Number(i)]?.tex ?? ''),
      )
      .replace(/FAIRUZCITE(\d+)END/g, (_m, i: string) => `p. ${citations[Number(i)]}`),
  );

  html = html.replace(/FAIRUZCITE(\d+)END/g, (_m, idx: string) => {
    const page = citations[Number(idx)] ?? 1;
    return citation(page, citationText(page) ?? { page: String(page) }, canOpen.pages);
  });
  html = html.replace(
    /<fairuz-cite pdf="([^"]*)" page="(\d+)" text="([^"]*)">([\s\S]*?)<\/fairuz-cite>/g,
    (_m, encodedPdf: string, pageStr: string, passage: string, label: string) => {
      const pdf = decodeURIComponent(encodedPdf);
      const page = Number(pageStr);
      const name = citationText(page, pdf);
      if (!name) return `<span>${label}</span>`;
      return citation(page, name, canOpen.pages, { pdf, passage, label });
    },
  );
  html = html.replace(
    /<fairuz-item kind="([^"]*)" id="([^"]*)">([\s\S]*?)<\/fairuz-item>/g,
    (_m, kind: string, id: string, label: string) =>
      canOpen.items
        ? `<span ${LINK} dir="auto" data-fairuz-ref-kind="${kind}" data-fairuz-ref-id="${id}">${label}</span>`
        : `<bdi>${label}</bdi>`,
  );

  return html.replace(/FAIRUZMATHTOK(\d+)END/g, (_m, idx: string) => {
    const token = mathTokens[Number(idx)];
    if (!token) return '';
    try {
      const rendered = katex.renderToString(token.tex, {
        displayMode: token.display,
        throwOnError: false,
        strict: false,
      });
      return token.display
        ? `<div class="fairuz-math-display" dir="ltr">${rendered}</div>`
        : `<span class="fairuz-math-inline" dir="ltr">${rendered}</span>`;
    } catch {
      return `<code dir="ltr">${escapeHtml(token.tex)}</code>`;
    }
  });
}
