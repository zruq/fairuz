import { markdownParts, type Resource } from '@fairuz/contracts';
import type { TextDirection } from '../i18n/i18n.ts';
import { linksAsWords } from './rich-text.ts';

const RTL_LETTER = /[\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Syriac}\p{scx=Thaana}]/u;

/**
 * The way most letters of a text run, for the row or the card it is in: with it turn the icon, the page
 * and the line beside it. `dir="auto"` can't tell there: it doesn't look into an element that has a
 * `dir` of its own, nor into a `<bdi>`. Undefined without letters: then the window's.
 *
 * What the window says in there goes into a `<bdi>`, or “2 of 3 right” is read from its end.
 */
export function directionOfText(markdown: string): TextDirection | undefined {
  const words = markdownParts(linksAsWords(markdown)).flatMap(({ kind, raw }) =>
    kind === 'text' ? raw : [],
  );
  const letters = words.join(' ').match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return undefined;
  const rtl = letters.filter((letter) => RTL_LETTER.test(letter)).length;
  return rtl * 2 > letters.length ? 'rtl' : 'ltr';
}

/** The way a file is read. Where that isn't known, as with a scan, it goes by `words` from it. */
export function directionOfFile(
  { scriptDirection }: Pick<Resource, 'scriptDirection'>,
  words: string,
): TextDirection | undefined {
  return scriptDirection === 'rtl' || scriptDirection === 'ltr'
    ? scriptDirection
    : directionOfText(words);
}
