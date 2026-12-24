// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import {
  glossaryMarkdown,
  inBookOrder,
  linkFormulas,
  plainName,
  relinkTerms,
  sectionsOf,
  type Term,
  termFinder,
  termsIn,
  termTextParts,
  withIds,
  withoutTermLinks,
} from './term';

const terms = (...entries: Partial<Term>[]): Term[] =>
  linkFormulas(
    withIds(
      entries.map((entry) => ({
        term: 'Term',
        also: [],
        meaning: 'What it is.',
        example: [],
        notThis: [],
        ...entry,
      })),
    ),
  );

describe('a glossary as saved', () => {
  it('names terms the same each time, and never two alike', () => {
    const ids = (...names: string[]) => terms(...names.map((term) => ({ term }))).map((t) => t.id);
    expect(ids('Vector space', '$\\mathbf{F}^n$', 'المُلك')).toEqual(['vector-space', 'f-n', 'ملك']);
    expect(ids('List', 'Set', 'list')).toEqual(['list', 'set', 'list-2']);
    // One that is there already keeps its id, wherever it stands and whatever it is called now.
    const kept = terms({ term: 'List' }, { id: 'list', term: 'Ordered list' }, { term: '→' });
    expect(kept.map((t) => t.id)).toEqual(['list-2', 'list', 'term']);
  });

  it('is read without what is no term, and with what is left of one', () => {
    const [list] = terms({ term: 'List' });
    const broken = { ...list, id: 'b', also: null, source: { page: 0 }, section: 4 };
    expect(termsIn({ terms: [list, { term: 'No meaning' }, null, broken] })).toEqual([
      list,
      { ...list, id: 'b' },
    ]);
    for (const nothing of [null, {}, { terms: 'none' }]) expect(termsIn(nothing)).toEqual([]);
  });
});

describe('the texts of a term', () => {
  it('are cut where they use another term', () => {
    expect(termTextParts('An element of [[F|$\\mathbf{F}$]], unlike a [[vector]].')).toEqual([
      'An element of ',
      { term: 'F', label: '$\\mathbf{F}$' },
      ', unlike a ',
      { term: 'vector', label: 'vector' },
      '.',
    ]);
    expect(termTextParts('[[$\\mathbf{F}^n$]]')).toEqual([
      { term: '$\\mathbf{F}^n$', label: '$\\mathbf{F}^n$' },
    ]);
  });

  it('keep the brackets of formulas and code', () => {
    const matrix = 'As in $[[1, 2], [3, 4]]$ or `a[[0]]`.';
    expect(termTextParts(matrix)).toEqual([matrix]);
    expect(withoutTermLinks('Two [[list|lists]] in $[[1]]$')).toBe('Two lists in $[[1]]$');
  });
});

describe('finding a term by name', () => {
  const find = termFinder(
    terms(
      { term: 'Vector space', also: ['linear space'] },
      { term: '$\\mathbf{F}$', plain: 'F' },
      { term: '$\\mathbf{F}^n$' },
      { term: '$\\lambda$' },
      { term: 'List', also: ['$n$-tuple'] },
      { term: 'Basis' },
      { term: 'Théorème' },
      { term: 'المُلك' },
    ),
  );
  const found = (name: string) => find(name)?.term ?? null;

  it('takes other forms, accents, line ends and articles', () => {
    expect(found('vector spaces')).toBe('Vector space');
    expect(found('Linear  space,')).toBe('Vector space');
    expect(found('n-tuples')).toBe('List');
    expect(found('bases')).toBe('Basis');
    expect(found('theoreme')).toBe('Théorème');
    expect(found('ملك')).toBe('المُلك');
  });

  it('tells symbols apart by their letters, however they are typeset', () => {
    expect(found('F')).toBe('$\\mathbf{F}$');
    expect(found('𝐅')).toBe('$\\mathbf{F}$');
    expect(found('f')).toBeNull();
    for (const written of ['F^n', 'Fn', 'F n', '$F^n$']) {
      expect(found(written)).toBe('$\\mathbf{F}^n$');
    }
  });

  it('finds nothing in a sentence that only holds a term, or in no words', () => {
    expect(found('A vector space over the real numbers is a set')).toBeNull();
    expect(found('space')).toBeNull();
    expect(found(' , ')).toBeNull();
  });

  it('gives a name to the term it belongs to, before those that only go by it too', () => {
    const [vectorSpace, linear] = terms(
      { term: 'Vector space', also: ['linear space'] },
      { term: 'Linear space' },
    );
    expect(termFinder([vectorSpace!, linear!])('linear spaces')).toBe(linear);
  });

  it('reads a formula without its LaTeX', () => {
    expect(plainName('$\\mathbf{F}^n$')).toBe('F^n');
    expect(plainName('$\\mathcal{L}(V, W)$')).toBe('L(V, W)');
    expect(plainName('$\\lambda$')).toBe('lambda');
  });
});

it('keeps links to a term that is given another name', () => {
  const before = terms(
    { term: 'List', also: ['tuple'] },
    { term: 'Set', meaning: 'Not a [[list]] or a [[tuple]], as $[[1, 2]]$ is.' },
    {
      term: 'Pair',
      meaning: 'Two in a [[List|row]], unlike a [[Set]].',
      example: ['A [[ring]].', 'Another [[List|row]].'],
    },
  );
  const [list, set, pair] = before as [Term, Term, Term];
  const after = relinkTerms(before, [{ ...list, term: 'Sequence' }, pair]);
  expect(after.map((term) => term.meaning)).toEqual([
    'What it is.',
    'Two in a [[Sequence|row]], unlike a [[Set]].',
  ]);
  expect(after[1]?.example).toEqual(['A [[ring]].', 'Another [[Sequence|row]].']);
  expect(relinkTerms(before, [{ ...list, term: 'Sequence' }, set])[1]?.meaning).toBe(
    'Not a [[Sequence|list]] or a [[tuple]], as $[[1, 2]]$ is.',
  );
});

it('draws a formula that a link names as it is typed', () => {
  const all = terms(
    { term: String.raw`$\mathbf{F}^n$`, plain: 'F^n', also: ['coordinate space'] },
    { term: String.raw`$\lambda$`, plain: 'lambda' },
    { term: '$n$-tuple' },
    { term: 'list' },
    {
      term: 'coordinate',
      meaning: 'A number in an element of [[F^n]], a [[list]].',
      example: ['In a [[coordinate space]], [[F^n|this one]], or among [[n-tuples]].'],
      notThis: ['Not [[lambda]], nor `[[F^n]]`.'],
    },
  );
  expect(all[4]).toMatchObject({
    meaning: String.raw`A number in an element of [[$\mathbf{F}^n$]], a [[list]].`,
    example: ['In a [[coordinate space]], [[F^n|this one]], or among [[n-tuples]].'],
    notThis: ['Not [[$\\lambda$]], nor `[[F^n]]`.'],
  });
});

describe('the order of a book', () => {
  const on = (page: number, fileId = 'book') => ({ source: { page, fileId } });

  it('follows the pages, one file after the other', () => {
    const all = terms(
      { term: 'B', ...on(9) },
      { term: 'after B' },
      { term: 'A', ...on(2) },
      { term: 'other', ...on(1, 'paper') },
      { term: 'added', ...on(5) },
    );
    expect(inBookOrder(all).map((t) => t.term)).toEqual(['A', 'added', 'B', 'after B', 'other']);
  });

  it('keeps a section together', () => {
    const all = terms(
      { term: 'C', section: '1B', ...on(12) },
      { term: 'A', section: '1A', ...on(2) },
      { term: 'B', section: '1A', ...on(12) },
      { term: 'loose' },
    );
    expect(sectionsOf(all).map((s) => [s.title, s.terms.map((t) => t.term)])).toEqual([
      ['1A', ['A', 'B']],
      ['1B', ['C']],
      [null, ['loose']],
    ]);
  });
});

it('writes a glossary as Markdown', () => {
  const all = terms(
    {
      term: 'List',
      also: ['$n$-tuple'],
      meaning: 'Elements in a fixed order',
      example: ['$(3, 1, 3)$ is one', '$(1, 3)$ is another.'],
      notThis: ['Not a [[set]].'],
      section: '1A  Lists',
      source: { page: 5, fileId: 'book' },
    },
    { term: 'Set', meaning: 'Order does not count.', section: '1A  Lists' },
  );
  expect(glossaryMarkdown({ terms: all })).toBe(
    [
      '### 1A  Lists',
      '**List** ($n$-tuple): Elements in a fixed order. $(3, 1, 3)$ is one. $(1, 3)$ is another. Not a set. [p. 5](fairuz-resource:book#page=5)',
      '**Set**: Order does not count.',
    ].join('\n\n'),
  );
});
