import { z } from 'zod';

/**
 * `@` mentions of project items in chat messages. A mention is written as a Markdown link with
 * the `fairuz-ref:` scheme, e.g. `[Groups](fairuz-ref:note/abc123)`, so the message stays
 * plain Markdown for the model and the renderer while naming the exact item.
 */

/** `plugin_item` is anything a plugin saved, whichever plugin it is. */
export const MENTION_KINDS = ['pdf', 'note', 'artifact', 'plugin_item', 'chat'] as const;
export type MentionKind = (typeof MENTION_KINDS)[number];

export interface MentionRef {
  kind: MentionKind;
  id: string;
}

const MENTION_SCHEME = 'fairuz-ref:';

export function isMentionKind(value: unknown): value is MentionKind {
  return typeof value === 'string' && (MENTION_KINDS as readonly string[]).includes(value);
}

export function mentionHref(ref: MentionRef): string {
  return `${MENTION_SCHEME}${ref.kind}/${encodeURIComponent(ref.id)}`;
}

/** Reads `<scheme><kind>/<id>`, whatever the kind; null for any other link. */
function parseRef(
  href: string | null | undefined,
  scheme: string,
): { kind: string; id: string } | null {
  if (!href || !href.toLowerCase().startsWith(scheme)) return null;
  const rest = href.slice(scheme.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const kind = rest.slice(0, slash).toLowerCase();
  const id = decodeId(rest.slice(slash + 1).trim());
  return id ? { kind, id } : null;
}

function decodeId(raw: string): string {
  // Half of a character could not be encoded again, which would stop whatever draws the link.
  const whole = raw.toWellFormed();
  try {
    return decodeURIComponent(whole);
  } catch {
    // Keep the raw id when it is not valid percent-encoding.
    return whole;
  }
}

/** Reads `fairuz-ref:<kind>/<id>`; anything else (or an unknown kind) is null. */
export function parseMentionHref(href: string | null | undefined): MentionRef | null {
  const ref = parseRef(href, MENTION_SCHEME);
  return ref && isMentionKind(ref.kind) ? { kind: ref.kind, id: ref.id } : null;
}

const CITATION_SCHEME = 'fairuz-resource:';

/**
 * A page citation: `[p. 63](fairuz-resource:<resourceId>#page=81)`. `text` names the passage it means
 * and stands as the link's title, `(fairuz-resource:<resourceId>#page=81 "A list is … of numbers")`,
 * where any language can be read and written as it is. See `citedPassage`.
 */
export function citationLink(
  label: string,
  resourceId: string,
  pageNum: number,
  text?: string | null,
): string {
  const words = text?.replace(/\s+/g, ' ').trim().replace(/["\\]/g, '\\$&');
  const title = words ? ` "${words}"` : '';
  return `[${label}](${CITATION_SCHEME}${encodeURIComponent(resourceId)}#page=${pageNum}${title})`;
}

/**
 * Reads a page citation's link; null for any other link. The page counts PDF pages. Either part is
 * null when the link leaves it out. `text` is there once `citedTextInAddress` has moved it.
 */
export function parseCitationHref(
  href: string | null | undefined,
): { resourceId: string | null; pageNum: number | null; text?: string } | null {
  if (!href || !href.toLowerCase().startsWith(CITATION_SCHEME)) return null;
  const [rawId = '', ...rest] = href.slice(CITATION_SCHEME.length).split('#');
  const resourceId = decodeId(rawId.trim());
  const fragment = rest.join('#');
  const page = Number(/(?:^|&)page=(\d+)(?:&|$)/i.exec(fragment)?.[1]);
  const text = decodeId(/&text=([^&]*)/.exec(fragment)?.[1] ?? '').trim();
  return {
    resourceId: resourceId || null,
    pageNum: Number.isSafeInteger(page) && page > 0 ? page : null,
    ...(text ? { text } : {}),
  };
}

// The link's `]` must be a real one (not `\]` inside an escaped label).
const MENTION_LINK_RE = /(?<!\\)\]\((fairuz-ref:[^)\s]+)\)/gi;
// Code shows Markdown rather than meaning it: fenced blocks, then inline code spans. What is not code
// but could be taken for the start of it is matched outside the `code` group: an escaped character,
// such as a backtick the learner typed, and backticks that nothing closes in their paragraph.
const CODE_RE =
  /(?<code>^ {0,3}(?<fence>`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\k<fence>[`~]*[ \t]*$|(?![\s\S]))|(?<tick>`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?[^`]\k<tick>(?!`))|\\[\s\S]|`+/gm;

/**
 * What goes along with a message and has its place in the sentence, e.g.
 * `Why does [p. 10](fairuz-attachment:capture/crop_1) need this?`. Unlike a mention it is sent
 * with the message, which also records it (`captureIds`, `drawingIds`, `quizRef`, `reports`); a quiz
 * is named by its artifact, and by the question when it is about one (`quiz/art_1#item=q2`). Words
 * of a reply or a note are all in the link, with the reply or the note they are from
 * (`quote/msg_1#text=…`), and where in a reply when the same words come earlier too
 * (`#item=2&text=…`): there is nothing else to record.
 */
export const ATTACHMENT_KINDS = ['capture', 'drawing', 'quiz', 'report', 'quote'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export const AttachmentRefSchema = z.object({
  kind: z.enum(ATTACHMENT_KINDS),
  id: z.string().min(1),
  /**
   * What of it: the question of a quiz, absent when it is about the whole quiz. Of a quote, which of
   * the places with these words it is from, counted from 1, absent for the first.
   */
  itemId: z.string().min(1).optional(),
  /** The words of a quote, as Markdown. */
  text: z.string().min(1).optional(),
});
export type AttachmentRef = z.infer<typeof AttachmentRefSchema>;

const ATTACHMENT_SCHEME = 'fairuz-attachment:';

export function isAttachmentKind(value: unknown): value is AttachmentKind {
  return typeof value === 'string' && (ATTACHMENT_KINDS as readonly string[]).includes(value);
}

/**
 * `encodeURIComponent` leaves parentheses, which would end a Markdown link, and `'`, which could
 * begin its title. It refuses half of a character, which a quote cut to its length can end with.
 */
const encodeId = (id: string) =>
  encodeURIComponent(id.replace(/\p{Surrogate}/gu, '')).replace(
    /['()]/g,
    (c) => `%${c.charCodeAt(0).toString(16)}`,
  );

export function attachmentHref({ kind, id, itemId, text }: AttachmentRef): string {
  const parts = [
    ...(itemId ? [`item=${encodeId(itemId)}`] : []),
    ...(text ? [`text=${encodeId(text)}`] : []),
  ];
  const of = parts.length > 0 ? `#${parts.join('&')}` : '';
  return `${ATTACHMENT_SCHEME}${kind}/${encodeId(id)}${of}`;
}

/** Reads `fairuz-attachment:<kind>/<id>`; anything else (or an unknown kind) is null. */
export function parseAttachmentHref(href: string | null | undefined): AttachmentRef | null {
  const [address = '', of = ''] = (href ?? '').split('#');
  const ref = parseRef(address, ATTACHMENT_SCHEME);
  if (!ref || !isAttachmentKind(ref.kind)) return null;
  const { kind, id } = ref;
  const read = (name: string) => {
    const part = of.split('&').find((each) => each.startsWith(`${name}=`));
    return part ? decodeId(part.slice(name.length + 1)) : '';
  };
  const itemId = kind === 'quiz' || kind === 'quote' ? read('item') : '';
  const text = kind === 'quote' ? read('text') : '';
  // Without its words there is nothing a quote stands for.
  if (kind === 'quote' && !text) return null;
  return { kind, id, ...(itemId ? { itemId } : {}), ...(text ? { text } : {}) };
}

export const sameAttachment = (a: AttachmentRef, b: AttachmentRef) =>
  a.kind === b.kind && a.id === b.id && a.itemId === b.itemId && a.text === b.text;

/** The attachment a message's `quizRef` is. */
export const quizAttachment = (quiz: { artifactId: string; itemId?: string }): AttachmentRef => ({
  kind: 'quiz',
  id: quiz.artifactId,
  itemId: quiz.itemId,
});

/**
 * Whether a link in a message stands for this attachment of it. A quiz link that names no question
 * stands for whatever the message says about that quiz.
 */
export const standsFor = (link: AttachmentRef, attached: AttachmentRef) =>
  sameAttachment(link, attached) ||
  (!link.itemId && link.kind === 'quiz' && attached.kind === 'quiz' && link.id === attached.id);

// The label can hold escaped brackets, or a balanced pair as it is.
const ATTACHMENT_LINK_RE =
  /(?<!\\)\[((?:\\.|[^\\[\]]|\[(?:\\.|[^\\[\]])*\])*)\]\((fairuz-attachment:[^)\s]+)\)/gi;

const ITEM_LINK_RE = new RegExp(
  ATTACHMENT_LINK_RE.source.replace('fairuz-attachment:', 'fairuz-(?:attachment|ref):'),
  'gi',
);

/** Puts something else where the attachments are in a Markdown message. */
export function replaceAttachments(
  markdown: string,
  replace: (ref: AttachmentRef, label: string, link: string) => string,
): string {
  return mapOutsideCode(markdown, (prose) =>
    prose.replace(ATTACHMENT_LINK_RE, (link: string, label: string, href: string) => {
      const ref = parseAttachmentHref(href);
      return ref ? replace(ref, label, link) : link;
    }),
  );
}

/** Distinct attachments placed in a Markdown message, in order of first appearance. */
export function extractAttachmentRefs(markdown: string): AttachmentRef[] {
  const out: AttachmentRef[] = [];
  replaceAttachments(markdown, (ref, _label, link) => {
    if (!out.some((known) => sameAttachment(known, ref))) out.push(ref);
    return link;
  });
  return out;
}

/** The message with each attachment as plain words, for where nothing can be opened. */
export function attachmentsAsLabels(markdown: string): string {
  return replaceAttachments(markdown, (_ref, label) => label);
}

/** The same, with the words it quotes in full: their label only says how they begin. */
export function attachmentsAsWords(markdown: string): string {
  return replaceAttachments(markdown, ({ text }, label) => (text ? `“${text}”` : label));
}

/** The message without its attachments, as when only looking for words. */
export function withoutAttachments(markdown: string): string {
  return replaceAttachments(markdown, () => '').trim();
}

/** What the learner wrote themselves: the message without its attachments and mentions. */
export function withoutItems(markdown: string): string {
  return mapOutsideCode(markdown, (prose) => prose.replace(ITEM_LINK_RE, '')).trim();
}

/** Changes the Markdown around code, and leaves the code as written. */
export function mapOutsideCode(markdown: string, change: (prose: string) => string): string {
  let out = '';
  let cursor = 0;
  for (const code of markdown.matchAll(CODE_RE)) {
    if (!code.groups?.code) continue;
    out += change(markdown.slice(cursor, code.index)) + code[0];
    cursor = code.index + code[0].length;
  }
  return out + change(markdown.slice(cursor));
}

/** Of any language: a model mixes them up, and copies those of a passage as they are. */
export const QUOTE_MARKS = `"'“”„‟‘’‚‛«»‹›「」『』`;
const CODE_OR_CITED_PAGE_RE = new RegExp(
  `${CODE_RE.source}|(?<link>\\]\\(${CITATION_SCHEME}[^\\s()#]*#page=\\d+)`,
  'gim',
);
const BEFORE_WORDS_RE = new RegExp(`[^\\s()${QUOTE_MARKS}]*[ \\t]*(?:\\n[ \\t]*)?`, 'y');
/** A character of the words. They never run into another link, or another paragraph. */
const WORD_CHAR = String.raw`\\[^]|(?!\]\((?:fairuz|https?:)|\n[ \t]*\n)[^\\]`;
const LINK_END = String.raw`[ \t]*(?:\n[ \t]*)?\)`;
/** A link's title as Markdown has it: up to the next quote mark of its kind. */
const TITLE_RE = new RegExp(
  String.raw`(["'])((?:(?!\1)(?:${WORD_CHAR})){0,1000})\1${LINK_END}`,
  'iy',
);
/**
 * In a link that is not right in Markdown, words up to any quote mark, when the first `)` after them
 * follows it. A link ends with a `)`, so what is past this one may be text of the reply.
 */
const OTHER_WORDS_RE = new RegExp(
  `[${QUOTE_MARKS}]((?:(?![()])(?:${WORD_CHAR})){0,1000})[${QUOTE_MARKS}]${LINK_END}`,
  'iy',
);
/** Words that are still being written. They are not shown, so this ends sooner. */
const UNFINISHED_RE = new RegExp(`[${QUOTE_MARKS}](?:${WORD_CHAR}){0,300}\\\\?$`, 'iy');

const matchAt = (pattern: RegExp, text: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};

/**
 * Moves the words of each page citation from the link's title into its address, `#page=81&text=…`.
 * To be done before anything else is read in the Markdown: in the title, a `$`, a `[p. 3]` or a quote
 * mark of the passage would be taken for Markdown. Where there is no telling which words are the
 * passage, the link ends after its page and they stay as text, so that none of the reply gets lost.
 * `isCutOff`, for a reply still being written or an excerpt, leaves out words that end with the text.
 */
export function citedTextInAddress(markdown: string, isCutOff = false): string {
  let out = '';
  let cursor = 0;
  const pages = new RegExp(CODE_OR_CITED_PAGE_RE);
  for (let match = pages.exec(markdown); match; match = pages.exec(markdown)) {
    if (!match.groups?.link) continue;
    const end = pages.lastIndex;
    const link = markdown.slice(cursor, end);
    const quote = end + (matchAt(BEFORE_WORDS_RE, markdown, end)?.[0].length ?? 0);
    const title = matchAt(TITLE_RE, markdown, quote);
    const words = title?.[2] ?? matchAt(OTHER_WORDS_RE, markdown, quote)?.[1];
    if (words !== undefined) {
      out += `${link}&text=${encodeId(words.replace(/\\(\p{P}|\p{S})/gu, '$1'))})`;
      cursor = (title ? TITLE_RE : OTHER_WORDS_RE).lastIndex;
    } else if (isCutOff && (quote === markdown.length || matchAt(UNFINISHED_RE, markdown, quote))) {
      return out + link;
    } else if (quote < markdown.length && markdown[quote] !== ')') {
      out += `${link}) `;
      cursor = quote;
    }
    pages.lastIndex = Math.max(cursor, end);
  }
  return out + markdown.slice(cursor);
}

/** Distinct mentions in a Markdown message, in order of first appearance. */
export function extractMentionRefs(markdown: string, limit = 12): MentionRef[] {
  const out: MentionRef[] = [];
  const seen = new Set<string>();
  mapOutsideCode(markdown, (prose) => {
    for (const match of prose.matchAll(MENTION_LINK_RE)) {
      const ref = parseMentionHref(match[1]);
      if (!ref || out.length >= limit) continue;
      const key = `${ref.kind}/${ref.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(ref);
    }
    return prose;
  });
  return out;
}
