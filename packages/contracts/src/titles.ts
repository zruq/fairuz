import { turnBrackets } from './brackets.ts';
import { NEW_CHAT_TITLE } from './default-text.ts';
import { citedTextInAddress } from './mentions.ts';
import { TopicNameSchema } from './primitives.ts';
import { MAX_TOPICS_OF_CHAT } from './topics.ts';

/** Bullet-like marks PDF text often starts with (list markers, decorative glyphs). */
const LEADING_MARKS = /^[\s•·‣◦▪▫●○■□►▶▸→⇒*–—-]+/u;

/**
 * A readable chat title from a passage of source text: collapses whitespace, drops leading
 * bullet marks, turns shouting (mostly upper-case) text into sentence case, and cuts at a word
 * boundary. Scripts without letter case (Arabic, Hebrew, CJK…) pass through unchanged.
 */
export function threadTitleFromText(text: string, maxLength = 56): string {
  let title = text.replace(/\s+/g, ' ').replace(LEADING_MARKS, '').trim();
  if (!title) return '';

  const upper = title.match(/\p{Lu}/gu)?.length ?? 0;
  const lower = title.match(/\p{Ll}/gu)?.length ?? 0;
  if (upper + lower >= 4 && upper / (upper + lower) >= 0.8) {
    const lowered = title.toLowerCase();
    const first = lowered.search(/\p{L}/u);
    title =
      first < 0
        ? lowered
        : lowered.slice(0, first) + lowered[first]!.toUpperCase() + lowered.slice(first + 1);
  }

  if (title.length <= maxLength) return title;
  const cut = title.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace >= maxLength * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,;:.–—-]+$/u, '')}…`;
}

/**
 * Tidies text read from a PDF's text layer: joins words PDFium marks as hyphenated across a line
 * break (U+0002, or a soft hyphen), turns brackets the right way round and collapses whitespace.
 * `producer` is the program the PDF says it was made by.
 */
// U+0002 is how PDFium marks a hyphenated line break; it is matched on purpose.
// oxlint-disable-next-line no-control-regex
const LINE_BREAK_HYPHEN = /[\u0002\u00ad]\s*/gu;

export function normalizePdfText(text: string, producer = ''): string {
  return turnBrackets(text, producer).replace(LINE_BREAK_HYPHEN, '').replace(/\s+/gu, ' ').trim();
}

/**
 * Default title stored when creating a note page attached to a PDF highlight: derived from
 * the highlighted passage when available, otherwise `"<resourceTitle>, p. <pageNum>"`, clamped
 * to `maxLength` (160 chars, matching `NOTE_PAGE_TITLE_MAX_CHARS`).
 */
export function highlightNoteTitle(
  crop: { extractedText: string; pageNum: number },
  resourceTitle: string,
  maxLength = 160,
): string {
  const base =
    threadTitleFromText(crop.extractedText) ||
    `${resourceTitle.trim() || 'Document'}, p. ${crop.pageNum}`;
  return base.length <= maxLength
    ? base
    : `${base.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

/**
 * Produces a single-line plain-text preview from a Markdown note excerpt for compact UI lists
 * (such as the PDF reader's Highlights drawer). Preserves escaped `\$` currency signs while
 * stripping Markdown/math syntax markers.
 */
export function markdownToPlainLine(markdown: string): string {
  const lines = citedTextInAddress(markdown, true).split(/\r?\n/);
  const meaningful =
    lines.find((line) => {
      const t = line.trim();
      if (!t) return false;
      if (/^(`{3,}|~{3,})/.test(t)) return false;
      if (t === '$$') return false;
      if (/^[-*_]{3,}$/.test(t)) return false;
      return true;
    }) ?? '';

  let s = meaningful.trim();
  if (!s) return '';

  // Block-level prefixes
  s = s
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:>\s?)+/, '')
    .replace(/^[-*+]\s+\[[ xX]\]\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+\.\s+/, '');

  // Images and links (including fairuz-resource citation links)
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/(?<!\\)\[((?:\\.|[^\\[\]]|\[(?:\\.|[^\\[\]])*\])+)\]\([^)]*\)/g, '$1');

  // An excerpt can end inside one.
  s = s.replace(/\[([^[\]]*)\]\(fairuz-[^)]*$/, '$1');

  // Protect escaped dollars before stripping inline math delimiters
  s = s.replaceAll('\\$', '\u0000');

  // Inline math \( ... \) and Pandoc-style $...$
  s = s.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => inner.trim());
  s = s.replace(/\$\$([^$]+?)\$\$/g, (_m, inner: string) => inner.trim());
  s = s.replace(/(?<!\$)\$(?!\s)([^$\n]*?)(?<!\s)\$(?!\$|\d)/g, '$1');

  // Inline formatting markers without mangling underscores in identifiers
  s = s.replace(/(`+)([^`]*?)\1/g, '$2');
  s = s.replace(/(\*\*|__)(.+?)\1/g, '$2');
  s = s.replace(/~~(.+?)~~/g, '$1');
  s = s.replace(/==(.+?)==/g, '$1');
  s = s.replace(/(?<![\w\\])\*([^*\n]+?)\*(?![\w])/g, '$1');
  s = s.replace(/(?<![\w\\])_([^_\n]+?)_(?![\w])/g, '$1');

  // Restore literal dollar signs and collapse whitespace
  // Backslash escapes the Markdown writer adds (`\*`, `\_`, `\[` …) read as the plain character.
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!~=|>])/g, '$1');
  s = s.replaceAll('\u0000', '$').replace(/\s+/g, ' ').trim();
  return s;
}

/** TeX that only sets how letters look: `\\mathbb{Z}` reads as `Z`. */
const TEX_STYLE =
  /\\(?:mathbb|mathbf|mathcal|mathfrak|mathrm|mathsf|operatorname|text)\*?\s*\{([^{}]*)\}/g;

/** A Markdown text as plain lines, for search and its excerpts. */
export function markdownToPlainText(markdown: string): string {
  return citedTextInAddress(markdown)
    .split(/\r?\n/)
    .map((line) => markdownToPlainLine(line).replace(TEX_STYLE, '$1'))
    .filter(Boolean)
    .join('\n');
}

/** The title a new chat gets from its first message (Markdown) until a better one is written. */
export function chatTitleFromMessage(markdown: string): string {
  return threadTitleFromText(markdownToPlainLine(markdown)) || NEW_CHAT_TITLE;
}

/** Where a model says which ideas a chat is about. It should have a line of its own, and has not always. */
const TOPICS = /[*_]*topics[*_]*\s*[:：][*_]*/iu;
const TOPICS_LINE = new RegExp(`^[\\s>#•*-]*(?:\\d+[.)]\\s*)?${TOPICS.source}`, 'iu');
/** On the line of the title, for some. “Exam topics: groups” is a title. */
const TOPICS_BEHIND = /(?<=\S+\s+\S+\s+)[*_]*Topics[*_]*\s*[:：][*_]*/u;
/** They write one of these where nothing should stand. */
const NO_TOPIC =
  /^(?:none|nothing|n\s*\/?\s*a|not applicable|no (?:\p{L}+ )?(?:topics?|ideas?)|aucune?(?: \p{L}+)*|rien|sans objet|لا شيء|لا يوجد.*|بدون.*)(?:\s*\(.*\))?$/iu;
const LIST_MARK = /^\s*(?:[-*•]|\d+[.)])\s+/u;
/** One space at most in a row: a model that got stuck can write thousands, which the patterns here are slow on. */
const linesOf = (text: string): string[] =>
  text.split(/\r?\n/).map((line) => line.replace(/\s+/gu, ' '));

/** Without what stands around it. A sign that belongs to it stays: `f'` is not `f`. */
function nameAlone(text: string): string {
  let name = text
    .replace(LIST_MARK, '')
    .trim()
    .replace(/[.。]+$/u, '');
  for (const pair of [
    /^["“”«](.*)["“”»]$/su,
    /^[‘'](.*)[’']$/su,
    /^\((.*)\)$/su,
    /^\*+(.*?)\*+$/su,
  ]) {
    name = pair.exec(name)?.[1]?.trim() ?? name;
  }
  return name.replace(/[.。]+$/u, '').trim();
}

/**
 * The ideas a chat is about, from the line of a model's reply that begins with `Topics:`. Null when
 * there is none, and an empty list when the chat is about no idea.
 */
export function topicsInGeneratedTitle(text: string): string[] | null {
  const lines = linesOf(text);
  const own = lines.findIndex((line) => TOPICS_LINE.test(line));
  const at = own >= 0 ? own : lines.findIndex((line) => TOPICS_BEHIND.test(line));
  if (at < 0) return null;
  const line = lines[at]!;
  const mark = (own >= 0 ? TOPICS : TOPICS_BEHIND).exec(line)!;
  let said = line.slice(mark.index + mark[0].length).trim();
  // The whole line in bold.
  const stars = /^(\*+)[^*]*$/.exec(mark[0])?.[1];
  if (stars && said.endsWith(stars)) said = said.slice(0, -stars.length);
  // A list below it, for some.
  const below = lines.slice(at + 1).filter((line) => LIST_MARK.test(line));
  const parts = said ? said.split(/[;；؛]/u) : below;
  // A name of a few words hardly ever has a comma in it.
  const names = parts.length === 1 && said ? said.split(/[,،，](?![^()]*\))/u) : parts;
  return [...new Set(names.map(nameAlone))]
    .filter(
      (name) =>
        /[\p{L}\p{N}]/u.test(name) &&
        !NO_TOPIC.test(name) &&
        TopicNameSchema.safeParse(name).success,
    )
    .slice(0, MAX_TOPICS_OF_CHAT);
}

/**
 * A model-written chat title, tidied: its first line as plain text, without a `Title:` label,
 * wrapping quotes or a closing full stop, cut at a word boundary. Empty when nothing usable is left.
 */
export function cleanGeneratedTitle(text: string, maxLength = 60): string {
  const lines = linesOf(text);
  const first = lines.find((line) => line.trim() && !TOPICS_LINE.test(line)) ?? '';
  // Both on one line, for some.
  const line = lines.some((one) => TOPICS_LINE.test(one))
    ? first
    : first.replace(new RegExp(`(?:\\s[|–—-]+)*\\s?${TOPICS_BEHIND.source}.*$`, 'su'), '');
  let title = markdownToPlainLine(line)
    .replace(/^(?:title|titre|título|titel)\s*[:：]\s*/iu, '')
    .replace(/^["'“”‘’«»「」]+|["'“”‘’«»「」]+$/gu, '')
    .replace(/[.。]+$/u, '')
    .trim();
  if (title.split(/\s+/u).length > 12) title = '';
  return title ? threadTitleFromText(title, maxLength) : '';
}
