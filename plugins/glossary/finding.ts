import { foldText } from 'fairuz';
import { type Group, type Term, termName, textsOf, withoutTermLinks } from './term';

export type Order = 'book' | 'letters';

/** The Arabic article is not what a word is looked up by. */
const ARTICLE = /^ال(?=\p{L}{2})/u;

/** The terms by their first letter. Signs and numbers come first, under “#”. */
export function letterGroups(terms: readonly Term[], locale: string): Group[] {
  const { compare } = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  const keyed = terms.map((term) => {
    const key = foldText(termName(term)).trim().replace(ARTICLE, '');
    const first = Array.from(key)[0] ?? '';
    return { term, key, letter: /\p{L}/u.test(first) ? first.toLocaleUpperCase(locale) : '#' };
  });
  const groups = new Map<string, Term[]>();
  for (const { term, letter } of keyed.toSorted(
    (a, b) =>
      Number(b.letter === '#') - Number(a.letter === '#') ||
      compare(a.key, b.key) ||
      compare(termName(a.term), termName(b.term)),
  )) {
    const group = groups.get(letter);
    if (group) group.push(term);
    else groups.set(letter, [term]);
  }
  return [...groups].map(([title, all]) => ({ title, terms: all }));
}

/** The terms that go by what was typed, or else those that use it. */
export function matchingTerms(terms: readonly Term[], typed: string): Term[] {
  const wanted = foldText(typed).trim();
  if (!wanted) return [...terms];
  const names = (term: Term) => [termName(term), ...term.also].map((name) => foldText(name));
  const named = terms.filter((term) => names(term).some((name) => name.includes(wanted)));
  if (named.length > 0) return named;
  return terms.filter((term) =>
    textsOf(term).some((text) => foldText(withoutTermLinks(text)).includes(wanted)),
  );
}

/** The one file all of it comes from, or null. */
export function fileOf(terms: readonly Term[]): string | null {
  const files = new Set(terms.flatMap(({ source }) => (source ? [source.fileId] : [])));
  const [file] = files;
  return files.size === 1 ? (file ?? null) : null;
}

/**
 * The last term that comes on or before `page`: what follows it is still ahead. Null when that is
 * all of them or none, or when the sections do not follow the pages.
 */
export function lastTermBefore(sections: readonly Group[], page: number): Term | null {
  let at = 0;
  let last: Term | null = null;
  let isAhead = false;
  for (const term of sections.flatMap((section) => section.terms)) {
    const next = term.source?.page ?? at;
    if (next < at) return null;
    at = next;
    if (at <= page) last = at > 0 ? term : null;
    else isAhead = true;
  }
  return isAhead ? last : null;
}

/** Other names as they are typed, with commas between them; the commas of a formula are its own. */
export const splitNames = (typed: string): string[] =>
  (typed.match(/(?:\$[^$]*\$|[^,،])+/g) ?? []).map((name) => name.trim()).filter(Boolean);
