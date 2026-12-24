// @vitest-environment jsdom
import { foldQuery } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { layNothingOut, tintsOf } from '../plugins/testing/window.tsx';
import {
  type FoundOnScreen,
  NOTHING_FOUND,
  placesAfter,
  ScreenSearch,
  selectedIn,
} from './find-on-screen.ts';
import { renderRichInline } from './rich-text.ts';

let open: ScreenSearch[];
beforeEach(() => {
  open = [];
  layNothingOut();
});
afterEach(() => {
  for (const search of open) search.end();
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function page(html: string): HTMLElement {
  const root = document.body.appendChild(document.createElement('div'));
  root.innerHTML = html;
  return root;
}

function searchIn(root: Element, query: string) {
  let found: FoundOnScreen = NOTHING_FOUND;
  const search = new ScreenSearch(root, (next) => {
    found = next;
  });
  open.push(search);
  search.look(foldQuery(query));
  return {
    search,
    /** “2 of 5”, and the match itself. */
    now: () => `${found.position} of ${found.total}: ${search.shown?.toString() ?? '–'}`,
    /** The observer of the page has told what changed. */
    changed: () => Promise.resolve(),
  };
}

const found = (html: string, query: string): string[] => {
  const root = page(html);
  const { search } = searchIn(root, query);
  const words = tintsOf('found').map(String);
  search.end();
  root.remove();
  return words;
};

describe('what is found', () => {
  it('is compared as in a file: without accents, capitals and vowel marks', () => {
    expect(found('<p>Le Théorème, un THEOREME</p>', 'theoreme')).toEqual(['Théorème', 'THEOREME']);
    expect(found('<p>قرأ كِتَابًا ثم الكتاب</p>', 'كتاب')).toEqual(['كِتَاب', 'كتاب']);
    expect(found('<p>finite: ﬁnite, a sub-group</p>', 'finite')).toEqual(['finite', 'ﬁnite']);
    expect(found('<p>finite: ﬁnite, a sub-group</p>', 'subgroup')).toEqual(['sub-group']);
  });

  it('goes over marks and links, and over a line break, but not into the next paragraph', () => {
    const page = `<p>one <b>tw</b>o <a href="#x">three</a></p><p>four</p>
      <ul><li><p>five</p></li><li><p>six</p></li></ul><p>seven<br>eight</p>`;
    expect(found(page, 'one two thr')).toEqual(['one two thr']);
    expect(found(page, 'three four')).toEqual([]);
    expect(found(page, 'threefour')).toEqual([]);
    expect(found(page, 'five six')).toEqual([]);
    expect(found(page, 'seven eight')).toEqual(['seveneight']);
  });

  it('is looked for in tables and code, each cell by itself', () => {
    const page = `<table><tr><th><p>cell</p></th><td><p>wall</p></td></tr></table>
      <pre><code>def f(x):\n    return x</code></pre>`;
    expect(found(page, 'wall')).toEqual(['wall']);
    expect(found(page, 'cell wall')).toEqual([]);
    expect(found(page, 'return x')).toEqual(['return x']);
  });

  it('is what is seen of a formula, not how it is written', () => {
    const page = `<p>The value ${renderRichInline('$\\lambda = \\frac{dy}{dx}$')} of f, by ${renderRichInline('$\\sin x$')}.</p>`;
    expect(found(page, 'λ')).toEqual(['λ']);
    expect(found(page, 'value λ')).toHaveLength(1);
    expect(found(page, 'sin x.')).toHaveLength(1);
    expect(found(page, 'dy')).toEqual(['dy']);
    expect(found(page, 'dydx')).toEqual([]);
    expect(found(page, 'dxdy')).toEqual([]);
    expect(found(page, 'lambda')).toEqual([]);
    expect(found(page, 'frac')).toEqual([]);
  });

  it('is no name of a button in an editor, but a caption is, and what a diagram says', () => {
    const page = `<p>Diagram</p><div contenteditable="false"><span>Diagram</span><button>Edit</button>
      <div data-words><svg><text>Alice</text><text>Bob</text></svg></div>
      <figcaption><span data-under-field data-words>An edited picture</span><input value="An edited picture"></figcaption></div>`;
    expect(found(page, 'diagram')).toHaveLength(1);
    expect(found(page, 'edit')).toEqual(['edit']);
    expect(found(page, 'bob')).toEqual(['Bob']);
    expect(found(page, 'alicebob')).toEqual([]);
  });

  it('stops at more than anybody goes through', () => {
    const { now } = searchIn(page(`<p>${'a '.repeat(6000)}</p>`), 'a');
    expect(now()).toBe('1 of 5000: a');
  });
});

describe('going from one match to the next', () => {
  it('goes round, and starts from the same place again with other words', () => {
    const { search, now } = searchIn(page('<p>car, cat, cart, care</p>'), 'ca');
    expect(now()).toBe('1 of 4: ca');
    search.look('cat');
    expect(now()).toBe('1 of 1: cat');
    search.look('car');
    expect(now()).toBe('1 of 3: car');
    search.step(-1);
    expect(now()).toBe('3 of 3: car');
    search.step(1);
    search.step(1);
    expect(now()).toBe('2 of 3: car');
    // They stepped there, so this is where they are now.
    search.look('ca');
    expect(now()).toBe('3 of 4: ca');
    search.look('');
    expect(now()).toBe('0 of 0: –');
  });

  it('starts at what was selected', () => {
    const root = page('<p>one cat</p><p>two <b>cats</b> and one <i>c</i>at more</p>');
    const words = root.querySelector('b')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(words, 0, words, 3);
    const selected = selectedIn(root)!;
    expect(selected.words).toBe('cat');
    const { search, now } = searchIn(root, '');
    search.startAt(selected.range);
    search.look('cat');
    expect(now()).toBe('2 of 3: cat');
  });
});

describe('a text that changes', () => {
  it('keeps the match that is shown, whatever is written before and after it', async () => {
    const root = page('<p>a cat</p><p>the cat</p><p>cats</p>');
    const { search, now, changed } = searchIn(root, 'cat');
    search.step(1);
    root.prepend(...page('<p>A cat to begin with.</p>').children);
    await changed();
    expect(now()).toBe('3 of 4: cat');
    // The whole paragraph is drawn anew, as an editor may do.
    root.children[2]!.innerHTML = 'the <b>cat</b>!';
    await changed();
    root.append('and a cat');
    await changed();
    expect(now()).toBe('3 of 5: cat');
    expect(tintsOf('found')).toHaveLength(5);
    expect(tintsOf('found-now').map(String)).toEqual(['cat']);
  });

  it('goes on after a match that was corrected, without leaving one out', async () => {
    const root = page('<p>teh one, teh two, teh three</p>');
    const { search, now, changed } = searchIn(root, 'teh');
    search.step(1);
    const text = root.querySelector('p')!.firstChild as Text;
    text.replaceData(9, 3, 'the');
    await changed();
    expect(now()).toBe('0 of 2: –');
    search.step(1);
    expect(now()).toBe('2 of 2: teh');
    text.replaceData(18, 3, 'the');
    await changed();
    search.step(-1);
    expect(now()).toBe('1 of 1: teh');
  });

  it('finds what is written while it is open, and does not go there', async () => {
    const root = page('<p>nothing</p><p></p>');
    const { search, now, changed } = searchIn(root, 'cat');
    expect(now()).toBe('0 of 0: –');
    root.lastElementChild!.textContent = 'a cat';
    await changed();
    expect(now()).toBe('0 of 1: –');
    search.step(1);
    expect(now()).toBe('1 of 1: cat');
  });

  it('knows where a place is after a change', () => {
    const at = (before: string, after: string, place: number) => placesAfter(before, after)(place);
    expect(at('a cat', 'a black cat', 2)).toBe(8);
    expect(at('a cat', 'a cats', 2)).toBe(2);
    expect(at('a cat sat', 'a sat', 6)).toBe(2);
    expect(at('', 'a', 0)).toBe(1);
  });
});

it('tints two texts at once, each for itself', () => {
  const first = searchIn(page('<p>a cat and a dog</p>'), 'cat');
  const second = searchIn(page('<p>dogs</p>'), 'dog');
  expect(tintsOf('found').map(String)).toEqual(['cat', 'dog']);
  expect(tintsOf('found-now').map(String)).toEqual(['cat', 'dog']);
  first.search.look('dog');
  first.search.end();
  expect(tintsOf('found').map(String)).toEqual(['dog']);
  second.search.end();
  expect(tintsOf('found')).toEqual([]);
  expect(tintsOf('found-now')).toEqual([]);
});

describe('what is selected', () => {
  const select = (root: Element, from: Node, start: number, to: Node, end: number) => {
    document.getSelection()!.setBaseAndExtent(from, start, to, end);
    return selectedIn(root)?.words;
  };

  it('is looked for when it is a few words of one paragraph', () => {
    const root = page(`<p>The <b>cell</b> has a wall.</p><p>${'long '.repeat(20)}</p>`);
    const [first, second] = root.children as unknown as [Element, Element];
    expect(select(root, first.firstChild!, 0, first.lastChild!, 4)).toBe('The cell has');
    // As three clicks select it.
    expect(select(root, first.firstChild!, 0, second, 0)).toBe('The cell has a wall.');
    expect(select(root, first.lastChild!, 0, second.firstChild!, 4)).toBeUndefined();
    expect(select(root, second.firstChild!, 0, second.firstChild!, 80)).toBeUndefined();
    expect(select(root, first.firstChild!, 1, first.firstChild!, 1)).toBeUndefined();
    expect(select(second, first.firstChild!, 0, first.lastChild!, 4)).toBeUndefined();
  });

  it('can be in a caption', () => {
    const root = page(
      '<p>x</p><span data-under-field data-words>A red cell</span><input value="A red cell">',
    );
    const field = root.querySelector('input')!;
    field.focus();
    field.setSelectionRange(2, 5);
    expect(selectedIn(root)).toMatchObject({ words: 'red' });
  });
});
