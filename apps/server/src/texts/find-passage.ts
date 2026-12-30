import type { Passage } from '@fairuz/contracts';
import { fold, locatePassage, type NoPassage, withPunctuation } from '../pdf/passage-match.ts';
import type { WrittenPart } from './written.ts';

/** A stretch of a part, in characters without spaces. */
export interface Found {
  status: 'found';
  start: number;
  end: number;
}

/** Characters to look in, and where each is in the part. */
export interface SearchedText {
  text: string;
  at: ArrayLike<number>;
  to: ArrayLike<number>;
}

const HAS_LETTERS = /[\p{L}\p{N}]/u;
/** What Markdown adds to words. */
const HAS_SIGNS = /[`*_^|$#]/;

/**
 * Finds what the tutor quotes, by its first and last words, in the text it was given: a page of the
 * Markdown, `from` to `to`. A passage can end on the page after it, `next` characters further. What
 * is not there may be quoted as it is on the screen, so that is looked through as well.
 */
export function findPassage(
  written: Pick<WrittenPart, 'markdown' | 'at' | 'to'>,
  { from, to, next }: { from: number; to: number; next: number },
  shown: SearchedText & { ownLength: number },
  passage: Passage,
  takesFirst = false,
): Found | NoPassage {
  const page: SearchedText & { ownLength: number } = {
    text: written.markdown.slice(from, next),
    at: written.at.slice(from, next),
    to: written.to.slice(from, next),
    ownLength: to - from,
  };
  if (!HAS_LETTERS.test(shown.text.slice(0, shown.ownLength))) return { status: 'no_text' };
  const quoted = [passage.firstWords, passage.lastWords].join(' ');
  const asWritten = findIn(page, passage, takesFirst);
  if (asWritten.status === 'repeated') return asWritten;
  const isMeant = passage.around && asWritten.status === 'found' && asWritten.isMeant;
  if (asWritten.status === 'found' && (isMeant || HAS_SIGNS.test(quoted))) return asWritten;
  // Without its signs, `map` is a word like the same one elsewhere on the page.
  const asShown = findIn(shown, passage, takesFirst);
  if (passage.around && asShown.status === 'found' && asShown.isMeant) return asShown;
  if (asWritten.status === 'found') return asShown.status === 'repeated' ? asShown : asWritten;
  return asShown.status === 'not_found' ? asWritten : asShown;
}

function findIn(
  { text, at, to, ownLength }: SearchedText & { ownLength: number },
  passage: Passage,
  takesFirst: boolean,
): (Found & { isMeant: boolean }) | NoPassage {
  // By UTF-16 units, as the places are. A character of two is whole in the first of them.
  const chars = Array.from(text).flatMap((char) => (char.length > 1 ? [char, ''] : char));
  const found = locatePassage(fold(chars), chars, passage, {
    startsBefore: ownLength,
    takesFirst,
  });
  if (found.status === 'repeated') return found;
  if (found.status === 'not_found') return { status: found.status, part: found.part };
  const range = withPunctuation(chars, found.range);
  // Signs of the Markdown stand for nothing, so what is around them does not count.
  const start = at[found.range.from]!;
  const endOf = (i: number) => to[chars[i + 1] === '' ? i + 1 : i]!;
  const end = Math.max(endOf(found.range.to), endOf(range.to));
  return end > start
    ? { status: 'found', start: Math.min(start, at[range.from]!), end, isMeant: found.isMeant }
    : { status: 'not_found', part: 'firstWords' };
}
