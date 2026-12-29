import { markdownParts, NOTE_PAGE_EXCERPT_MAX_CHARS } from '@fairuz/contracts';

export interface NoteLine {
  is: 'heading' | 'item' | 'quote' | 'text';
  /** Of a numbered list its number, else a point. */
  mark?: string;
  /** Markdown with formulas, on one line. */
  text: string;
}

const MOST = 12;

/** The lines a note begins with, as they look in it. An excerpt can end inside a formula or a link. */
export function noteLines(excerpt: string): NoteLine[] {
  const parts = markdownParts(excerpt);
  // It can have been trimmed since.
  const isCut = excerpt.length >= NOTE_PAGE_EXCERPT_MAX_CHARS - 10;
  return parts
    .map(({ kind, raw }, i) => {
      if (kind !== 'text') return raw.replace(/\s+/g, ' ');
      const isLast = isCut && i === parts.length - 1;
      return isLast ? raw.replace(/(?<!\\)\$\$?[^$]*$/, '').replace(/\[[^\]]*\]\([^)]*$/, '') : raw;
    })
    .join('')
    .split(/\n+/)
    .map(lineOf)
    .filter(({ text }) => text !== '')
    .slice(0, MOST);
}

function lineOf(raw: string): NoteLine {
  const line = raw
    .trim()
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll('~~', '');
  // A rule, or what stands between the head of a table and its rows.
  if (/^[-*_|:\s]+$/.test(line)) return { is: 'text', text: '' };
  const [, heading] = /^#{1,6}\s+(.*)$/.exec(line) ?? [];
  if (heading !== undefined) return { is: 'heading', text: heading };
  const [, quote] = /^>\s?(.*)$/.exec(line) ?? [];
  if (quote !== undefined) return { is: 'quote', text: quote };
  const [, mark, item] = /^([-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(line) ?? [];
  if (item !== undefined) {
    return { is: 'item', mark: /\d/.test(mark!) ? mark : '•', text: item };
  }
  return { is: 'text', text: line.replace(/^\||\|$/g, '').replaceAll('|', '  ') };
}
