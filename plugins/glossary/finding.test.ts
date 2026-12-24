// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { fileOf, lastTermBefore, letterGroups, matchingTerms, splitNames } from './finding';
import { sectionsOf, type Term, termName, withIds } from './term';

const terms = (...entries: Partial<Term>[]): Term[] =>
  withIds(
    entries.map((entry) => ({
      term: 'Term',
      also: [],
      meaning: 'What it is.',
      example: [],
      notThis: [],
      ...entry,
    })),
  );
const names = (all: readonly Term[]) => all.map(termName);

describe('A to Z', () => {
  const lettersOf = (locale: string, ...all: string[]) =>
    letterGroups(terms(...all.map((term) => ({ term }))), locale).map(({ title, terms: group }) => [
      title,
      ...names(group),
    ]);

  it('puts words under their letter, whatever their capitals and accents', () => {
    expect(
      lettersOf('en', 'vector', 'Équation', 'field', 'Element', '$0$', '$\\mathbf{F}^n$'),
    ).toEqual([
      ['#', '0'],
      ['E', 'Element', 'Équation'],
      ['F', 'F^n', 'field'],
      ['V', 'vector'],
    ]);
  });

  it('leaves out the Arabic article, but not a word that begins like it', () => {
    expect(lettersOf('ar', 'العصبية', 'المُلك', 'إقليم', 'الم')).toEqual([
      ['ا', 'إقليم', 'الم'],
      ['ع', 'العصبية'],
      ['م', 'المُلك'],
    ]);
  });
});

describe('finding a term', () => {
  const all = terms(
    { term: 'Vector space', also: ['espace vectoriel'] },
    { term: 'Félicité', meaning: 'Used of a [[vector space|space]] too.' },
    { term: 'List', example: ['$(1, 2)$', 'A queue.'], notThis: ['Not a set.'] },
  );
  it('goes by names first, and by what they mean when no name fits', () => {
    expect(names(matchingTerms(all, 'space'))).toEqual(['Vector space']);
    expect(names(matchingTerms(all, 'vectoriel'))).toEqual(['Vector space']);
    expect(names(matchingTerms(all, 'felicite '))).toEqual(['Félicité']);
    expect(names(matchingTerms(all, 'a set'))).toEqual(['List']);
    expect(names(matchingTerms(all, 'queue'))).toEqual(['List']);
    expect(matchingTerms(all, 'ring')).toEqual([]);
    expect(matchingTerms(all, '  ')).toHaveLength(3);
  });
});

describe('where the learner is', () => {
  const at = (page: number, fileId = 'book') => ({ source: { page, fileId } });
  const last = (all: Term[], page: number) => {
    const term = lastTermBefore(sectionsOf(all), page);
    return term && termName(term);
  };

  it('is after the last term of the page they are on', () => {
    const all = terms(
      { term: 'A', section: '1', ...at(3) },
      { term: 'B', section: '1', ...at(5) },
      { term: 'loose', section: '1' },
      { term: 'C', section: '2', ...at(9) },
    );
    expect(last(all, 2)).toBeNull();
    expect(last(all, 4)).toBe('A');
    expect(last(all, 5)).toBe('loose');
    expect(last(all, 8)).toBe('loose');
    // Nothing is ahead of them any more.
    expect(last(all, 9)).toBeNull();
  });

  it('is nowhere when the sections go back and forth', () => {
    const all = terms(
      { term: 'A', section: 'names', ...at(3) },
      { term: 'B', section: 'places', ...at(4) },
      { term: 'C', section: 'names', ...at(8) },
    );
    expect(last(all, 5)).toBeNull();
  });

  it('is known for a glossary of one file', () => {
    const one = terms({ term: 'A', ...at(3) }, { term: 'B' });
    expect(fileOf(one)).toBe('book');
    expect(fileOf([...one, ...terms({ term: 'C', ...at(1, 'notes') })])).toBeNull();
    expect(fileOf([...one, ...terms({ term: 'C', source: { page: 1 } })])).toBeNull();
    expect(fileOf(terms({ term: 'A' }))).toBeNull();
  });
});

it('splits other names at commas, but not inside a formula', () => {
  expect(splitNames('linear space, $(a, b)$,, متجه، شعاع ')).toEqual([
    'linear space',
    '$(a, b)$',
    'متجه',
    'شعاع',
  ]);
});
