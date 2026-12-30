import type { JSONContent } from '@tiptap/react';
import {
  attachmentsAsLabels,
  citedTextInAddress,
  markdownParts,
  parseAttachmentHref,
  parseCitationHref,
  parseMentionHref,
  parsePluginItemHref,
  serializeProseMirrorToMarkdown,
} from '@fairuz/contracts';
import { Marked, type Token, type Tokens } from 'marked';
import { normalizeMathDelimiters, pictureInWords } from '../../lib/rich-text.ts';
import { itemKind } from '../../plugins/plugins.ts';

const mdLexer = new Marked({ gfm: true, breaks: false });
// Keeps a formula in one piece that would be cut at its `\{`, as an escaped brace, or its `*`.
mdLexer.use({
  extensions: [
    {
      name: 'formula',
      level: 'inline',
      start: (src) => src.indexOf('$'),
      tokenizer(src) {
        const raw = /^\$(?!\s)(?:\\.|[^$\\\n])+?(?<!\s)\$/.exec(src)?.[0];
        return raw && /\\[^\w\s]|\*/.test(raw) ? { type: 'formula', raw, text: raw } : undefined;
      },
    },
    {
      // With other marks in it. One of plain words is found in the text itself.
      name: 'marked',
      level: 'inline',
      start: (src) => src.indexOf('=='),
      tokenizer(src) {
        const [raw, text] = /^==(?![\s=])((?:\\.|[^\\\n])+?)(?<![\s=])==(?!=)/.exec(src) ?? [];
        return raw && text
          ? { type: 'marked', raw, text, tokens: this.lexer.inlineTokens(text) }
          : undefined;
      },
    },
  ],
});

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

function normalizeSoftBreaks(text: string): string {
  return text.replace(/[ \t]*\n[ \t]*/g, ' ');
}

function marksEqual(a: JSONContent['marks'], b: JSONContent['marks']): boolean {
  if (a === b) return true;
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  return JSON.stringify(listA) === JSON.stringify(listB);
}

function coalesceTextNodes(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const node of nodes) {
    const prev = out.at(-1);
    if (
      prev?.type === 'text' &&
      node.type === 'text' &&
      typeof prev.text === 'string' &&
      typeof node.text === 'string' &&
      marksEqual(prev.marks, node.marks)
    ) {
      out[out.length - 1] = { ...prev, text: prev.text + node.text };
    } else {
      out.push(node);
    }
  }
  return out;
}

function textNode(text: string, marks?: NonNullable<JSONContent['marks']>): JSONContent {
  if (marks && marks.length > 0) {
    return { type: 'text', text, marks };
  }
  return { type: 'text', text };
}

function appendMark(
  marks: NonNullable<JSONContent['marks']>,
  mark: NonNullable<JSONContent['marks']>[number],
): NonNullable<JSONContent['marks']> {
  if (marks.some((m) => m.type === mark.type)) return marks;
  return [...marks, mark];
}

/**
 * Splits a plain text segment into text, `==highlight==`, `$inlineMath$`, and `[p. N]` citation
 * nodes, preserving active marks on plain text runs.
 */
function parseSpecialInlineText(
  raw: string,
  marks: NonNullable<JSONContent['marks']>,
  defaultResourceId?: string,
): JSONContent[] {
  const nodes: JSONContent[] = [];
  // Matches:
  // 1) ==highlight==
  // 2) $...$ inline math (not escaped \$ and not empty)
  // 3) [p. 12] / [pp. 12] citations
  const pattern =
    /==([^=\n]+)==|(?<!\\)\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$|\[(?:p\.?|pp\.?)\s*(\d+)\](?!\(fairuz-)/gi;
  let cursor = 0;
  for (const match of raw.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > cursor) {
      nodes.push(
        textNode(normalizeSoftBreaks(raw.slice(cursor, idx)).replaceAll('\\$', '$'), marks),
      );
    }
    const highlightText = match[1];
    const mathLatex = match[2];
    const pageStr = match[3];
    if (highlightText !== undefined) {
      nodes.push(textNode(highlightText, appendMark(marks, { type: 'highlight' })));
    } else if (mathLatex !== undefined) {
      nodes.push({ type: 'inlineMath', attrs: { latex: mathLatex.trim() } });
    } else if (pageStr !== undefined) {
      const pageNum = Number.parseInt(pageStr, 10);
      if (Number.isFinite(pageNum) && pageNum > 0) {
        nodes.push({
          type: 'pdfCitation',
          attrs: {
            resourceId: defaultResourceId ?? null,
            pageNum,
            cropId: null,
            label: null,
          },
        });
      } else {
        nodes.push(textNode(match[0], marks));
      }
    }
    cursor = idx + match[0].length;
  }
  if (cursor < raw.length) {
    nodes.push(textNode(normalizeSoftBreaks(raw.slice(cursor)).replaceAll('\\$', '$'), marks));
  }
  return nodes;
}

function extractPlainTextFromTokens(tokens: Token[] | undefined): string {
  if (!tokens || tokens.length === 0) return '';
  let out = '';
  for (const token of tokens) {
    if ('tokens' in token && Array.isArray(token.tokens) && token.tokens.length > 0) {
      out += extractPlainTextFromTokens(token.tokens);
    } else if (token.type === 'br') {
      out += ' ';
    } else if ('text' in token && typeof token.text === 'string') {
      out += normalizeSoftBreaks(token.text);
    }
  }
  return out;
}

function parseResourceCitationLink(token: Tokens.Link): JSONContent | null {
  const link = parseCitationHref(token.href);
  if (!link) return null;
  const { resourceId } = link;
  const plainText = extractPlainTextFromTokens(token.tokens).trim();
  const textPageMatch = /^(?:p\.?|pp\.?)\s*(\d+)$/i.exec(plainText);
  const pageNum =
    link.pageNum ?? Number(/\b(?:p\.?|pp\.?)\s*(\d+)\b/i.exec(plainText)?.[1] ?? Number.NaN);
  if (!Number.isFinite(pageNum) || pageNum <= 0) return null;

  const label = textPageMatch || plainText.length === 0 ? null : plainText;
  return {
    type: 'pdfCitation',
    attrs: {
      resourceId,
      pageNum,
      cropId: null,
      label,
      ...(link.text ? { passage: link.text } : {}),
    },
  };
}

function parseImageUri(
  href: string,
): { drawingId: string | null; cropId: string | null; sketchId?: string } | null {
  if (href.startsWith('fairuz-drawing:')) {
    // A sketch in an answer says which one it is, see `answer-text.ts`.
    const [id, sketchId] = href.slice('fairuz-drawing:'.length).trim().split('#');
    if (!id && !sketchId) return null;
    return { drawingId: id || null, cropId: null, ...(sketchId && { sketchId }) };
  }
  if (href.startsWith('fairuz-crop:')) {
    const id = href.slice('fairuz-crop:'.length).trim();
    return id ? { drawingId: null, cropId: id } : null;
  }
  return null;
}

/** The block of an item, as the serializer writes it: a link on a line of its own. */
function parseItemParagraph(tokens: Token[]): JSONContent | null {
  const link = tokens[0];
  if (!link || link.type !== 'link') return null;
  const item = parsePluginItemHref((link as Tokens.Link).href);
  if (!item) return null;

  const linkTokens = (link as Tokens.Link).tokens ?? [];
  let drawingId: string | null = null;
  let altText = '';
  if (linkTokens.length === 1 && linkTokens[0]?.type === 'image') {
    const img = linkTokens[0] as Tokens.Image;
    const ref = parseImageUri(img.href);
    if (!ref?.drawingId) return null;
    drawingId = ref.drawingId;
    altText = img.text || '';
  } else {
    altText = extractPlainTextFromTokens(linkTokens).trim();
  }

  // The serializer writes one of these when it has no caption.
  const title = itemKind(item)?.inNote?.defaultTitle ?? null;
  let caption = altText === title || altText === item.kind ? '' : altText;
  if (tokens.length > 1) {
    // Allow the exact trailing raw-caption line emitted by the serializer when brackets were stripped.
    const rest = tokens
      .slice(1)
      .map((tok) => ('raw' in tok && typeof tok.raw === 'string' ? tok.raw : ''))
      .join('');
    if (!/^\s*\n/.test(rest)) return null;
    const trailingLine = rest.trim();
    if (!trailingLine || trailingLine.includes('\n')) return null;
    caption = trailingLine;
  }

  const { pluginId, kind, id: itemId } = item;
  return { type: 'pluginItem', attrs: { pluginId, kind, itemId, drawingId, title, caption } };
}

function parseInlineTokens(
  tokens: Token[] | undefined,
  marks: NonNullable<JSONContent['marks']>,
  defaultResourceId?: string,
): JSONContent[] {
  if (!tokens || tokens.length === 0) return [];
  const out: JSONContent[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case 'text': {
        const t = token as Tokens.Text;
        if (t.tokens && t.tokens.length > 0) {
          out.push(...parseInlineTokens(t.tokens, marks, defaultResourceId));
        } else if (t.text) {
          out.push(...parseSpecialInlineText(t.text, marks, defaultResourceId));
        }
        break;
      }
      case 'formula':
        out.push(...parseSpecialInlineText(token.raw, marks, defaultResourceId));
        break;
      case 'escape': {
        const t = token as Tokens.Escape;
        out.push(textNode(t.text, marks));
        break;
      }
      case 'strong': {
        const t = token as Tokens.Strong;
        out.push(
          ...parseInlineTokens(t.tokens, appendMark(marks, { type: 'bold' }), defaultResourceId),
        );
        break;
      }
      case 'em': {
        const t = token as Tokens.Em;
        out.push(
          ...parseInlineTokens(t.tokens, appendMark(marks, { type: 'italic' }), defaultResourceId),
        );
        break;
      }
      case 'marked': {
        const { tokens: inside } = token as Tokens.Generic;
        const highlit = appendMark(marks, { type: 'highlight' });
        out.push(...parseInlineTokens(inside, highlit, defaultResourceId));
        break;
      }
      case 'del': {
        const t = token as Tokens.Del;
        out.push(
          ...parseInlineTokens(t.tokens, appendMark(marks, { type: 'strike' }), defaultResourceId),
        );
        break;
      }
      case 'codespan': {
        const t = token as Tokens.Codespan;
        // The editor has no bold code, and none in a link: there the address matters more.
        const link = marks.find(({ type }) => type === 'link');
        out.push(textNode(t.text, [link ?? { type: 'code' }]));
        break;
      }
      case 'link': {
        const t = token as Tokens.Link;
        const mention = parseMentionHref(t.href);
        if (mention) {
          const label = extractPlainTextFromTokens(t.tokens).trim();
          out.push({
            type: 'resourceMention',
            attrs: { kind: mention.kind, id: mention.id, label: label || null },
          });
          break;
        }
        const attachment = parseAttachmentHref(t.href);
        if (attachment) {
          const label = extractPlainTextFromTokens(t.tokens).trim();
          out.push({ type: 'attachment', attrs: { ...attachment, label: label || null } });
          break;
        }
        if (parseCitationHref(t.href)) {
          const citation = parseResourceCitationLink(t);
          if (citation) {
            out.push(citation);
          } else {
            out.push(...parseInlineTokens(t.tokens, marks, defaultResourceId));
          }
          break;
        }
        if (isSafeLinkHref(t.href)) {
          out.push(
            ...parseInlineTokens(
              t.tokens,
              appendMark(marks, { type: 'link', attrs: { href: t.href } }),
              defaultResourceId,
            ),
          );
        } else {
          out.push(...parseInlineTokens(t.tokens, marks, defaultResourceId));
        }
        break;
      }
      case 'image': {
        const t = token as Tokens.Image;
        out.push(textNode(pictureInWords(t.text), marks));
        break;
      }
      case 'br': {
        out.push({ type: 'hardBreak' });
        break;
      }
      default: {
        if ('raw' in token && typeof token.raw === 'string' && token.raw.length > 0) {
          out.push(...parseSpecialInlineText(token.raw, marks, defaultResourceId));
        }
        break;
      }
    }
  }
  return coalesceTextNodes(out);
}

function paragraphFromText(raw: string, defaultResourceId?: string): JSONContent {
  const inline = mdLexer.Lexer.lexInline(raw);
  const content = parseInlineTokens(inline, [], defaultResourceId);
  return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
}

/**
 * Splits a block-level paragraph or markdown chunk when it contains standalone `$$...$$` display
 * math or `![alt](fairuz-drawing:id)` / `![alt](fairuz-crop:id)` image lines.
 */
function parseParagraphOrBlockSpecials(
  tokens: Token[] | undefined,
  rawText: string,
  defaultResourceId?: string,
): JSONContent[] {
  const trimmed = rawText.trim();
  if (/^\$\$[\s\S]*\$\$$/.test(trimmed)) {
    const inner = trimmed.slice(2, -2);
    if (!inner.includes('$$')) {
      return [{ type: 'blockMath', attrs: { latex: inner.trim() } }];
    }
  }
  if (tokens && tokens.length >= 1 && tokens[0]?.type === 'link') {
    const item = parseItemParagraph(tokens);
    if (item) return [item];
  }
  const [first, ...rest] = parseInlineTokens(tokens, [], defaultResourceId);
  // Spaces before a paragraph only say what it stands under, and there can be one too many.
  const begin = first?.type === 'text' ? { ...first, text: first.text!.trimStart() } : first;
  const content = [...(begin && begin.text !== '' ? [begin] : []), ...rest];
  return [content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }];
}

/** A picture on a line of its own, with the line under it: `My cell [p. 5]`. */
function parsePictureLines(
  token: Token,
  under: string | null,
  defaultResourceId?: string,
): JSONContent | null {
  const picture = token.type === 'image' ? (token as Tokens.Image) : null;
  const ref = picture && parseImageUri(picture.href);
  if (!picture || !ref) return null;
  const [, caption = '', page] = /^(.*?)\s*(?:\[p\. (\d+)\])?$/.exec(under?.trim() ?? '') ?? [];
  return {
    type: 'noteImage',
    attrs: {
      drawingId: ref.drawingId,
      cropId: ref.cropId,
      ...(ref.sketchId && { sketchId: ref.sketchId }),
      alt: picture.text || 'image',
      caption,
      resourceId: defaultResourceId ?? null,
      pageNum: page ? Number(page) : null,
    },
  };
}

/** A caption is plain text, so a line that says more is no caption. */
const isPlain = (line: string): boolean =>
  mdLexer.Lexer.lexInline(line).every(({ type }) => type === 'text' || type === 'escape') &&
  !/==[^=]+==|\$[^$\s][^$]*\$/.test(line);

const rawOf = (token: Token | undefined): string =>
  (token as { raw?: string } | undefined)?.raw ?? '';

/**
 * Text with a formula, a picture or an item on lines of its own in it, as an item of a list has it:
 * each is a block, and what is written right under a picture or an item is its caption.
 */
function parseTextWithPictures(
  tokens: Token[] | undefined,
  rawText: string,
  defaultResourceId?: string,
): JSONContent[] {
  const formula = /^([\s\S]*?)(?:^|\n)\$\$\n([\s\S]*?)\n\$\$(?:\n([\s\S]*))?$/.exec(rawText.trim());
  if (formula) {
    const [, before = '', latex = '', after = ''] = formula;
    const read = (text: string) =>
      text.trim()
        ? parseTextWithPictures(
            mdLexer.Lexer.lexInline(text.trim()),
            text.trim(),
            defaultResourceId,
          )
        : [];
    const block = { type: 'blockMath', attrs: { latex: latex.trim() } };
    return [...read(before), block, ...read(after)];
  }

  const all = tokens ?? [];
  const i = all.findIndex((token, at) => {
    const isAlone =
      (at === 0 || rawOf(all[at - 1]).endsWith('\n')) &&
      (at === all.length - 1 || rawOf(all[at + 1]).startsWith('\n'));
    return isAlone && (token.type === 'image' || token.type === 'link');
  });
  const found = all[i];
  if (!found) return parseParagraphOrBlockSpecials(tokens, rawText, defaultResourceId);

  // The line under it can be of several tokens. What is beyond that line is text again.
  const after = all
    .slice(i + 1)
    .map(rawOf)
    .join('');
  const [, line = '', others = ''] = /^\n([^\n]*)\n?([\s\S]*)$/.exec(after) ?? [];
  const isCaption = isPlain(line.replace(/\[p\. \d+\]$/, ''));
  const [under, rest] = isCaption ? [line, others] : ['', [line, others].join('\n')];
  const block =
    parsePictureLines(found, under || null, defaultResourceId) ??
    parseItemParagraph(under ? [found, { type: 'text', raw: `\n${under}`, text: under }] : [found]);
  if (!block) return parseParagraphOrBlockSpecials(tokens, rawText, defaultResourceId);
  const textBefore = all.slice(0, i).map(rawOf).join('').trim();
  return [
    ...(textBefore ? [paragraphFromText(textBefore, defaultResourceId)] : []),
    block,
    ...(rest.trim()
      ? parseTextWithPictures(mdLexer.Lexer.lexInline(rest.trim()), rest.trim(), defaultResourceId)
      : []),
  ];
}

/** Whether the box of an item is ticked, and null for an item without one. */
function boxOf({ task, checked, tokens }: Tokens.ListItem): boolean | null {
  if (task) return checked === true;
  // One with nothing after it, as people leave them at the end of a list, is only text to `marked`.
  const [, sign] = /^\[([ xX])\]$/.exec(rawOf(tokens[0]).trim()) ?? [];
  return sign === undefined ? null : sign !== ' ';
}

/** The box is an attribute of the item. With an empty line in the list it is in the first text. */
function withoutBox({ task, tokens }: Tokens.ListItem): Token[] {
  if (!task) return tokens.slice(1);
  const [first, ...rest] = tokens.filter(({ type }) => type !== 'checkbox');
  if (!first) return [];
  const { tokens: inside, text } = first as Tokens.Paragraph;
  if (inside?.[0]?.type !== 'checkbox') return [first, ...rest];
  return [
    { ...first, text: text.replace(/^\[[ xX]\]\s*/, ''), tokens: inside.slice(1) } as Token,
    ...rest,
  ];
}

/** The items of a list, those with a box apart from those without. `at` is where each part begins. */
function runsOf(all: readonly Tokens.ListItem[]) {
  const runs: { isTasks: boolean; items: Tokens.ListItem[]; at: number }[] = [];
  for (const [at, item] of all.entries()) {
    const isTasks = boxOf(item) !== null;
    const last = runs.at(-1);
    if (last?.isTasks === isTasks) last.items.push(item);
    else runs.push({ isTasks, items: [item], at });
  }
  return runs;
}

/** An item of a list begins with a line of text, if only an empty one. */
const beginWithText = (blocks: JSONContent[]): JSONContent[] =>
  blocks[0]?.type === 'paragraph' ? blocks : [{ type: 'paragraph' }, ...blocks];

function parseBlockTokens(tokens: Token[], defaultResourceId?: string): JSONContent[] {
  const out: JSONContent[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case 'space':
        break;
      case 'heading': {
        const t = token as Tokens.Heading;
        const level = Math.min(6, Math.max(1, t.depth));
        const content = parseInlineTokens(t.tokens, [], defaultResourceId);
        out.push({
          type: 'heading',
          attrs: { level },
          ...(content.length > 0 ? { content } : {}),
        });
        break;
      }
      case 'paragraph': {
        const t = token as Tokens.Paragraph;
        out.push(...parseTextWithPictures(t.tokens, t.text, defaultResourceId));
        break;
      }
      case 'text': {
        const t = token as Tokens.Text;
        out.push(...parseTextWithPictures(t.tokens, t.text, defaultResourceId));
        break;
      }
      case 'code': {
        const t = token as Tokens.Code;
        const lang = (t.lang ?? '').trim().toLowerCase();
        if (lang === 'mermaid') {
          out.push({ type: 'mermaidBlock', attrs: { source: t.text } });
        } else {
          out.push({
            type: 'codeBlock',
            attrs: { language: lang || null },
            content: t.text ? [textNode(t.text)] : [],
          });
        }
        break;
      }
      case 'hr': {
        out.push({ type: 'horizontalRule' });
        break;
      }
      case 'blockquote': {
        const t = token as Tokens.Blockquote;
        const inner = parseBlockTokens(t.tokens, defaultResourceId);
        // Promote `> **Note:** ...`, `> **Tip:** ...`, `> **Warning:** ...` into callouts.
        const firstPara = inner[0];
        const firstText = firstPara?.content?.[0];
        const match =
          firstPara?.type === 'paragraph' &&
          firstText?.type === 'text' &&
          firstText.marks?.some((m) => m.type === 'bold')
            ? /^(Note|Tip|Warning):$/i.exec((firstText.text ?? '').trim())
            : null;
        if (match && firstPara) {
          const tone = (match[1] ?? 'note').toLowerCase() as 'note' | 'tip' | 'warning';
          const remainingInline = (firstPara.content ?? []).slice(1);
          // Drop leading newlines, hardBreaks, or whitespace right after the label.
          while (remainingInline.length > 0) {
            const first = remainingInline[0];
            if (first?.type === 'hardBreak') {
              remainingInline.shift();
              continue;
            }
            if (first?.type === 'text') {
              const trimmed = (first.text ?? '').replace(/^\s+/, '');
              if (trimmed.length === 0) {
                remainingInline.shift();
                continue;
              }
              remainingInline[0] = { ...first, text: trimmed };
            }
            break;
          }
          const calloutContent: JSONContent[] = [];
          if (remainingInline.length > 0) {
            calloutContent.push({ type: 'paragraph', content: remainingInline });
          }
          calloutContent.push(...inner.slice(1));
          out.push({
            type: 'callout',
            attrs: { tone },
            content: calloutContent.length > 0 ? calloutContent : [{ type: 'paragraph' }],
          });
        } else {
          out.push({
            type: 'blockquote',
            content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
          });
        }
        break;
      }
      case 'list': {
        const t = token as Tokens.List;
        // The editor has boxes in a list of their own, so one with both is several in a row.
        for (const { isTasks, items, at } of runsOf(t.items)) {
          const content = items.map((item) => {
            const checked = boxOf(item);
            const inner = parseBlockTokens(
              checked === null ? item.tokens : withoutBox(item),
              defaultResourceId,
            );
            return isTasks
              ? { type: 'taskItem', attrs: { checked }, content: beginWithText(inner) }
              : { type: 'listItem', content: beginWithText(inner) };
          });
          if (isTasks) out.push({ type: 'taskList', content });
          else if (t.ordered) {
            const start = (typeof t.start === 'number' ? t.start : 1) + at;
            out.push({ type: 'orderedList', attrs: { start }, content });
          } else out.push({ type: 'bulletList', content });
        }
        break;
      }
      case 'table': {
        const t = token as Tokens.Table;
        const headerRow: JSONContent = {
          type: 'tableRow',
          content: t.header.map((cell) => ({
            type: 'tableHeader',
            content: parseTextWithPictures(cell.tokens, cell.text, defaultResourceId),
          })),
        };
        const bodyRows: JSONContent[] = t.rows.map((row) => ({
          type: 'tableRow',
          content: row.map((cell) => ({
            type: 'tableCell',
            content: parseTextWithPictures(cell.tokens, cell.text, defaultResourceId),
          })),
        }));
        out.push({ type: 'table', content: [headerRow, ...bodyRows] });
        break;
      }
      case 'html': {
        const raw = token.raw.trim();
        if (raw) out.push({ type: 'paragraph', content: [textNode(raw)] });
        break;
      }
      default: {
        if ('raw' in token && typeof token.raw === 'string' && token.raw.trim()) {
          out.push(paragraphFromText(token.raw.trim(), defaultResourceId));
        }
        break;
      }
    }
  }
  return out;
}

/**
 * Splits standalone multi-line `$$ ... $$` blocks out before `marked.lexer`, so math containing
 * underscores or line breaks is never mangled into emphasis/paragraphs.
 */
function splitDisplayMathSegments(markdown: string): { kind: 'md' | 'math'; text: string }[] {
  const segments: { kind: 'md' | 'math'; text: string }[] = [];
  const lines = markdown.split('\n');
  let buffer: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let i = 0;

  const flushMd = () => {
    if (buffer.length > 0) {
      segments.push({ kind: 'md', text: buffer.join('\n') });
      buffer = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!inFence) {
      const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
      if (fenceMatch) {
        inFence = true;
        fenceChar = fenceMatch[1]?.[0] ?? '`';
        fenceLen = fenceMatch[1]?.length ?? 3;
        buffer.push(line);
        i++;
        continue;
      }
      // One in an item of a list is indented, and stays in it.
      if (trimmed === '$$' && !/^\s/.test(line)) {
        let end = i + 1;
        while (end < lines.length && lines[end]?.trim() !== '$$') end++;
        if (end < lines.length) {
          flushMd();
          segments.push({
            kind: 'math',
            text: lines
              .slice(i + 1, end)
              .join('\n')
              .trim(),
          });
          i = end + 1;
          continue;
        }
      }
      const singleLine = /^\$\$(.+?)\$\$$/.exec(trimmed);
      if (singleLine && !(singleLine[1] ?? '').includes('$$')) {
        flushMd();
        segments.push({ kind: 'math', text: (singleLine[1] ?? '').trim() });
        i++;
        continue;
      }
    } else {
      const closeMatch = /^(`{3,}|~{3,})\s*$/.exec(trimmed);
      if (
        closeMatch &&
        closeMatch[1]?.[0] === fenceChar &&
        (closeMatch[1]?.length ?? 0) >= fenceLen
      ) {
        inFence = false;
      }
    }

    buffer.push(line);
    i++;
  }
  flushMd();
  return segments;
}

interface MarkdownToNodesOptions {
  defaultResourceId?: string;
  /** Keep a message's attachments. Elsewhere they are plain words: only a message carries them. */
  attachments?: boolean;
}

// From the private use area, so no text holds them.
const OPENING = '\uE010';
const CLOSING = '\uE011';

/**
 * Half of a pair, as in `$[0, 1)$`, would end the name of a link that the formula is in. Two prices
 * with a link between them can look like a formula, and the link stays one.
 */
const withoutBracketsInFormulas = (markdown: string): string =>
  markdownParts(markdown)
    .map(({ kind, raw }) =>
      kind === 'formula' && !raw.includes('](')
        ? raw.replaceAll('[', OPENING).replaceAll(']', CLOSING)
        : raw,
    )
    .join('');

/** Each block, with the Markdown it is from. */
export function markdownToBlocks(
  markdown: string,
  options: MarkdownToNodesOptions = {},
): { node: JSONContent; markdown: string }[] {
  const source = options.attachments ? markdown : attachmentsAsLabels(markdown);
  const normalized = normalizeMathDelimiters(citedTextInAddress(source.replace(/\r\n/g, '\n')));
  const segments = splitDisplayMathSegments(normalized);
  const blocks: { node: JSONContent; markdown: string }[] = [];

  for (const segment of segments) {
    if (segment.kind === 'math') {
      if (segment.text.length > 0) {
        const node = { type: 'blockMath', attrs: { latex: segment.text } };
        blocks.push({ node, markdown: `$$\n${segment.text}\n$$` });
      }
    } else if (segment.text.trim().length > 0) {
      for (const token of mdLexer.lexer(withoutBracketsInFormulas(segment.text))) {
        const nodes = parseBlockTokens([token], options.defaultResourceId);
        // A text with a picture in it is several, and none of them all of that Markdown.
        for (const node of nodes) {
          const own = nodes.length === 1 ? rawOf(token) : serializeProseMirrorToMarkdown(node);
          blocks.push({ node, markdown: own.trim() });
        }
      }
    }
  }
  return withBrackets(blocks);
}

const withBrackets = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value).replaceAll(OPENING, '[').replaceAll(CLOSING, ']')) as T;

/** What stands within a line. */
export function markdownToWords(
  markdown: string,
  options: MarkdownToNodesOptions = {},
): JSONContent[] {
  const source = options.attachments ? markdown : attachmentsAsLabels(markdown);
  const line = withoutBracketsInFormulas(normalizeMathDelimiters(citedTextInAddress(source)));
  return withBrackets(paragraphFromText(line, options.defaultResourceId).content ?? []);
}

export const markdownToProseMirrorNodes = (
  markdown: string,
  options: MarkdownToNodesOptions = {},
): JSONContent[] => markdownToBlocks(markdown, options).map(({ node }) => node);

export function markdownToProseMirrorDoc(
  markdown: string,
  options: MarkdownToNodesOptions = {},
): JSONContent {
  const content = markdownToProseMirrorNodes(markdown, options);
  return {
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph' }],
  };
}
