import { z } from 'zod';
import {
  type AttachmentRef,
  attachmentHref,
  citationLink,
  isAttachmentKind,
  isMentionKind,
  mentionHref,
  type MentionRef,
} from './mentions.ts';
import { type PluginItem, type PluginItemType, pluginItemHref } from './plugin-items.ts';

/**
 * Rich project note pages: a first-class project resource whose
 * canonical representation is ProseMirror/Tiptap JSON (`content`), paired with derived Markdown
 * (`markdown`) serialized on save for instant FTS/export/AI reads without a server-side DOM.
 */
export const NOTE_PAGE_TITLE_MAX_CHARS = 160;
export const NOTE_PAGE_EXCERPT_MAX_CHARS = 280;
export const NOTE_PAGE_CONTENT_MAX_CHARS = 10_000_000;
export const NOTE_PAGE_MARKDOWN_MAX_CHARS = 2_000_000;
export const NOTE_ADDITION_CAPTION_MAX_CHARS = 120;
export const NOTE_ADDITION_ERROR_MAX_CHARS = 500;

export const NotePageTitleSchema = z.string().trim().min(1).max(NOTE_PAGE_TITLE_MAX_CHARS);

export const NotePageAnchorSchema = z.object({
  cropId: z.string().min(1),
  resourceId: z.string().min(1),
  pageNum: z.number().int().positive(),
});
export type NotePageAnchor = z.infer<typeof NotePageAnchorSchema>;

export const NotePageSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: NotePageTitleSchema,
  anchor: NotePageAnchorSchema.nullable().default(null),
  excerpt: z.string().default(''),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type NotePage = z.infer<typeof NotePageSchema>;

export function isStandaloneNotePage(page: Pick<NotePage, 'anchor'>): boolean {
  return page.anchor === null;
}

export const NotePageContentSchema = z
  .string()
  .max(NOTE_PAGE_CONTENT_MAX_CHARS, 'This note is too large to save.')
  .refine((raw) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        (parsed as Record<string, unknown>).type === 'doc'
      );
    } catch {
      return false;
    }
  }, 'Note content must be a ProseMirror doc JSON object.');

export const NotePageMarkdownSchema = z
  .string()
  .max(NOTE_PAGE_MARKDOWN_MAX_CHARS, 'This note is too large to save.');

export const CreateNotePageInputSchema = z.object({
  projectId: z.string().min(1),
  title: NotePageTitleSchema.optional(),
  content: NotePageContentSchema.optional(),
  markdown: NotePageMarkdownSchema.optional(),
});
export type CreateNotePageInput = z.infer<typeof CreateNotePageInputSchema>;

export const UpdateNotePageInputSchema = z.object({
  notePageId: z.string().min(1),
  title: NotePageTitleSchema.optional(),
  content: NotePageContentSchema.optional(),
  markdown: NotePageMarkdownSchema.optional(),
  /** False when only the app changed it, such as the picture of a sketch in it. */
  byLearner: z.boolean().default(true),
});
export type UpdateNotePageInput = z.infer<typeof UpdateNotePageInputSchema>;

export const NotePagesListResultSchema = z.object({
  notePages: z.array(NotePageSchema),
});
export type NotePagesListResult = z.infer<typeof NotePagesListResultSchema>;

export const NotePageMutationResultSchema = z.object({
  notePage: NotePageSchema,
});
export type NotePageMutationResult = z.infer<typeof NotePageMutationResultSchema>;

/** `content` is null for a note page that has not been edited yet. */
export const NotePageDetailResultSchema = z.object({
  notePage: NotePageSchema,
  content: z.string().nullable(),
  markdown: z.string(),
});
export type NotePageDetailResult = z.infer<typeof NotePageDetailResultSchema>;

export const NotePagesDeleteResultSchema = z.object({
  notePageId: z.string().min(1),
});
export type NotePagesDeleteResult = z.infer<typeof NotePagesDeleteResultSchema>;

export const EnsureNotePageForCropInputSchema = z.object({
  cropId: z.string().min(1),
  content: NotePageContentSchema.optional(),
  markdown: NotePageMarkdownSchema.optional(),
  /**
   * `content` is of an editor that opened before there was a page. If the tutor has made one since,
   * these words come first there, and what it wrote waits as an addition.
   */
  isBegun: z.boolean().optional(),
});
export type EnsureNotePageForCropInput = z.infer<typeof EnsureNotePageForCropInputSchema>;

export const EnsureNotePageForCropResultSchema = z.object({
  notePage: NotePageSchema,
  created: z.boolean(),
  /** The page has the `content` that was sent, as a new one does. */
  isSaved: z.boolean(),
});
export type EnsureNotePageForCropResult = z.infer<typeof EnsureNotePageForCropResultSchema>;

// --- What the tutor writes in a note that is there ---
//
// The tutor never edits ProseMirror JSON directly. A new note is written at once, as Markdown. One that
// is there can be open, so what it adds to that or changes in it waits as an addition; the open editor
// parses its Markdown into ProseMirror nodes, puts them in as a real undoable transaction, and commits
// content + markdown + addition status atomically.

/** As long as a note can be. */
export const NoteAdditionMarkdownSchema = z
  .string()
  .trim()
  .min(1)
  .max(NOTE_PAGE_MARKDOWN_MAX_CHARS, 'This is too long for a note.');

/** `undone`: it was put in, and the learner took it back. */
export const NoteAdditionStatusSchema = z.enum(['pending', 'applied', 'failed', 'undone']);
export type NoteAdditionStatus = z.infer<typeof NoteAdditionStatusSchema>;

/** What an addition takes the place of, in place of standing at the end. */
export const NotePlaceSchema = z.object({
  /** As the Markdown of the note has it. */
  replaces: z.string().min(1),
  /** Where it goes when that is not there any more: to the end, or nowhere. */
  orAtEnd: z.boolean(),
});
export type NotePlace = z.infer<typeof NotePlaceSchema>;

/** One place where a change took blocks of a note out, put others there, or both. */
export const NoteSwapPlaceSchema = z.object({
  before: z.array(z.unknown()),
  after: z.array(z.unknown()),
  /** The number of the first block, and those on both sides, the nearest first: to find it again. */
  at: z.number().int().nonnegative(),
  left: z.array(z.unknown()),
  right: z.array(z.unknown()),
  /** How often the note says the same as `before` in other places. */
  elsewhere: z.number().int().nonnegative(),
});
export type NoteSwapPlace = z.infer<typeof NoteSwapPlaceSchema>;

/** What a change can be undone with. */
export const NoteSwapSchema = z.object({
  places: z.array(NoteSwapPlaceSchema),
  /** All of the note from before, with the first change of a reply. */
  note: z.array(z.unknown()).nullable(),
  /** What tells the note from before and the one from after from any other. */
  was: z.string(),
  is: z.string(),
});
export type NoteSwap = z.infer<typeof NoteSwapSchema>;

/** How many places one call can change. */
export const NOTE_CHANGES_MAX = 20;

export const NoteAdditionSchema = z.object({
  id: z.string().min(1),
  notePageId: z.string().min(1),
  projectId: z.string().min(1),
  threadId: z.string().min(1).nullable(),
  /** Short caption for the notice ("The tutor added …"), if the tutor gave one. */
  caption: z.string().nullable(),
  /** Empty when it only takes something out. */
  markdown: z.string().max(NOTE_PAGE_MARKDOWN_MAX_CHARS),
  place: NotePlaceSchema.nullable().default(null),
  /** While the change can be undone. */
  swap: NoteSwapSchema.nullable().default(null),
  /** The reply that wrote it. */
  turnId: z.string().min(1).nullable().default(null),
  /** The learner's message which that reply answers. Another one can answer it again. */
  messageId: z.string().min(1).nullable().default(null),
  status: NoteAdditionStatusSchema,
  error: z.string().nullable(),
  createdAt: z.string().min(1),
  resolvedAt: z.string().nullable(),
});
export type NoteAddition = z.infer<typeof NoteAdditionSchema>;

export const NoteAdditionsResultSchema = z.object({
  additions: z.array(NoteAdditionSchema),
});
export type NoteAdditionsResult = z.infer<typeof NoteAdditionsResultSchema>;

export const ApplyNoteAdditionsInputSchema = z.object({
  notePageId: z.string().min(1),
  content: NotePageContentSchema.optional(),
  markdown: NotePageMarkdownSchema.optional(),
  /** `content` also has something of the learner's that was not saved yet. */
  byLearner: z.boolean().default(false),
  applied: z.array(z.string().min(1)).max(100).default([]),
  failed: z
    .array(
      z.object({
        id: z.string().min(1),
        error: z.string().max(NOTE_ADDITION_ERROR_MAX_CHARS),
      }),
    )
    .max(100)
    .default([]),
  /** Of those applied, what the ones changed that were not put at the end. */
  swaps: z
    .array(z.object({ id: z.string().min(1), swap: NoteSwapSchema }))
    .max(100)
    .default([]),
});
export type ApplyNoteAdditionsInput = z.input<typeof ApplyNoteAdditionsInputSchema>;

export const ApplyNoteAdditionsResultSchema = z.object({
  notePage: NotePageSchema,
  additions: z.array(NoteAdditionSchema),
});
export type ApplyNoteAdditionsResult = z.infer<typeof ApplyNoteAdditionsResultSchema>;

/**
 * What came of changes of the tutor. `kept`: they stay, and can't be undone any more. `undone`: the
 * learner took them back, with Undo or with Ctrl+Z. `there`: they are in the note again, as with redo.
 */
export const SettleNoteChangesInputSchema = z.object({
  notePageId: z.string().min(1),
  ids: z.array(z.string().min(1)).min(1).max(100),
  to: z.enum(['kept', 'undone', 'there']),
});
export type SettleNoteChangesInput = z.infer<typeof SettleNoteChangesInputSchema>;

export const SettleNoteChangesResultSchema = z.object({ notePageId: z.string().min(1) });

/**
 * The note as it was before the tutor changed it, once for each time. It is there for a week,
 * whatever was undone, kept or written since.
 */
export const NoteBeforeSchema = z.object({
  id: z.string().min(1),
  /** When it was changed. */
  at: z.string().min(1),
  /** What the tutor changed then, in its own words. */
  caption: z.string().nullable(),
});
export type NoteBefore = z.infer<typeof NoteBeforeSchema>;
/** The newest first. */
export const NotesBeforeResultSchema = z.object({ versions: z.array(NoteBeforeSchema) });

export const NoteBeforeTextResultSchema = z.object({
  content: NotePageContentSchema,
  markdown: z.string(),
});
export type NoteBeforeText = z.infer<typeof NoteBeforeTextResultSchema>;

/**
 * What is written in more than one way: any space or line break, a sign with a backslash or without,
 * and an item with its picture or without.
 */
const WRITTEN_VARIOUSLY =
  /(?:\\\n)?\s+|\\\n|\\([!-/:-@[-`{-~])|\[!\[([^\]]*)\]\(fairuz-drawing:[\w-]+\)\]\((fairuz-item:[^)\s]+)\)/g;

/** The text with one way for each of those, and where each character of it comes from. */
function folded(text: string) {
  const from: number[] = [];
  const to: number[] = [];
  let out = '';
  let done = 0;
  const copy = (until: number) => {
    for (; done < until; done++) {
      out += text[done];
      from.push(done);
      to.push(done + 1);
    }
  };
  for (const match of text.matchAll(WRITTEN_VARIOUSLY)) {
    copy(match.index);
    done = match.index + match[0].length;
    const [, sign, words, address] = match;
    const one = address === undefined ? (sign ?? ' ') : `[${words}](${address})`;
    out += one;
    for (let i = 0; i < one.length; i++) {
      from.push(match.index);
      to.push(done);
    }
  }
  copy(text.length);
  return { text: out, from, to };
}

/**
 * Where a passage stands in the Markdown of a note. A model copies words well, but not each space and
 * backslash, and a sketch can have another picture by now: when it is not there to the letter, that
 * does not count.
 */
export function placesInNote(text: string, passage: string): { at: number; length: number }[] {
  const placesOf = (wanted: string, inText: string) => {
    const places: number[] = [];
    if (!wanted) return places;
    for (
      let at = inText.indexOf(wanted);
      at >= 0;
      at = inText.indexOf(wanted, at + wanted.length)
    ) {
      places.push(at);
    }
    return places;
  };
  const wanted = passage.trim();
  const exact = placesOf(wanted, text);
  if (exact.length > 0) return exact.map((at) => ({ at, length: wanted.length }));
  const { text: alike, from, to } = folded(text);
  const loose = folded(wanted).text;
  return placesOf(loose, alike).map((i) => ({
    at: from[i]!,
    length: to[i + loose.length - 1]! - from[i]!,
  }));
}

/** The Markdown with something else in that place, and no gap where it was only taken out. */
export function replaceInNote(
  text: string,
  { at, length }: { at: number; length: number },
  markdown: string,
): string {
  const before = text.slice(0, at);
  const after = text.slice(at + length);
  const isGap = markdown.trim() === '' && /(?:^|\s)$/.test(before) && /^\s/.test(after);
  return before + (markdown.trim() === '' ? '' : markdown) + (isGap ? after.slice(1) : after);
}

/** A link of Fairuz's own: to a page, a picture, or a sketch, which can have its picture in it. */
const OWN_LINKS =
  /!?\[(?:!\[[^\]\n]*\]\([^)\s]*\)|\\.|[^\]\\\n])*\]\((fairuz-[^)\s]+)(?:\s[^)\n]*)?\)/g;
const ownLinks = (markdown: string) =>
  [...markdown.matchAll(OWN_LINKS)].map(({ 0: link, 1: to, index }) => {
    return { at: index, end: index + link.length, to };
  });

/** Whether a passage ends in the middle of such a link, which is broken with this in its place. */
export function cutsLink(
  text: string,
  place: { at: number; length: number },
  markdown: string,
): boolean {
  const end = place.at + place.length;
  const cut = ownLinks(text).filter((link) => {
    const isApart = link.end <= place.at || end <= link.at;
    return !isApart && !(place.at <= link.at && link.end <= end);
  });
  if (cut.length === 0) return false;
  const left = new Set(ownLinks(replaceInNote(text, place, markdown)).map(({ to }) => to));
  return cut.some(({ to }) => !left.has(to));
}

// --- Pure zero-dependency ProseMirror JSON -> Markdown serializer ---

interface PmMark {
  type?: unknown;
  attrs?: Record<string, unknown>;
}

interface PmNode {
  type?: unknown;
  text?: unknown;
  attrs?: Record<string, unknown>;
  content?: unknown;
  marks?: unknown;
}

function asNode(value: unknown): PmNode | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as PmNode) : null;
}

function childNodes(node: PmNode): PmNode[] {
  if (!Array.isArray(node.content)) return [];
  const out: PmNode[] = [];
  for (const item of node.content) {
    const child = asNode(item);
    if (child) out.push(child);
  }
  return out;
}

function attrStr(node: PmNode, key: string): string {
  const value = node.attrs?.[key];
  return typeof value === 'string' ? value : '';
}

function attrNum(node: PmNode, key: string): number | null {
  const value = node.attrs?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function attrBool(node: PmNode, key: string): boolean {
  return node.attrs?.[key] === true;
}

function isSafeMarkdownLink(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

function wrapInlineCode(text: string): string {
  const matches = text.match(/`+/g);
  const maxLen = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  const fence = '`'.repeat(maxLen + 1);
  const pad =
    text.startsWith('`') ||
    text.endsWith('`') ||
    (text.startsWith(' ') && text.endsWith(' ') && text.trim().length > 0);
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function chooseCodeFence(source: string): string {
  const matches = source.match(/`{3,}/g);
  const maxLen = matches ? Math.max(...matches.map((m) => m.length)) : 2;
  return '`'.repeat(maxLen + 1);
}

function prefixLines(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line) => (line.length > 0 ? `${prefix}${line}` : prefix.trimEnd()))
    .join('\n');
}

interface InlineContext {
  /** True in headings and table cells, where newlines are not allowed. */
  singleLine: boolean;
}

const DEFAULT_INLINE_CONTEXT: InlineContext = { singleLine: false };
const SINGLE_LINE_INLINE_CONTEXT: InlineContext = { singleLine: true };

type MarkKind = 'link' | 'highlight' | 'strike' | 'bold' | 'italic';

interface NormalizedMark {
  key: string;
  open: string;
  close: string;
  priority: number;
}

const MARK_PRIORITY: Record<MarkKind, number> = {
  link: 0,
  highlight: 1,
  strike: 2,
  bold: 3,
  italic: 4,
};

function normalizeMarks(marksRaw: unknown): { hasCode: boolean; marks: NormalizedMark[] } {
  if (!Array.isArray(marksRaw) || marksRaw.length === 0) {
    return { hasCode: false, marks: [] };
  }
  let hasCode = false;
  const seen = new Set<string>();
  const marks: NormalizedMark[] = [];

  for (const raw of marksRaw) {
    if (!raw || typeof raw !== 'object') continue;
    const mark = raw as PmMark;
    let normalized: NormalizedMark | null = null;
    switch (mark.type) {
      case 'code':
        hasCode = true;
        break;
      case 'bold':
      case 'strong':
        normalized = { key: 'bold', open: '**', close: '**', priority: MARK_PRIORITY.bold };
        break;
      case 'italic':
      case 'em':
        normalized = { key: 'italic', open: '*', close: '*', priority: MARK_PRIORITY.italic };
        break;
      case 'strike':
        normalized = { key: 'strike', open: '~~', close: '~~', priority: MARK_PRIORITY.strike };
        break;
      case 'highlight':
        normalized = {
          key: 'highlight',
          open: '==',
          close: '==',
          priority: MARK_PRIORITY.highlight,
        };
        break;
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href.trim() : '';
        if (isSafeMarkdownLink(href)) {
          normalized = {
            key: `link:${href}`,
            open: '[',
            close: `](${href})`,
            priority: MARK_PRIORITY.link,
          };
        }
        break;
      }
      default:
        break;
    }
    if (normalized && !seen.has(normalized.key)) {
      seen.add(normalized.key);
      marks.push(normalized);
    }
  }
  return { hasCode, marks };
}

function escapeLineStart(line: string): string {
  let s = line;
  s = s.replace(/^(\s*)(#{1,6})(?=\s|$)/, '$1\\$2');
  s = s.replace(/^(\s*)>/, '$1\\>');
  s = s.replace(/^(\s*)-(?=\s|$|-)/, '$1\\-');
  s = s.replace(/^(\s*)\+(?=\s|$)/, '$1\\+');
  s = s.replace(/^(\s*)=\s*$/, '$1\\=');
  s = s.replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2');
  return s;
}

/** Where the brackets are that have no other half. */
function halfBrackets(text: string): Set<number> {
  const halves = new Set<number>();
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '[') open.push(i);
    else if (text[i] === ']' && open.pop() === undefined) halves.add(i);
  }
  for (const i of open) halves.add(i);
  return halves;
}

/**
 * Brackets never get escaped as a `\[…\]` pair, which would read as LaTeX display math. In plain
 * text escaping `[` alone stops links and `[p. N]` citations. Link text may hold pairs of brackets
 * as they are (CommonMark), so only halves are escaped: no `]` without a `[` comes after a `[`
 * without a `]`.
 */
function escapeBrackets(text: string, inLinkText: boolean): string {
  if (!inLinkText) return text.replace(/\[/g, '\\[');
  const halves = halfBrackets(text);
  return text.replace(/[[\]]/g, (sign, at: number) => (halves.has(at) ? `\\${sign}` : sign));
}

function escapeMarkdownText(text: string, atLineStart: boolean, inLinkText = false): string {
  // Always escape inline Markdown and custom note syntax characters
  // (including single `~`, which GFM/marked parses as strikethrough).
  let out = escapeBrackets(text.replace(/\\|\*|_|`|\$|~/g, '\\$&'), inLinkText);
  // Escape runs of 2+ `=` so literal `==text==` cannot become a highlight.
  out = out.replace(/={2,}/g, (match) => '\\='.repeat(match.length));
  if (out.includes('\n')) {
    out = out
      .split('\n')
      .map((line, idx) => (idx === 0 && !atLineStart ? line : escapeLineStart(line)))
      .join('\n');
  } else if (atLineStart) {
    out = escapeLineStart(out);
  }
  return out;
}

/** Words as they can stand between the brackets of a link. */
export const linkWords = (text: string): string => escapeMarkdownText(text, false, true);

/** The same for a name that is plain text but for its formulas in TeX. */
export function namedWithFormulas(name: string): string {
  const formulas: string[] = [];
  const words = name.replace(/\$(?!\s)(?:\\.|[^$\\\n])+?(?<!\s)\$(?!\d)/g, (formula) => {
    formulas.push(formula);
    // From the private use area, so no name holds it.
    return '\uE000';
  });
  return linkWords(words).replace(/\uE000/g, () => formulas.shift() ?? '');
}

/** An attachment where it stands in a message, as Markdown. */
export function attachmentLink(ref: AttachmentRef, label: string): string {
  return `[${linkWords(label.trim() || 'item')}](${attachmentHref(ref)})`;
}

/** An `@` mention of an item of the project, as Markdown. */
export function mentionLink(ref: MentionRef, label: string): string {
  return `[${linkWords(label.trim() || 'item')}](${mentionHref(ref)})`;
}

interface TextPiece {
  text: string;
  isCode: boolean;
  isWs: boolean;
  marks: NormalizedMark[];
}

function splitTextIntoPieces(text: string, hasCode: boolean, marks: NormalizedMark[]): TextPiece[] {
  if (text.length === 0) return [];
  if (hasCode) {
    return [{ text, isCode: true, isWs: false, marks }];
  }
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!match) return [];
  const leading = match[1] ?? '';
  const core = match[2] ?? '';
  const trailing = match[3] ?? '';
  if (core.length === 0) {
    return [{ text, isCode: false, isWs: true, marks }];
  }
  const out: TextPiece[] = [];
  if (leading.length > 0) out.push({ text: leading, isCode: false, isWs: true, marks });
  out.push({ text: core, isCode: false, isWs: false, marks });
  if (trailing.length > 0) out.push({ text: trailing, isCode: false, isWs: true, marks });
  return out;
}

function trimWhitespaceMarks(pieces: TextPiece[]): void {
  // Keep a mark on a whitespace-only piece only when it spans non-whitespace content on both sides.
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    if (!piece || !piece.isWs || piece.marks.length === 0) continue;
    piece.marks = piece.marks.filter((mark) => {
      let hasBefore = false;
      for (let l = i - 1; l >= 0; l--) {
        const left = pieces[l];
        if (!left || !left.marks.some((m) => m.key === mark.key)) break;
        if (!left.isWs) {
          hasBefore = true;
          break;
        }
      }
      if (!hasBefore) return false;
      for (let r = i + 1; r < pieces.length; r++) {
        const right = pieces[r];
        if (!right || !right.marks.some((m) => m.key === mark.key)) break;
        if (!right.isWs) return true;
      }
      return false;
    });
  }
}

function markRunEnd(pieces: TextPiece[], startIdx: number, key: string): number {
  let end = startIdx;
  while (end + 1 < pieces.length && pieces[end + 1]?.marks.some((m) => m.key === key)) {
    end++;
  }
  return end;
}

function flushTextRun(
  pieces: TextPiece[],
  startAtLineStart: boolean,
): { text: string; atLineStart: boolean } {
  if (pieces.length === 0) return { text: '', atLineStart: startAtLineStart };
  trimWhitespaceMarks(pieces);

  const stack: NormalizedMark[] = [];
  let out = '';
  let atLineStart = startAtLineStart;

  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    const activeKeys = new Set(piece.marks.map((m) => m.key));

    let keepCount = stack.length;
    for (let s = 0; s < stack.length; s++) {
      if (!activeKeys.has(stack[s]!.key)) {
        keepCount = s;
        break;
      }
    }
    while (stack.length > keepCount) {
      out += stack.pop()!.close;
    }

    const openKeys = new Set(stack.map((m) => m.key));
    const toOpen = piece.marks
      .filter((m) => !openKeys.has(m.key))
      .sort((a, b) => {
        const endDiff = markRunEnd(pieces, i, b.key) - markRunEnd(pieces, i, a.key);
        if (endDiff !== 0) return endDiff;
        return a.priority - b.priority;
      });
    for (const mark of toOpen) {
      out += mark.open;
      stack.push(mark);
    }

    if (piece.isCode) {
      out += wrapInlineCode(piece.text);
      atLineStart = false;
    } else {
      const inLinkText = stack.some((m) => m.open === '[');
      const escaped = escapeMarkdownText(piece.text, atLineStart, inLinkText);
      out += escaped;
      if (escaped.includes('\n')) {
        const lastLine = escaped.slice(escaped.lastIndexOf('\n') + 1);
        atLineStart = lastLine.trim().length === 0;
      } else if (piece.text.trim().length > 0) {
        atLineStart = false;
      }
    }
  }

  while (stack.length > 0) {
    out += stack.pop()!.close;
  }

  return { text: out, atLineStart };
}

function serializeInlineChildren(
  nodes: PmNode[],
  context: InlineContext = DEFAULT_INLINE_CONTEXT,
  initialAtLineStart = !context.singleLine,
): string {
  let out = '';
  let atLineStart = initialAtLineStart;
  let textRun: TextPiece[] = [];

  const flush = () => {
    if (textRun.length === 0) return;
    const flushed = flushTextRun(textRun, atLineStart);
    out += flushed.text;
    atLineStart = flushed.atLineStart;
    textRun = [];
  };

  for (const child of nodes) {
    switch (child.type) {
      case 'text': {
        const text = typeof child.text === 'string' ? child.text : '';
        const { hasCode, marks } = normalizeMarks(child.marks);
        textRun.push(...splitTextIntoPieces(text, hasCode, marks));
        break;
      }
      case 'hardBreak': {
        flush();
        if (context.singleLine) {
          out += ' ';
        } else {
          out += '\\\n';
          atLineStart = true;
        }
        break;
      }
      case 'inlineMath': {
        flush();
        const latex = attrStr(child, 'latex').trim();
        if (latex) {
          out += `$${latex}$`;
          atLineStart = false;
        }
        break;
      }
      case 'pdfCitation': {
        flush();
        const resourceId = attrStr(child, 'resourceId').trim();
        const pageNum = attrNum(child, 'pageNum');
        const label = attrStr(child, 'label').trim();
        if (resourceId && pageNum !== null) {
          const text = namedWithFormulas(label || `p. ${pageNum}`);
          out += citationLink(text, resourceId, pageNum, attrStr(child, 'passage'));
          atLineStart = false;
        } else if (pageNum !== null) {
          out += `[p. ${pageNum}]`;
          atLineStart = false;
        } else if (label) {
          out += `[${label.replace(/[[\]]/g, '')}]`;
          atLineStart = false;
        }
        break;
      }
      case 'resourceMention': {
        flush();
        const kind = attrStr(child, 'kind').trim();
        const id = attrStr(child, 'id').trim();
        const label = attrStr(child, 'label').trim() || 'item';
        if (isMentionKind(kind) && id) {
          out += `[${escapeMarkdownText(label, false, true)}](${mentionHref({ kind, id })})`;
        } else {
          out += escapeMarkdownText(label, false);
        }
        atLineStart = false;
        break;
      }
      case 'attachment': {
        flush();
        const kind = attrStr(child, 'kind').trim();
        const id = attrStr(child, 'id').trim();
        const itemId = attrStr(child, 'itemId').trim() || undefined;
        const text = attrStr(child, 'text') || undefined;
        const label = attrStr(child, 'label');
        out +=
          isAttachmentKind(kind) && id
            ? attachmentLink({ kind, id, itemId, text }, label)
            : escapeMarkdownText(label, false);
        atLineStart = false;
        break;
      }
      default: {
        flush();
        const nested = serializeInlineChildren(childNodes(child), context, atLineStart);
        if (nested) {
          out += nested;
          if (nested.includes('\n')) {
            const lastLine = nested.slice(nested.lastIndexOf('\n') + 1);
            atLineStart = lastLine.trim().length === 0;
          } else if (nested.trim().length > 0) {
            atLineStart = false;
          }
        }
        break;
      }
    }
  }
  flush();
  return out;
}

/**
 * What stands under the text of an item goes in by the width of its marker, but under a box by that
 * of its dash: with more it would be read as the same line.
 */
function serializeListItem(item: PmNode, marker: string, indent: string): string {
  const children = childNodes(item);
  if (children.length === 0) return `${indent}${marker}`;
  const blocks = serializeEach(children).flatMap((text, i) =>
    text ? [{ text, isParagraph: children[i]!.type === 'paragraph' }] : [],
  );
  if (blocks.length === 0) return `${indent}${marker}`;
  const width = marker.startsWith('- [') || marker.startsWith('* [') ? 2 : marker.length;
  const continuation = `${indent}${' '.repeat(width)}`;
  const [first, ...rest] = blocks;
  const firstLines = first!.text
    .split('\n')
    .map((line, idx) => (idx === 0 ? `${indent}${marker}${line}` : `${continuation}${line}`));
  // Only what stands right under the text, such as a list, needs no empty line to be read as its own.
  const restLines = rest.map(({ text, isParagraph }, i) => {
    return `${i > 0 || isParagraph ? '\n\n' : '\n'}${prefixLines(text, continuation)}`;
  });
  return `${firstLines.join('\n')}${restLines.join('')}`;
}

function serializeTableCell(cell: PmNode): string {
  const blocks = childNodes(cell)
    .map((c) => serializeBlock(c, SINGLE_LINE_INLINE_CONTEXT))
    .filter((s) => s.length > 0);
  return blocks.join(' ').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function serializeTable(node: PmNode): string {
  const rows = childNodes(node).filter((r) => r.type === 'tableRow');
  if (rows.length === 0) return '';
  const matrix = rows.map((row) =>
    childNodes(row)
      .filter((c) => c.type === 'tableHeader' || c.type === 'tableCell')
      .map(serializeTableCell),
  );
  const colCount = Math.max(0, ...matrix.map((r) => r.length));
  if (colCount === 0) return '';
  const padRow = (cells: string[]) => {
    const padded = [...cells];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  };
  const header = padRow(matrix[0] ?? []);
  const separator = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = matrix.slice(1).map(padRow);
  return [header, separator, ...body].join('\n');
}

const CALLOUT_LABELS: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  warning: 'Warning',
};

/** The signs of a list. Of two that stand one after the other the second has the others, or they are one. */
const LIST_SIGNS = [
  { dash: '-', dot: '.' },
  { dash: '*', dot: ')' },
] as const;
const isBulleted = ({ type }: PmNode) => type === 'bulletList' || type === 'taskList';

function serializeBlock(
  node: PmNode,
  context: InlineContext = DEFAULT_INLINE_CONTEXT,
  signs: (typeof LIST_SIGNS)[number] = LIST_SIGNS[0],
): string {
  switch (node.type) {
    case 'paragraph':
      return serializeInlineChildren(childNodes(node), context);
    case 'heading': {
      const rawLevel = attrNum(node, 'level') ?? 1;
      const level = Math.min(6, Math.max(1, Math.round(rawLevel)));
      const text = serializeInlineChildren(childNodes(node), SINGLE_LINE_INLINE_CONTEXT);
      return `${'#'.repeat(level)} ${text}`;
    }
    case 'bulletList':
      return childNodes(node)
        .filter((c) => c.type === 'listItem')
        .map((item) => serializeListItem(item, `${signs.dash} `, ''))
        .join('\n');
    case 'orderedList': {
      const start = Math.max(1, Math.round(attrNum(node, 'start') ?? 1));
      return childNodes(node)
        .filter((c) => c.type === 'listItem')
        .map((item, idx) => serializeListItem(item, `${start + idx}${signs.dot} `, ''))
        .join('\n');
    }
    case 'taskList':
      return childNodes(node)
        .filter((c) => c.type === 'taskItem')
        .map((item) =>
          serializeListItem(item, `${signs.dash} [${attrBool(item, 'checked') ? 'x' : ' '}] `, ''),
        )
        .join('\n');
    case 'blockquote': {
      const inner = serializeBlocks(childNodes(node));
      return inner ? prefixLines(inner, '> ') : '>';
    }
    case 'callout': {
      const tone = attrStr(node, 'tone') || 'note';
      const label = CALLOUT_LABELS[tone] ?? 'Note';
      const inner = serializeBlocks(childNodes(node));
      const body = inner ? `**${label}:**\n${inner}` : `**${label}:**`;
      return prefixLines(body, '> ');
    }
    case 'codeBlock': {
      const lang = attrStr(node, 'language').trim();
      const text = childNodes(node)
        .map((c) => (typeof c.text === 'string' ? c.text : ''))
        .join('');
      const fence = chooseCodeFence(text);
      return `${fence}${lang}\n${text}\n${fence}`;
    }
    case 'mermaidBlock': {
      const source = attrStr(node, 'source').trimEnd();
      const fence = chooseCodeFence(source);
      return `${fence}mermaid\n${source}\n${fence}`;
    }
    case 'blockMath': {
      const latex = attrStr(node, 'latex').trim();
      return `$$\n${latex}\n$$`;
    }
    case 'horizontalRule':
      return '---';
    case 'table':
      return serializeTable(node);
    case 'noteImage': {
      const drawingId = attrStr(node, 'drawingId').trim();
      const cropId = attrStr(node, 'cropId').trim();
      const alt = (attrStr(node, 'alt') || attrStr(node, 'caption') || 'image').replace(
        /[[\]]/g,
        '',
      );
      const caption = attrStr(node, 'caption').trim();
      const pageNum = attrNum(node, 'pageNum');
      // Only in the answer to a question, see `answer-text.ts`.
      const sketchId = attrStr(node, 'sketchId').trim();
      const uri =
        drawingId || sketchId
          ? `fairuz-drawing:${drawingId}${sketchId ? `#${sketchId}` : ''}`
          : cropId
            ? `fairuz-crop:${cropId}`
            : '';
      const imgLine = uri ? `![${alt}](${uri})` : `[image: ${alt}]`;
      const meta: string[] = [];
      if (caption && caption !== alt) meta.push(caption);
      if (pageNum !== null) meta.push(`[p. ${pageNum}]`);
      return meta.length > 0 ? `${imgLine}\n${meta.join(' ')}` : imgLine;
    }
    case 'pluginItem': {
      // Never what the item holds: Markdown carries its picture and a link to it.
      const { pluginId, kind, itemId, drawingId, title, caption } = pluginItemAttrs(node);
      if (!itemId) return '';
      const alt = plainLabel(caption) || plainLabel(title) || kind;
      const label = drawingId ? `![${alt}](fairuz-drawing:${drawingId})` : alt;
      const line = `[${label}](${pluginItemHref({ pluginId, kind, id: itemId })})`;
      return caption && caption !== alt ? `${line}\n${caption}` : line;
    }
    case 'doc':
      return serializeBlocks(childNodes(node));
    default: {
      const children = childNodes(node);
      if (children.length > 0) return serializeBlocks(children);
      return typeof node.text === 'string' ? node.text : '';
    }
  }
}

/** Each block as it stands beside the others. */
function serializeEach(nodes: PmNode[]): string[] {
  /** The last one that says anything, when it is a list: whether with other signs than most. */
  let last: { node: PmNode; isOther: boolean } | null = null;
  return nodes.map((node) => {
    const isSameKind =
      last !== null &&
      (isBulleted(last.node)
        ? isBulleted(node)
        : last.node.type === 'orderedList' && node.type === 'orderedList');
    const isOther = isSameKind && !last!.isOther;
    const serialized = serializeBlock(node, DEFAULT_INLINE_CONTEXT, LIST_SIGNS[isOther ? 1 : 0]);
    if (serialized.trim().length === 0) return '';
    last = { node, isOther };
    return serialized;
  });
}

const serializeBlocks = (nodes: PmNode[]): string =>
  serializeEach(nodes).filter(Boolean).join('\n\n');

/** The Markdown of a document block by block. A blank line stands between those that say anything. */
export const serializeEachBlock = (doc: unknown): string[] =>
  serializeEach(childNodes(asNode(doc) ?? {})).map((block) => block.trim());

export function serializeProseMirrorToMarkdown(doc: unknown): string {
  const root = asNode(doc);
  if (!root) return '';
  return serializeBlock(root).trim();
}

export function serializeNoteContentJsonToMarkdown(raw: string | null): string {
  if (!raw) return '';
  try {
    return serializeProseMirrorToMarkdown(JSON.parse(raw) as unknown);
  } catch {
    return '';
  }
}

/** An item of a plugin, where it is shown in a note. */
export interface NoteItemRef extends PluginItemType {
  itemId: string;
  drawingId: string | null;
  /** What its plugin calls one without a caption, such as "Sketch". Empty when nobody said. */
  title: string;
  caption: string;
}

const plainLabel = (text: string) => text.replace(/[[\]]/g, '').trim();

function pluginItemAttrs(node: PmNode): NoteItemRef {
  const attr = (name: string) => attrStr(node, name).trim();
  return {
    pluginId: attr('pluginId'),
    kind: attr('kind'),
    itemId: attr('itemId'),
    drawingId: attr('drawingId') || null,
    title: attr('title'),
    caption: attr('caption'),
  };
}

export type NoteImageRef =
  | { kind: 'drawing'; drawingId: string; label: string; pageNum: number | null }
  | { kind: 'crop'; cropId: string; label: string; pageNum: number | null };

/** Walks a ProseMirror doc JSON tree and collects the items of plugins in it. */
export function collectNoteItemRefs(doc: unknown): NoteItemRef[] {
  const refs: NoteItemRef[] = [];
  const visit = (value: unknown) => {
    const node = asNode(value);
    if (!node) return;
    if (node.type === 'pluginItem') {
      const ref = pluginItemAttrs(node);
      if (ref.itemId) refs.push(ref);
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) visit(child);
    }
  };
  visit(doc);
  return refs;
}

/** Walks a ProseMirror doc JSON tree and collects every `noteImage` (drawing or PDF crop). */
export function collectNoteImageRefs(doc: unknown): NoteImageRef[] {
  const refs: NoteImageRef[] = [];
  const visit = (value: unknown) => {
    const node = asNode(value);
    if (!node) return;
    if (node.type === 'noteImage') {
      const drawingId = attrStr(node, 'drawingId').trim();
      const cropId = attrStr(node, 'cropId').trim();
      const label = attrStr(node, 'caption').trim() || attrStr(node, 'alt').trim() || 'Image';
      const pageNum = attrNum(node, 'pageNum');
      if (drawingId) {
        refs.push({ kind: 'drawing', drawingId, label, pageNum });
      } else if (cropId) {
        refs.push({ kind: 'crop', cropId, label, pageNum });
      }
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) visit(child);
    }
  };
  visit(doc);
  return refs;
}

const MARKDOWN_MEDIA_RE = /!\[([^\]]*)\]\((fairuz-(?:drawing|crop):([^)#\s]+))[^)\s]*\)/g;

/**
 * Extracts `![alt](fairuz-drawing:<id>)` and `![alt](fairuz-crop:<id>)` references from plain
 * Markdown (used as a fallback when a note page has no ProseMirror `content_json`).
 */
export function collectMarkdownMediaRefs(markdown: string): NoteImageRef[] {
  if (!markdown.includes('fairuz-drawing:') && !markdown.includes('fairuz-crop:')) return [];
  const refs: NoteImageRef[] = [];
  for (const match of markdown.matchAll(MARKDOWN_MEDIA_RE)) {
    const alt = (match[1] ?? '').trim();
    const uri = match[2] ?? '';
    const id = (match[3] ?? '').trim();
    if (!id) continue;
    if (uri.startsWith('fairuz-drawing:')) {
      refs.push({ kind: 'drawing', drawingId: id, label: alt || 'Image', pageNum: null });
    } else if (uri.startsWith('fairuz-crop:')) {
      refs.push({ kind: 'crop', cropId: id, label: alt || 'Crop', pageNum: null });
    }
  }
  return refs;
}

/** Collects the items in a raw `content_json` string (returns `[]` on null/invalid). */
export function collectNoteItemRefsFromJson(raw: string | null): NoteItemRef[] {
  if (!raw || !raw.includes('"pluginItem"')) return [];
  try {
    return collectNoteItemRefs(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

/**
 * The picture to show of an item in a note: its own, also when that is none because nothing is in
 * it. The note's copy is for an item that is gone, or whose first picture is still to be made.
 */
export const pictureInNote = (
  item: Pick<PluginItem, 'imageDrawingId' | 'imageStale'> | null | undefined,
  inNote: string | null,
): string | null => item?.imageDrawingId ?? (item && !item.imageStale ? null : inNote);

/**
 * A copy of a ProseMirror doc that shows the picture that each item has now. Items for which
 * `isOnlyPicture` holds are plain pictures in it.
 */
export function withItemPictures(
  doc: unknown,
  itemsById: ReadonlyMap<string, Pick<PluginItem, 'imageDrawingId' | 'imageStale'>>,
  isOnlyPicture: (item: NoteItemRef) => boolean = () => false,
): unknown {
  const rewrite = (value: unknown): unknown => {
    const node = asNode(value);
    if (!node) return value;
    if (node.type === 'pluginItem') {
      const item = pluginItemAttrs(node);
      const { title, caption } = item;
      const latest = pictureInNote(itemsById.get(item.itemId), item.drawingId);
      if (isOnlyPicture(item)) {
        return {
          type: 'noteImage',
          attrs: { drawingId: latest, alt: caption || title, caption },
        };
      }
      if (item.drawingId === latest) return value;
      return { ...node, attrs: { ...node.attrs, drawingId: latest } };
    }
    if (!Array.isArray(node.content)) return value;
    let changed = false;
    const nextContent = node.content.map((child) => {
      const updated = rewrite(child);
      if (updated !== child) changed = true;
      return updated;
    });
    return changed ? { ...node, content: nextContent } : value;
  };
  return rewrite(doc);
}
