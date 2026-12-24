import { expect, it } from 'vite-plus/test';
import { PageSorter } from './page-reader/page-kinds.ts';

const ENGLISH =
  'Every group has exactly one identity element and every element of such a group has one inverse there, which follows from the definition given before this theorem about sets.';
const FRENCH =
  'Tout groupe possède un unique élément neutre et chaque élément du groupe a un seul inverse, ce qui suit de la définition donnée avant ce théorème sur les ensembles.';
const ARABIC =
  'لكل زمرة عنصر محايد وحيد ولكل عنصر من عناصرها مقلوب واحد فقط، وهذا ينتج من التعريف الذي أعطي قبل هذه المبرهنة عن المجموعات المزودة بقانون تركيب داخلي وتجميعي.';
const scramble = (text: string) =>
  Array.from(text, (char) =>
    /[a-z]/.test(char) ? String.fromCharCode(((char.charCodeAt(0) * 7) % 26) + 97) : char,
  ).join('');

function sorted(texts: readonly string[]) {
  const sorter = new PageSorter();
  texts.forEach((text, i) => {
    if (text) sorter.add(i + 1, text, text.replaceAll(/\s/g, '').length);
  });
  return sorter.sorted();
}
const own = (text: string, i: number) => `${text} ${'abcdefghijkl'[i]}${'mnopqrstuvwx'[i]}`;

it('tells pages with other letters apart, and not pages about other things', async () => {
  const texts = [
    ...Array.from({ length: 5 }, (_, i) => own(ENGLISH, i)),
    ...Array.from({ length: 4 }, (_, i) => own(scramble(ENGLISH), i)),
    ...Array.from({ length: 3 }, (_, i) => own(ARABIC, i)),
    own(FRENCH, 8),
  ];
  const { kinds } = await sorted(texts);
  const kindOf = (page: number) => kinds.findIndex(({ pageNums }) => pageNums.includes(page));
  expect(new Set([1, 2, 3, 4, 5].map(kindOf)).size).toBe(1);
  expect(new Set([6, 7, 8, 9].map(kindOf)).size).toBe(1);
  expect(new Set([10, 11, 12].map(kindOf)).size).toBe(1);
  expect(new Set([kindOf(1), kindOf(6), kindOf(10)]).size).toBe(3);
  expect(kindOf(13)).toBe(kindOf(1));
});

it('puts a page of a few words with those it is like', async () => {
  const { kinds, littleText } = await sorted([
    ...Array.from({ length: 3 }, (_, i) => own(ENGLISH, i)),
    ...Array.from({ length: 3 }, (_, i) => own(scramble(ENGLISH), i)),
    scramble('one inverse there'),
  ]);
  expect(kinds.find(({ pageNums }) => pageNums.includes(7))?.pageNums).toContain(4);
  expect([...littleText]).toEqual([7]);
});

it('knows a stamp by the pages it is on, whatever number it has on each', async () => {
  const { kinds, stamped } = await sorted([
    'Downloaded from a library on 1 May',
    'Downloaded from a library on 2 May',
    'Downloaded from a library on 3 May',
    own(ENGLISH, 0),
  ]);
  expect(stamped).toEqual(new Set([1, 2, 3]));
  expect(kinds.map(({ pageNums }) => pageNums)).toEqual([[4]]);
});

it('takes pages in a script that is not read for one kind, whatever letters each has', async () => {
  const chinese = (i: number) =>
    Array.from({ length: 200 }, (_, at) =>
      String.fromCodePoint(0x4e00 + ((i * 997 + at * 31) % 20_000)),
    ).join('');
  const { kinds } = await sorted([
    ...Array.from({ length: 30 }, (_, i) => chinese(i)),
    ...Array.from({ length: 4 }, (_, i) => own(ENGLISH, i)),
    // Mostly English, with a few names in it.
    `${ENGLISH} Перельман и Колмогоров`,
  ]);
  expect(kinds.map(({ pageNums, isForeign }) => [pageNums.length, isForeign])).toEqual([
    [30, true],
    [5, false],
  ]);
});

it('comes to an end with a file whose pages are all of another kind', async () => {
  const page = (i: number) =>
    Array.from({ length: 1500 }, (_, at) =>
      String.fromCodePoint(0x2200 + ((i * 1511 + at) % 40_000)),
    ).join('');
  const started = performance.now();
  const { kinds } = await sorted(Array.from({ length: 1500 }, (_, i) => page(i)));
  expect(kinds.length).toBeLessThanOrEqual(64);
  expect(kinds.reduce((sum, { pageNums }) => sum + pageNums.length, 0)).toBe(1500);
  expect(performance.now() - started).toBeLessThan(15_000);
});
