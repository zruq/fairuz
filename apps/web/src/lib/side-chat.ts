import { msg } from '@lingui/core/macro';
import {
  citationLink,
  isMentionKind,
  linkWords,
  markdownToPlainLine,
  mentionHref,
  SIDE_CHAT_QUOTE_MAX_CHARS,
  SIDE_CHAT_TITLE,
  type Thread,
} from '@fairuz/contracts';
import { i18n } from '../i18n/i18n.ts';
import { threadDisplayTitle } from './default-titles.ts';
import { citedTextOf } from './rich-text.ts';
import type { ProjectTabs } from '../state/workbench-tabs.ts';

/**
 * Whether a chat belongs in chat lists. A side chat that was opened but never written in stays
 * out (the server drops it after a day), unless it is on screen (`shown`: the chat beside the
 * reader and chats open in tabs) or pinned.
 */
export function isListedThread(thread: Thread, shown: ReadonlySet<string>): boolean {
  if (thread.pinned || shown.has(thread.id)) return true;
  return !(thread.parentMessageId && thread.messageCount === 0);
}

/**
 * A chat's name on screen. A side chat not named yet (before its first reply) goes by the start
 * of the passage it is about, so several stay apart.
 */
export function chatDisplayTitle(thread: Thread): string {
  if (!thread.parentMessageId || thread.title !== SIDE_CHAT_TITLE || !thread.quote) {
    return threadDisplayTitle(thread);
  }
  return quoteName(thread.quote) ?? threadDisplayTitle(thread);
}

/** What a quote is called: how it begins. Null when it has no words. */
export function quoteName(quote: string): string | null {
  const passage = markdownToPlainLine(quote);
  if (!passage) return null;
  const excerpt = passage.length > 32 ? `${passage.slice(0, 31).trimEnd()}…` : passage;
  return i18n._(
    msg({
      message: `“${excerpt}”`,
      comment: 'Words of a reply that a side chat or a message is about: how they begin, in quotes',
    }),
  );
}

/** Ids of the chats on screen or open in tabs, for `isListedThread`. */
export function shownChatIds(
  tabs: ProjectTabs,
  sideThreadId: string | null | undefined,
): Set<string> {
  const ids = new Set<string>();
  if (sideThreadId) ids.add(sideThreadId);
  for (const group of tabs.groups) {
    for (const tab of group.tabs) if (tab.kind === 'chat') ids.add(tab.id);
  }
  return ids;
}

/** A link as `fragmentToQuoteText` writes it. */
const QUOTED_LINK =
  /\[(?:\\.|[^\\[\]]|\[(?:\\.|[^\\[\]])*\])*\]\([^\s()]*(?: "(?:\\.|[^\\"])*")?\)/g;

/**
 * Trims a passage to what a side chat quotes, cutting at a word where it can and never inside
 * a link or an equation (an unclosed `$` would swallow the rest when shown).
 */
export function clampQuote(text: string, max = SIDE_CHAT_QUOTE_MAX_CHARS): string {
  const trimmed = text.replace(/\n{3,}/g, '\n\n').trim();
  if (trimmed.length <= max) return trimmed;
  let cut = trimmed.slice(0, max - 1);
  const space = cut.search(/\s\S*$/u);
  if (space > max * 0.6) cut = cut.slice(0, space);
  for (const { index, 0: link } of trimmed.matchAll(QUOTED_LINK)) {
    if (index < cut.length && index + link.length > cut.length) cut = cut.slice(0, index);
  }
  // A `$` in a link is none of an equation.
  const outsideLinks = cut.replace(QUOTED_LINK, (link) => ' '.repeat(link.length));
  return `${cut.slice(0, withoutOpenMath(outsideLinks).length).trimEnd()}…`;
}

const DISPLAY_DELIMITER = /(?<!\\)\$\$/g;
const DISPLAY_MATH = /(?<!\\)\$\$[\s\S]*?(?<!\\)\$\$/g;
const INLINE_DELIMITER = /(?<!\\)\$/g;

/** Drops a trailing equation a cut left open (`$$…` or `$…`). */
export function withoutOpenMath(text: string): string {
  const displays = [...text.matchAll(DISPLAY_DELIMITER)];
  const lastDisplay = displays.at(-1);
  if (displays.length % 2 === 1 && lastDisplay) return text.slice(0, lastDisplay.index);
  // Blank out whole display equations (same length) before pairing single dollars.
  const outsideDisplays = text.replace(DISPLAY_MATH, (m) => ' '.repeat(m.length));
  const inline = [...outsideDisplays.matchAll(INLINE_DELIMITER)];
  const lastInline = inline.at(-1);
  if (inline.length % 2 === 1 && lastInline) return text.slice(0, lastInline.index);
  return text;
}

const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'LI',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'TABLE',
  'UL',
  'OL',
]);

// `]` stays: with both escaped, `[0, 1]` would read as a formula (`\[…\]`).
const MARKDOWN_SPECIALS = /[\\`*_[$<]/g;

/** Escapes text so it reads back as itself when the quote is shown as Markdown. */
function escapeQuoteText(text: string): string {
  return text.replace(MARKDOWN_SPECIALS, (ch) => `\\${ch}`);
}

/** Inline code with enough backticks around it. */
function inlineCode(code: string): string {
  if (!code.includes('`')) return `\`${code}\``;
  return `\`\` ${code} \`\``;
}

/** The source of a typeset formula; null for anything else. */
export function texOf(node: Element): string | null {
  if (!node.matches('.katex, .katex-display')) return null;
  const source = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
  return source?.trim() || null;
}

/** From the private use area, so no text holds it. */
const FORMULA = '\uE000';

/** What a link on screen is called, as Markdown for between its brackets: its formulas in TeX. */
export function linkName(link: Element): string {
  const formulas: string[] = [];
  const read = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    const tex = node instanceof Element ? texOf(node) : null;
    if (tex === null) return [...node.childNodes].map(read).join('');
    formulas.push(`$${tex}$`);
    return FORMULA;
  };
  return linkWords(read(link).trim()).replaceAll(FORMULA, () => formulas.shift() ?? '');
}

/** The number that a step of an `<ol>` has. */
export function stepNumber(step: Element): number {
  const list = step.parentElement as HTMLOListElement;
  return list.start + [...list.children].indexOf(step);
}

/**
 * Markdown for a selection in a rendered reply: typeset math as its TeX source (`$…$`,
 * `$$…$$`) so the tutor reads the formula rather than KaTeX's glyph soup, code with its
 * backticks or fences, items and cited pages as their links, table rows as `| a | b |`, and other text
 * escaped so it shows as written. `plain`, for the clipboard, is the text as it reads, with the
 * formulas in TeX.
 */
export function fragmentToQuoteText(
  fragment: DocumentFragment | Element,
  { plain = false }: { plain?: boolean } = {},
): string {
  const out: string[] = [];
  const written = (text: string) => (plain ? text : escapeQuoteText(text));
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      // Between the items of a list and the rows of a table there are only line breaks.
      if (plain && node.parentElement?.matches('ol, ul, table, thead, tbody')) return;
      out.push(written(node.textContent ?? ''));
      return;
    }
    if (!(node instanceof Element)) {
      node.childNodes.forEach(walk);
      return;
    }
    const tex = texOf(node);
    if (tex !== null) {
      out.push(node.classList.contains('katex-display') ? `\n$$${tex}$$\n` : `$${tex}$`);
      return;
    }
    const mentionKind = node.getAttribute('data-fairuz-ref-kind');
    const mentionId = node.getAttribute('data-fairuz-ref-id');
    if (mentionKind && mentionId && isMentionKind(mentionKind)) {
      // Drawn anew by `RichMarkdown`, it keeps its name aside.
      if (plain) {
        out.push(node.getAttribute('data-fairuz-label') ?? node.textContent?.trim() ?? '');
      } else {
        const name = node.getAttribute('data-fairuz-name') ?? linkName(node);
        out.push(`[${name || 'item'}](${mentionHref({ kind: mentionKind, id: mentionId })})`);
      }
      return;
    }
    const citedPdf = node.getAttribute('data-fairuz-pdf');
    if (citedPdf && !plain) {
      const page = Number(node.getAttribute('data-fairuz-page'));
      out.push(citationLink(linkName(node), citedPdf, page, citedTextOf(node)));
      return;
    }
    switch (node.tagName) {
      case 'BR':
        out.push('\n');
        return;
      case 'PRE': {
        const code = (node.textContent ?? '').replace(/\n$/, '');
        if (plain) {
          out.push(`\n${code}\n`);
          return;
        }
        const fence = code.includes('```') ? '~~~' : '```';
        out.push(`\n${fence}\n${code}\n${fence}\n`);
        return;
      }
      case 'CODE':
        out.push(plain ? (node.textContent ?? '') : inlineCode(node.textContent ?? ''));
        return;
      case 'TR':
        out.push('\n|');
        node.childNodes.forEach((cell) => {
          if (!(cell instanceof Element)) return;
          out.push(' ');
          walk(cell);
          out.push(' |');
        });
        if (!plain) out.push('\n');
        return;
    }
    const block = BLOCK_TAGS.has(node.tagName);
    const isItem = node.tagName === 'LI';
    // Right after its mark.
    const opensItem = plain && node.parentElement?.tagName === 'LI' && !node.previousSibling;
    if (block && !opensItem) out.push('\n');
    if (isItem) {
      const isStep = plain && node.parentElement?.tagName === 'OL';
      out.push(isStep ? `${stepNumber(node)}. ` : '- ');
    }
    node.childNodes.forEach(walk);
    if (block && !(plain && isItem)) out.push('\n');
  };
  fragment.childNodes.forEach(walk);
  return out
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
