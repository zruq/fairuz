// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { fileOf, type Idea, ideaFinder, mapIn, mapMarkdown, plainText, sentenceOf } from './map';

const idea = (id: string, name: string, more: Partial<Idea> = {}): Idea => ({
  id,
  name,
  gist: `What ${name} is.`,
  places: [],
  ...more,
});

describe('what is saved', () => {
  it('leaves out what can’t be read, and nothing else with it', () => {
    const map = mapIn({
      ideas: [
        { id: 'a', name: 'Operator', places: [{ page: 'five' }, { page: 5, passage: { y: 2 } }] },
        { id: 'b', gist: 'It has no name.' },
        idea('c', 'Eigenvalue'),
      ],
      links: [
        { from: 'a', to: 'c', says: 'can have an' },
        { from: 'a', to: 'b', says: 'leads nowhere' },
        { from: 'c', to: 'c', says: 'is itself' },
      ],
      upTo: 'the end',
    });
    expect(map).toEqual({
      ideas: [
        { id: 'a', name: 'Operator', gist: '', places: [{ page: 5 }] },
        idea('c', 'Eigenvalue'),
      ],
      links: [{ from: 'a', to: 'c', says: 'can have an' }],
    });
  });

  it('has one link between two ideas, the last one', () => {
    const { links } = mapIn({
      ideas: [idea('a', 'A'), idea('b', 'B')],
      links: [
        { from: 'a', to: 'b', says: 'gives' },
        { from: 'b', to: 'a', says: 'comes from' },
      ],
    });
    expect(links).toEqual([{ from: 'b', to: 'a', says: 'comes from' }]);
  });

  it('is an empty map where there is nothing', () => {
    for (const data of [null, {}, { ideas: 'none' }]) {
      expect(mapIn(data)).toEqual({ ideas: [], links: [] });
    }
  });
});

describe('names', () => {
  const find = (names: string[], name: string) => {
    const found = ideaFinder(names.map((one, i) => idea(`${i}`, one)))(name);
    return found && [found.idea.name, found.by];
  };

  it.each([
    ['Eigenvalue', ['Eigenvalue', 'written']],
    ['eigenvalue', ['Eigenvalue', 'capitals']],
    ['Eigen  value', undefined],
    ['Théorème', ['Theoreme', 'like']],
    ['Vector spaces', ['Vector space', 'like']],
    ['Operator', undefined],
  ])('are found: %s', (name, found) => {
    expect(find(['Eigenvalue', 'Theoreme', 'Vector space'], name)).toEqual(found);
  });

  it.each([
    ['C', 'C++'],
    ['$T$', '$t$'],
    ['$\\sigma$', '$\\Sigma$'],
    ['$\\mathbb{R}^+$', '$\\mathbb{R}^-$'],
    ['Damage', 'Damages'],
    ['Robert', 'Roberts'],
    ['حسين', 'الحسين'],
    ['$l^p$ spaces', '$L^p$ spaces'],
    ['$\\sigma$-algebra', '$\\Sigma$-algebra'],
    ['P = NP', 'P ≠ NP'],
    ['Péché', 'Pêche'],
  ])('tell %s and %s apart', (a, b) => {
    expect(find([a, b], a)).toEqual([a, 'written']);
    expect(find([a, b], b)).toEqual([b, 'written']);
    expect(find([a], b)?.[1] ?? 'like').toBe('like');
  });

  it.each([
    ['Euler’s formula', "Euler's formula"],
    ['Cauchy–Schwarz', 'Cauchy-Schwarz'],
    ['Order −1', 'Order -1'],
    ['«\u00a0moi\u00a0»', '"moi"'],
    ['‹ moi ›', '“moi”'],
  ])('are one with other quotes and dashes: %s and %s', (a, b) => {
    expect(find([a], b)).toEqual([a, 'written']);
    expect(find([b], a)).toEqual([b, 'written']);
    expect(find([a, b], b)).toEqual([b, 'written']);
  });

  it('are the same however a formula is typeset, and none when two could be meant', () => {
    expect(find(['$\\mathbf{F}^n$'], '$F^n$')).toEqual(['$\\mathbf{F}^n$', 'written']);
    expect(find(['Damage', 'Damages'], 'DAMAGES')).toEqual(['Damages', 'capitals']);
    expect(plainText('**Dual** of $\\mathcal{L}(V)$')).toBe('Dual of L(V)');
  });
});

it('is of the file that most ideas come in with', () => {
  const at = (fileId: string) => ({ places: [{ fileId, page: 1 }] });
  expect(
    fileOf({ ideas: [idea('a', 'A', at('x')), idea('b', 'B', at('y')), idea('c', 'C', at('y'))] }),
  ).toBe('y');
  expect(fileOf({ ideas: [idea('a', 'A')] })).toBeUndefined();
});

it('reads as sentences', () => {
  const map = {
    ideas: [
      idea('a', 'Eigenvalue', { places: [{ fileId: 'book', page: 134 }] }),
      idea('b', 'Eigenvector'),
    ],
    links: [
      { from: 'a', to: 'b', says: 'belongs to a nonzero', place: { fileId: 'book', page: 135 } },
    ],
  };
  expect(sentenceOf(map, map.links[0]!)).toBe(
    '**Eigenvalue** belongs to a nonzero **Eigenvector**',
  );
  const text = mapMarkdown(map);
  expect(text).toContain('- **Eigenvector**: What Eigenvector is.');
  expect(text).toMatch(/\*\*Eigenvalue\*\* \(\[p\. 134\]\([^)]*book[^)]*\)\): What/);
  expect(text).toMatch(/## How they connect\n\n- \*\*Eigenvalue\*\* belongs to a nonzero/);
});

it('says up to where a story goes, for a tutor that has not heard of it', () => {
  const map = { ideas: [idea('a', 'Fahmi')], links: [], upTo: { fileId: 'book', page: 180 } };
  expect(mapMarkdown(map)).toMatch(/^Holds nothing from after \[p\. 180\]/);
});
