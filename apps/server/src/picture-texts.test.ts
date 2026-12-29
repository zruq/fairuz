import type { Resource } from '@fairuz/contracts';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as pause } from 'node:timers/promises';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import {
  FileNotReadableError,
  findParts,
  PageReader,
  ReaderEndedError,
  type PdfFile,
  type PictureReader,
  ReaderBrokenError,
} from './page-reader/page-reader.ts';
import type { ReadRequest, ReadWith } from './page-reader/protocol.ts';
import {
  agreementOf,
  charsOf,
  seenPage,
  textIn,
  textOf,
  unclearLines,
  withArabicLines,
} from './page-reader/seen-page.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { searchProject } from './search/project-search.ts';
import { drawnPdf, textPdf } from './test-pdf.ts';
import { closedAfterTest, createTestDir, removeTestDir } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

/** Rows of Tesseract's table for a line of words, ten dots a letter, on a page of 1000 × 1000. */
type Word = [text: string, confidence: number, x?: number, y?: number];
function lineOf(
  number: number,
  words: readonly Word[],
  { block = 1, isOnText = true } = {},
): string {
  const y = number * 20;
  let next = 100;
  const placed = words.map(([text, confidence, x = next, wordY = y]) => {
    next = x + text.length * 10 + 10;
    return { text, confidence, x, y: wordY, width: text.length * 10 };
  });
  const left = placed[0]?.x ?? 0;
  const width = Math.max(...placed.map((word) => word.x + word.width)) - left;
  return [
    ['4', '1', block, '1', number, 0, left, y, width, 15, -1, ''],
    ...placed.map(({ text, confidence, ...word }, i) => {
      const place = [word.x, word.y, word.width, 15];
      return ['5', '1', block, '1', number, i + 1, ...place, confidence, text, isOnText ? 1 : 0];
    }),
  ]
    .map((cells) => cells.join('\t'))
    .join('\n');
}
/** What the reader makes of a page with these lines, where the file has a text for them or not. */
const table = (lines: readonly string[], confidence = 95, isOnText = true) =>
  lines
    .map((line, i) =>
      lineOf(
        i + 1,
        line.split(' ').map((word): Word => [word, confidence]),
        { isOnText },
      ),
    )
    .join('\n');
const beside = (lines: readonly string[]) => table(lines, 95, false);
const SIZE = { width: 1000, height: 1000 };
const seen = (lines: readonly string[], confidence?: number) =>
  seenPage(table(lines, confidence), SIZE);

describe('what was seen on a page', () => {
  it('is its words with their places, line by line', () => {
    expect(seen(['A group is', 'a set.']).lines).toEqual([
      [
        ['A', 0.1, 0.02, 0.01, 0.015],
        ['group', 0.12, 0.02, 0.05, 0.015],
        ['is', 0.18, 0.02, 0.02, 0.015],
      ],
      [
        ['a', 0.1, 0.04, 0.01, 0.015],
        ['set.', 0.12, 0.04, 0.04, 0.015],
      ],
    ]);
  });

  it('gives the words of a line one height, along a line that is not level too', () => {
    const sloping = lineOf(5, [
      ['up', 95, 100, 100],
      ['to', 95, 200, 104],
      ['it', 95, 300, 108],
    ]);
    const [line] = seenPage(sloping, SIZE).lines;
    expect(line?.map(([, , y, , height]) => [y, height])).toEqual(Array(3).fill([0.1, 0.023]));
  });

  it('leaves out what is hardly a word, and what is not one', () => {
    const page = seenPage(
      lineOf(1, [
        ['field', 95],
        ['|~', 8],
        [' ', 95],
      ]),
      SIZE,
    );
    expect(page.lines).toEqual([[['field', 0.1, 0.02, 0.05, 0.015]]]);
    // Signs do not count against the page.
    expect(page.confidence).toBe(95);
  });

  it('keeps a word it is unsure of in a clear line, so that the text has no holes', () => {
    const line = (...sure: number[]) =>
      seenPage(
        lineOf(
          1,
          sure.map((of): Word => ['field', of]),
        ),
        SIZE,
      ).lines;
    expect(line(95, 20, 95)[0]).toHaveLength(3);
    expect(line(40, 20, 10)[0]).toHaveLength(1);
    expect(line(20, 10)).toEqual([]);
  });

  it('takes the lines that are Arabic from a second reading, and leaves formulas', () => {
    const page = seenPage(
      [
        lineOf(1, [['Définition', 95]]),
        lineOf(2, [
          ['5yaÿl', 14],
          ['Aya', 10],
        ]),
        lineOf(3, [
          ['(ee)=', 40],
          ['x', 20],
        ]),
      ].join('\n'),
      SIZE,
    );
    const areas = unclearLines(page);
    expect(areas).toHaveLength(2);
    const again = seenPage(
      [
        lineOf(
          2,
          [
            ['تعريف', 91],
            ['الزمرة', 91],
          ],
          { block: 1 },
        ),
        lineOf(3, [['ازغ', 31]], { block: 2 }),
      ].join('\n'),
      SIZE,
    );
    const { lines, confidence } = withArabicLines(page, areas, again);
    expect(lines.map((line) => line.map(([word]) => word))).toEqual([
      ['Définition'],
      ['تعريف', 'الزمرة'],
      ['(ee)='],
    ]);
    expect(confidence).toBeGreaterThan(page.confidence);
  });

  it('puts a word together that goes on in the next line, as the text of a PDF does', () => {
    const { lines } = seen(['They commut-', 'ing with well-', 'Known']);
    expect(textOf(lines)).toBe('They commut\u0002ing with well-\nKnown');
  });

  it('knows where each letter is, from the right in Arabic', () => {
    const [first, second] = charsOf(seen(['زمرة']).lines);
    expect(first).toEqual({ text: 'ز', box: expect.objectContaining({ x: expect.closeTo(0.13) }) });
    expect(second?.box?.x).toBeCloseTo(0.12);
  });

  it('is compared with the text of the file by its clear words that stand on it', async () => {
    const page = seen(['Every group has an identity of 12']);
    expect(await agreementOf(page, 'every GROUP has: an identity')).toEqual({ clear: 4, found: 4 });
    expect(await agreementOf(page, 'group theory')).toEqual({ clear: 4, found: 1 });
    expect(await agreementOf(page, '!"# $%"')).toEqual({ clear: 4, found: 0 });
    const screenshot = [table(['A short title']), beside(PROSE)].join('\n');
    expect(await agreementOf(seenPage(screenshot, SIZE), 'A short title')).toEqual({
      clear: 2,
      found: 2,
    });
    expect(await agreementOf(seen(['Every group'], 60), '')).toEqual({ clear: 0, found: 0 });
    // Some letters were read as others that look like them, as in Kurdish.
    expect(await agreementOf(seen(['مرؤقه كان ازادي']), 'مرۆڤەکان ئازادی')).toMatchObject({
      clear: 3,
      found: 1,
    });
    expect(await agreementOf(seen(['identlty elernent']), 'identity element')).toEqual({
      clear: 2,
      found: 2,
    });
    // Letters that stand for others are not like them.
    const scrambled = Array.from(
      PROSE.join(' '),
      (char) => SCRAMBLED[char as keyof typeof SCRAMBLED] ?? char,
    ).join('');
    const { clear, found } = await agreementOf(seen(PROSE), scrambled);
    expect(found).toBeLessThan(clear / 4);
  });

  it(
    'is compared in little time and with pauses, whatever a file holds',
    { timeout: 30_000 },
    async () => {
      let seed = 1;
      const wordOf = (length: number) =>
        Array.from({ length }, () => {
          seed = (seed * 48_271) % 2_147_483_647;
          return String.fromCharCode(97 + (seed % 26));
        }).join('');
      for (const length of [24, 62]) {
        const page = seenPage(
          lineOf(
            1,
            Array.from({ length: 60 }, (): Word => [wordOf(length), 95]),
          ),
          SIZE,
        );
        const text = Array.from({ length: 30_000 }, () => wordOf(length)).join(' ');
        let longest = 0;
        let last = performance.now();
        const watch = setInterval(() => {
          longest = Math.max(longest, performance.now() - last);
          last = performance.now();
        });
        const started = performance.now();
        await agreementOf(page, text);
        clearInterval(watch);
        // A few seconds on a busy computer; without an end to it, minutes.
        expect(performance.now() - started).toBeLessThan(15_000);
        expect(longest).toBeLessThan(2_000);
      }
    },
  );

  it('can be read out in part', () => {
    const { lines } = seen(['A group is', 'a set here', 'not this']);
    expect(textIn(lines, { x: 0, y: 0, width: 0.17, height: 0.055 })).toBe('A group\na set');
  });
});

const PROSE = [
  'Every group has exactly one identity element and',
  'every element of such a group has one inverse there',
  'which follows from the definition given before this',
  'theorem about sets with an associative operation that',
  'nobody has to prove again because the book does',
];
/** The same letters on the page, others in the text. */
const SCRAMBLED = { e: 'q', a: 'z', o: 'x', i: 'j', t: 'k', n: 'v', r: 'w', s: 'y' };

type Answer = (page: number, readWith: ReadWith, onlyPictures: boolean) => string;
const arabic = 'نسمي زمرة كل مجموعة غير خالية مزودة بقانون تركيب داخلي';

/** Says of each page what the test does. */
class FakeReader implements PictureReader {
  readonly asked: Array<[page: number, readWith: ReadWith]> = [];
  private readonly answer: Answer;
  constructor(answer: Answer) {
    this.answer = answer;
  }
  async read(_: PdfFile, { pageNum, readWith, onlyPictures }: Omit<ReadRequest, 'id'>) {
    this.asked.push([pageNum, readWith]);
    await pause();
    return seenPage(this.answer(pageNum, readWith, onlyPictures), SIZE);
  }
  close() {
    return Promise.resolve();
  }
}

function setUp(reader: PictureReader) {
  const dir = createTestDir('picture-texts-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const heard: Array<number | undefined> = [];
  const open = (with_: PictureReader) =>
    new LibraryService(db, paths, new PdfiumService(), undefined, undefined, undefined, undefined, {
      reader: with_,
      onRead: (_, pageNum) => heard.push(pageNum),
    });
  const library = open(reader);
  const project = db.createProject({ name: 'Algebra' });
  const add = async (
    pdf: Buffer,
    { title = 'Book' }: { title?: string } = {},
  ): Promise<Resource> => {
    const sourcePath = join(dir, `${title}.pdf`);
    writeFileSync(sourcePath, pdf);
    const projectId = project.id;
    return library.importResource({ projectId, sourcePath, title });
  };
  const isDone = () =>
    expect.poll(() => db.nextPictureToRead(new Set()), { timeout: 50_000 }).toBeNull();
  const pagesWith = (query: string) =>
    searchProject(db, project.id, query).pages.flatMap(({ hits }) => hits.map((h) => h.pageNum));
  return { db, paths, open, library, project, add, heard, isDone, pagesWith };
}
const pages = (count: number, page: string[]) => Array.from({ length: count }, () => page);
/** No two pages of a book are the same: what is on many of them is a stamp. */
const eachWithOwn = (count: number, page: string[]) =>
  Array.from({ length: count }, (_, i) => [
    ...page,
    `chapter part ${'abcdefgh'[i % 8]}${'stuvwxyz'[Math.floor(i / 8)]}`,
  ]);
const chapter = (count: number) => eachWithOwn(count, PROSE);

describe('files whose text is wrong', () => {
  it('get the text their pages show', async () => {
    const reader = new FakeReader((page) => table([`Page ${page} is about rings`, ...PROSE]));
    const { db, library, add, isDone, pagesWith, heard } = setUp(reader);
    const { id, captureProfile } = await add(textPdf(chapter(4), '', SCRAMBLED));
    expect(captureProfile).toBe('text_first');
    expect(pagesWith('identity')).toEqual([]);
    await isDone();
    expect(db.getReadPagesState(id)).toEqual({
      pageNums: [1, 2, 3, 4],
      left: 0,
    });
    expect(pagesWith('identity')).toEqual([1, 2, 3, 4]);
    expect(await library.pageTexts(id)(3)).toContain('Page 3 is about rings');
    // Highlights and what the tutor shows go by it too.
    const mark = { pageNum: 2, firstWords: 'is about rings' };
    expect(await library.findMark(id, mark)).toMatchObject({
      spot: { pageNum: 2, spot: { boxes: [{ y: 0.02, height: expect.closeTo(0.015) }] } },
    });
    expect(await library.findSearchMatches(id, 2, 'rings')).toHaveLength(1);
    // From now on the tutor also looks at what it reads there.
    expect(db.getResource(id)?.captureProfile).toBe('vision_first');
    // The first is that this is known.
    expect(heard).toEqual([undefined, 1, 2, 3, 4]);
    await library.close();
    // The file's own text is read again when a new Fairuz takes it apart differently.
    db.addPageTexts(id, [{ pageNum: 3, text: 'kjy yxvj' }]);
    expect(db.getPageText(id, 3)).toContain('Page 3 is about rings');
  });

  it('are known also when there is not a letter in it', async () => {
    const signs = Object.fromEntries(
      Array.from('abcdefghijklmnopqrstuvwxyzEWT', (letter, i) => [
        letter,
        String.fromCharCode(33 + i),
      ]),
    );
    const { db, library, add, isDone, pagesWith } = setUp(new FakeReader(() => table(PROSE)));
    for (const [title, page] of [
      ['Long', PROSE],
      ['Short', PROSE.slice(0, 2)],
    ] as const) {
      const { id } = await add(textPdf(eachWithOwn(6, [...page]), '', signs), { title });
      await isDone();
      expect(db.getReadPagesState(id).pageNums).toEqual([1, 2, 3, 4, 5, 6]);
      expect(db.isAddedTo(id, 1)).toBe(false);
    }
    expect(pagesWith('identity').length).toBeGreaterThan(0);
    await library.close();
  });

  it('are known by words from several pages when each has few', async () => {
    const lines = ['Rings and fields', 'come after groups'];
    const { db, library, add, isDone } = setUp(new FakeReader(() => table(lines)));
    const { id } = await add(textPdf(eachWithOwn(12, lines), '', SCRAMBLED));
    await isDone();
    expect(db.getReadPagesState(id).pageNums).toHaveLength(12);
    expect(db.isAddedTo(id, 1)).toBe(false);
    await library.close();
  });

  it('can be joined to others: the pages with right text keep it', async () => {
    const { db, library, add, isDone, pagesWith } = setUp(new FakeReader(() => table(PROSE)));
    const right = await library.pageTexts((await add(textPdf(chapter(12)), { title: 'Right' })).id)(
      1,
    );
    const scrambled = (text: string) =>
      Array.from(text, (char) => SCRAMBLED[char as keyof typeof SCRAMBLED] ?? char).join('');
    const { id } = await add(textPdf(chapter(20)), { title: 'Joined' });
    await isDone();
    // As if its first nine pages came from a file with other letters.
    db.replacePageTexts(
      id,
      chapter(20).map((lines, i) => {
        const text = lines.join('\n');
        return { pageNum: i + 1, text: i < 9 ? scrambled(text) : text };
      }),
    );
    library.readRemainingPages();
    await isDone();
    expect(db.getReadPagesState(id).pageNums).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(db.getPageText(id, 12)).toContain('chapter part');
    expect(right).toContain('chapter part');
    expect(pagesWith('identity')).toContain(3);
    // Most of the file can be read.
    expect(db.getResource(id)?.captureProfile).toBe('text_first');
    await library.close();
  });
});

/** Every page with letters of its own, as when each has its own font. */
const ownLetters = (page: number, text: string) =>
  Array.from(text, (char) =>
    /[a-z]/.test(char)
      ? String.fromCodePoint(0xc0 + ((char.codePointAt(0)! * 5 + page * 29) % 180))
      : char,
  ).join('');

it('has every page read whose text is wrong in a way of its own', async () => {
  const { db, library, add, isDone } = setUp(new FakeReader(() => table(PROSE)));
  const { id } = await add(textPdf(chapter(40)));
  await isDone();
  db.replacePageTexts(
    id,
    chapter(40).map((lines, i) => ({ pageNum: i + 1, text: ownLetters(i + 1, lines.join('\n')) })),
  );
  library.readRemainingPages();
  await isDone();
  expect(db.getReadPagesState(id).pageNums).toHaveLength(40);
  expect(db.getResource(id)?.captureProfile).toBe('vision_first');
  await library.close();
});

describe('a file of several kinds', () => {
  const kinds = (french: string[]) => [...chapter(6), ...eachWithOwn(4, french)];
  const other = [
    'zzq xkj wvv qqz jjx',
    'kkz qxq vvw zjz xxk',
    'qzz kxk jwj vqv zxz',
    'xqx zkz wjw kvk qzq',
  ];

  it('has the page the learner is on read before the other kinds are looked at', async () => {
    const reader = new FakeReader(() => table(PROSE));
    const { db, open, library, add, isDone } = setUp(reader);
    await library.close();
    const { id } = await add(textPdf(kinds([...other, ...other.map((line) => `${line} zkq`)])));
    db.recordResourceView(id, 8);
    const again = open(reader);
    again.readRemainingPages();
    await isDone();
    // One of its kind to compare, itself and the next ones; then the larger kind.
    expect(reader.asked.map(([page]) => page)).toEqual([9, 8, 9, 10, 4, 7]);
    expect(db.getReadPagesState(id).pageNums).toEqual([7, 8, 9, 10]);
    await again.close();
  });

  it('goes on where it was when the app is closed in between', async () => {
    const reader = new FakeReader(() => table(PROSE));
    const { db, open, library, add, isDone } = setUp(reader);
    await library.close();
    const { id } = await add(textPdf([...chapter(6), [''], ['']]));
    db.planPictures(id, { wrong: [1, 2, 3], isDone: false });
    db.saveReadPage(id, 1, seen(['Read before']).lines);
    const again = open(reader);
    again.readRemainingPages();
    await isDone();
    expect(db.getPageText(id, 1)).toBe('Read before');
    expect(db.getReadPagesState(id).pageNums).toEqual([1, 2, 3, 7, 8]);
    expect(db.isAddedTo(id, 2)).toBe(false);
    expect(db.getPageText(id, 5)).toContain('identity');
    await again.close();
  });
});

describe('files whose text is right', () => {
  it('keep it, and get the text of pages without any', async () => {
    const reader = new FakeReader((page) => table(page === 3 ? ['A photo of a ring'] : PROSE));
    const { db, library, add, isDone, pagesWith } = setUp(reader);
    const [one, two, three] = chapter(3);
    const { id } = await add(textPdf([one!, two!, [''], three!]));
    const before = db.getPageText(id, 1);
    await isDone();
    // The one that is a picture, and one page to compare.
    expect(reader.asked).toEqual([
      [3, 'latin'],
      [2, 'latin'],
    ]);
    expect(db.getReadPagesState(id)).toEqual({
      pageNums: [3],
      // There is a picture on it and nothing else.
      left: 0,
    });
    expect(pagesWith('photo')).toEqual([3]);
    expect(db.getPageText(id, 1)).toBe(before);
    expect(db.getResource(id)?.captureProfile).toBe('text_first');
    await library.close();
  });

  it('keep it when they begin with pages that have little of it', async () => {
    // Read by a machine, it would be a little wrong everywhere.
    const reader = new FakeReader((_, __, onlyPictures) =>
      onlyPictures ? '' : table(PROSE.map((line) => line.replaceAll('identity', 'identlty'))),
    );
    const { db, library, add, isDone, pagesWith } = setUp(reader);
    const { id, isScanned } = await add(textPdf([['A'], [''], ['B'], [''], [''], ...chapter(30)]));
    expect(isScanned).toBe(true);
    await isDone();
    expect(db.getReadPagesState(id)).toEqual({ pageNums: [], left: 0 });
    expect(pagesWith('identity').length).toBeGreaterThan(0);
    expect(db.getPageText(id, 6)).toContain('identity');
    await library.close();
  });

  it('keep it when more words are in their pictures, which are added to a short one', async () => {
    const slide = ['Cells have a membrane', 'It lets water through', 'Sugar needs a carrier'];
    const longer = [
      ...slide,
      'Salt stays outside until a channel opens for it',
      'Fat goes through the wall',
    ];
    const screenshot = ['Substance Passes Carrier Energy', ...PROSE];
    const reader = new FakeReader((page, _, onlyPictures) =>
      [table(onlyPictures ? [] : page <= 6 ? slide : longer), beside(screenshot)].join('\n'),
    );
    const { db, library, add, isDone, pagesWith } = setUp(reader);
    const { id } = await add(
      textPdf([...eachWithOwn(6, slide), ...eachWithOwn(9, longer).slice(6)]),
    );
    await isDone();
    expect(db.getPageText(id, 1)).toMatch(/^Cells have a membrane\s+It lets water through/);
    expect(db.getPageText(id, 8)).not.toContain('Substance');
    expect(db.getReadPagesState(id).pageNums).toEqual([1, 2, 3, 4, 5, 6]);
    expect(pagesWith('substance')).toContain(1);
    expect(db.getResource(id)?.captureProfile).toBe('text_first');
    await library.close();
  });

  it('is added to where a page has only a stamp or a few words', async () => {
    const stamp = 'This content was downloaded from a library on 1';
    const reader = new FakeReader((page, _, onlyPictures) =>
      table([...(onlyPictures ? [] : [`${stamp}${page}`]), `Scanned page ${page}`, ...PROSE]),
    );
    const { db, library, add, isDone, pagesWith } = setUp(reader);
    const { id } = await add(textPdf([1, 2, 3, 4].map((n) => [`${stamp}${n}`])));
    await isDone();
    expect(pagesWith('scanned')).toEqual([1, 2, 3, 4]);
    expect(db.getPageText(id, 2)).toMatch(
      /^This content was downloaded from a library on 12\s+Scanned/,
    );
    expect(await library.findSearchMatches(id, 2, 'downloaded')).toHaveLength(1);
    expect(await library.findSearchMatches(id, 2, 'scanned')).toHaveLength(1);
    await library.close();
    db.addPageTexts(id, [{ pageNum: 2, text: 'Another stamp' }]);
    expect(db.getPageText(id, 2)).toMatch(/^Another stamp\nScanned/);
  });

  it('keep it when it is in a script that is not read', async () => {
    // What the reader makes of the letters is not there, as the process says.
    const reader = new FakeReader(() => table(PROSE));
    const { db, library, add, isDone } = setUp(reader);
    for (const [title, text] of [
      [
        'Russian',
        'Каждая группа имеет ровно один нейтральный элемент, и у каждого элемента есть обратный. '.repeat(
          2,
        ),
      ],
      [
        'Chinese',
        '每个群恰好有一个单位元并且群中的每个元素都有唯一的逆元这由前面给出的定义直接推出'.repeat(
          3,
        ),
      ],
    ] as const) {
      const { id } = await add(textPdf(chapter(5)), { title });
      await isDone();
      db.replacePageTexts(
        id,
        [1, 2, 3, 4, 5].map((pageNum) => ({ pageNum, text: `${text} ${title}${pageNum}` })),
      );
      library.readRemainingPages();
      await isDone();
      expect(db.getReadPagesState(id).pageNums).toEqual([]);
      expect(db.getPageText(id, 3)).toContain(text);
    }
    await library.close();
  });

  it('keep it when it is hard to read or has no words, beside a clear picture', async () => {
    const numbers = (n: number) =>
      Array.from({ length: 20 }, (_, i) => `${n}${i}.25 ${n * 7}${i} 1024 2048 4096`);
    for (const [own, asSeen] of [
      [chapter(4), table(PROSE, 45)],
      [[1, 2, 3, 4].map(numbers), table(numbers(1))],
    ] as const) {
      const { db, library, add, isDone } = setUp(
        new FakeReader(() => [asSeen, beside(['Settings Window Help', ...PROSE])].join('\n')),
      );
      const { id } = await add(textPdf([...own]));
      const before = db.getPageText(id, 2);
      await isDone();
      expect(db.getPageText(id, 2)).toBe(before);
      expect(db.getReadPagesState(id).pageNums).toEqual([]);
      await library.close();
    }
  });
});

it('tells the tutor which pages were read off a picture', async () => {
  const reader = new FakeReader(() => table(['A photo of a ring']));
  const { db, paths, library, project, add, isDone } = setUp(reader);
  const { id } = await add(textPdf([...chapter(2), [''], ...chapter(4).slice(2)]));
  await isDone();
  const profile = new ProfileService(paths.profilePath);
  const tools = new FairuzToolExecutor({ db, paths, library, profile });
  const read = async (toPage: number) => {
    const input = { resourceId: id, pageNum: 1, toPage };
    const { output } = await tools.execute({ projectId: project.id }, 'read_pdf_page', input);
    return (output as { advisory?: string }).advisory;
  };
  expect(await read(4)).toMatch(/^On PDF pages 3 text was read off a picture/);
  expect(await read(2)).toBeUndefined();
  await library.close();
});

describe('the pages of a scan', () => {
  it('are read from where the learner is', async () => {
    const { db, library, project, add } = setUp(new FakeReader(() => ''));
    // Only what it would do next is looked at here.
    await library.close();
    const { id } = await add(textPdf(pages(9, [''])));
    db.recordResourceView(id, 5);
    const next = () => db.nextPictureToRead(new Set());
    expect(next()).toEqual({ resourceId: id, pageNum: null });
    db.planPictures(id, { adding: [1, 2, 3, 4, 5, 6, 7, 8, 9], isDone: true });
    expect(next()).toEqual({ resourceId: id, pageNum: 5 });
    // The rest of a long file waits until it is known what other files need.
    const { id: other } = await add(textPdf(pages(2, [''])), { title: 'Other' });
    expect(next()).toEqual({ resourceId: id, pageNum: 5 });
    for (const pageNum of [5, 6, 7, 8]) db.saveReadPage(id, pageNum, []);
    expect(next()).toEqual({ resourceId: other, pageNum: null });
    db.recordResourceView(id, 2);
    expect(next()).toEqual({ resourceId: id, pageNum: 2 });
    expect(db.listUnsearchablePages(project.id, id)).toMatchObject([{ notReadYet: 5 }]);
  });

  it('are read for Arabic where they have any, and faster where not', async () => {
    const isArabic = (page: number) => page === 2 || page === 3;
    const reader = new FakeReader((page, readWith) =>
      isArabic(page)
        ? table([arabic], readWith === 'both' ? 92 : 30)
        : table(PROSE, readWith === 'both' ? 91 : 90),
    );
    const { db, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(5, [''])));
    await isDone();
    expect(db.getReadPagesState(id).pageNums).toEqual([1, 2, 3, 4, 5]);
    expect(db.getPageText(id, 2)).toContain('زمرة');
    expect(reader.asked).toEqual([
      [1, 'latin'],
      [2, 'latin'],
      [2, 'both'],
      [3, 'both'],
      [4, 'both'],
      [5, 'latin'],
    ]);
    await library.close();
  });

  it('stay pictures when nothing on them can be read, and are then read only once each', async () => {
    const reader = new FakeReader(() => table(PROSE, 40));
    const { db, library, project, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(60, [''])));
    await isDone();
    expect(db.getReadPagesState(id)).toEqual({ pageNums: [], left: 0 });
    expect(db.listUnsearchablePages(project.id)).toMatchObject([
      { notReadYet: 0, withoutText: 60 },
    ]);
    expect(reader.asked).toHaveLength(63);
    await library.close();
  });

  it('are read wherever they are among others that cannot be', async () => {
    const isPrinted = (page: number) => page > 8 && page % 5 === 3;
    const reader = new FakeReader((page) => table(PROSE, isPrinted(page) ? 95 : 40));
    const { db, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(40, [''])));
    await isDone();
    expect(db.getReadPagesState(id).pageNums).toEqual([13, 18, 23, 28, 33, 38]);
    await library.close();
  });

  it('are all read when only the first ones are drawings', async () => {
    const reader = new FakeReader((page) => table(PROSE, page <= 10 ? 40 : 95));
    const { db, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(30, [''])));
    await isDone();
    expect(db.getReadPagesState(id).pageNums).toHaveLength(20);
    await library.close();
  });
});

describe('when reading fails', () => {
  it('goes on with the other pages, and tries that one once more', async () => {
    let tries = 0;
    const reader = new FakeReader((page) => {
      if (page === 2) throw new Error('damaged');
      if (page === 4 && ++tries === 1) throw new Error('busy');
      return table(PROSE);
    });
    const { db, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(6, [''])));
    await isDone();
    expect(db.getReadPagesState(id)).toEqual({
      pageNums: [1, 3, 4, 5, 6],
      left: 0,
    });
    expect(reader.asked.filter(([page]) => page === 2)).toHaveLength(2);
    await library.close();
  });

  it('leaves a file alone whose pages never come to an end', async () => {
    const reader = new FakeReader(() => {
      throw new Error('took too long');
    });
    const { db, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(40, [''])));
    await isDone();
    expect(reader.asked).toHaveLength(5);
    expect(db.getReadPagesState(id)).toEqual({ pageNums: [], left: 0 });
    await library.close();
  });

  it('leaves one page out with which the process ends', async () => {
    const reader = new FakeReader((page) => {
      if (page === 3) throw new ReaderEndedError('ended');
      return table(PROSE);
    });
    const { db, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(6, [''])));
    await isDone();
    expect(db.getReadPagesState(id)).toEqual({
      pageNums: [1, 2, 4, 5, 6],
      left: 0,
    });
    await library.close();
  });

  it('blames no page when the process ends with each, and goes on when that has passed', async () => {
    let isShort = true;
    const reader = new FakeReader(() => {
      if (isShort) throw new ReaderEndedError('too little memory');
      return table(PROSE);
    });
    const { db, open, library, add, isDone } = setUp(reader);
    await library.close();
    const files = [];
    for (const title of ['One', 'Two']) files.push(await add(textPdf(pages(20, [''])), { title }));
    const again = open(reader);
    again.readRemainingPages();
    // Three pages of each.
    await expect.poll(() => reader.asked.length).toBe(6);
    for (const { id } of files) expect(db.getReadPagesState(id).left).toBe(20);
    isShort = false;
    again.readRemainingPages();
    await isDone();
    for (const { id } of files) expect(db.getReadPagesState(id).pageNums).toHaveLength(20);
    await again.close();
  });

  it('decides nothing about a text while pages cannot be compared with it', async () => {
    let isBusy = true;
    const reader = new FakeReader((page) => {
      if (isBusy) throw page < 3 ? new FileNotReadableError('gone') : new Error('busy');
      return table(PROSE);
    });
    const { db, open, library, add, isDone } = setUp(reader);
    await library.close();
    const { id } = await add(textPdf(chapter(6), '', SCRAMBLED));
    const again = open(reader);
    again.readRemainingPages();
    await expect.poll(() => reader.asked.length).toBe(2);
    await pause();
    expect(db.nextPictureToRead(new Set())).toEqual({ resourceId: id, pageNum: null });
    isBusy = false;
    again.readRemainingPages();
    await isDone();
    expect(db.getReadPagesState(id).pageNums).toEqual([1, 2, 3, 4, 5, 6]);
    await again.close();
  });

  it('blames no page when a part of Fairuz is missing', async () => {
    const reader = new FakeReader(() => {
      throw new ReaderBrokenError('no models');
    });
    const { db, open, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(3, [''])));
    await expect.poll(() => reader.asked.length).toBe(1);
    await library.close();
    expect(db.getReadPagesState(id).left).toBe(3);
    // The next start has it.
    const later = open(new FakeReader(() => table(PROSE)));
    later.readRemainingPages();
    await isDone();
    expect(db.getReadPagesState(id).pageNums).toEqual([1, 2, 3]);
    await later.close();
  });

  it('keeps nothing of a file that was deleted meanwhile', async () => {
    let change = () => {};
    const reader = new FakeReader((page) => {
      if (page === 2) change();
      return table(PROSE);
    });
    const { db, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf(pages(3, [''])));
    change = () => void db.deleteResource(id);
    await isDone();
    expect(db.getReadPagesState(id)).toEqual({ pageNums: [], left: 0 });
    await library.close();
  });

  it('shows the other pages when what is stored of one is damaged', async () => {
    const { db, library, add, isDone } = setUp(new FakeReader(() => table(PROSE)));
    const { id } = await add(textPdf(pages(3, [''])));
    await isDone();
    db.db.prepare("UPDATE read_pages SET lines = x'0102' WHERE page_num = 2").run();
    expect(db.getReadPages(id, [1, 2, 3]).map(({ pageNum }) => pageNum)).toEqual([1, 3]);
    await library.close();
  });
});

describe('the process that reads', { timeout: 90_000 }, () => {
  it('reads a scrambled PDF', async () => {
    const { db, library, add, isDone, pagesWith } = setUp(new PageReader());
    const { id } = await add(
      textPdf([PROSE, ['Rings and fields come later'], PROSE], '', SCRAMBLED),
    );
    await isDone();
    expect(pagesWith('inverse')).toEqual([1, 3]);
    expect(await library.pageTexts(id)(2)).toBe('Rings and fields come later');
    // On the word itself: 60 points from the left of 600, where the line begins.
    const [found] = await library.findSearchMatches(id, 2, 'rings');
    expect(found).toMatchObject({ in: 'page', bbox: { x: expect.closeTo(0.1, 1) } });
    expect(db.isAddedTo(id, 1)).toBe(false);
    await library.close();
  });

  const fileOf = (pdf: Buffer) => {
    const dir = createTestDir('page-reader-');
    dirs.push(dir);
    const path = join(dir, 'file.pdf');
    writeFileSync(path, pdf);
    return { path, sha256: createHash('sha256').update(pdf).digest('hex') };
  };
  const page = { pageNum: 1, readWith: 'latin', onlyPictures: false } as const;

  it('leaves out the text a page has when only its pictures are asked for', async () => {
    const reader = new PageReader();
    const file = fileOf(textPdf([PROSE]));
    expect((await reader.read(file, page)).words).toContain('identity');
    expect((await reader.read(file, { ...page, onlyPictures: true })).words).toEqual([]);
    await reader.close();
  });

  it('says which words stand where the file has a text it can read', async () => {
    const reader = new PageReader();
    const wordsOnText = async (pdf: Buffer) => (await reader.read(fileOf(pdf), page)).sureOnText;
    expect(await wordsOnText(textPdf([PROSE]))).toContain('identity');
    const russian = Object.fromEntries(
      Array.from('abcdefghijklmnopqrstuvwxyz', (letter, i) => [
        letter,
        String.fromCharCode(0x430 + i),
      ]),
    );
    expect(await wordsOnText(textPdf([PROSE], '', russian))).toEqual([]);
    // A word with a letter in it that is not known can only be read wrong. Not one beside it.
    const some = await wordsOnText(textPdf([PROSE], '', { y: 'ێ' }));
    expect(some).toContain('group');
    expect(some).not.toContain('identity');
    // Nor does a file that says nothing about its letters have no text.
    expect(await wordsOnText(textPdf([PROSE], '', { y: '\u0000' }))).toContain('identity');
    await reader.close();
  });

  it('reads single lines of a page', async () => {
    const reader = new PageReader();
    const file = fileOf(textPdf([PROSE]));
    const whole = await reader.read(file, page);
    const areas = [whole.raw[1]!.area, whole.raw[3]!.area];
    const some = await reader.read(file, { ...page, readWith: 'both', areas });
    expect(some.raw.map(({ block }) => block)).toEqual([1, 2]);
    expect(some.lines.map((line) => line.map(([word]) => word).join(' '))).toEqual([
      PROSE[1],
      PROSE[3],
    ]);
    // In the same place as on the whole page.
    expect(some.lines[0]?.[0]?.[1]).toBeCloseTo(whole.lines[1]![0]![1], 2);
    await reader.close();
  });

  it('reads what is written in a shaded box', async () => {
    const words = PROSE.map((line, i): [number, number, string] => [80, 700 - i * 20, line]);
    const reader = new PageReader();
    const shaded = fileOf(drawnPdf([{ grey: [[60, 560, 480, 180]], words }]));
    expect((await reader.read(shaded, page)).words).toContain('identity');
    await reader.close();
  });

  /** A page that never comes to an end: each of these is painted over the whole of it. */
  const HEAVY: Parameters<typeof drawnPdf>[0][number] = {
    strokes: Array.from({ length: 200_000 }, () => [0, 0, 600, 800]),
  };

  it('is ended with a page that never comes to an end, and reads the next file', async () => {
    // The time a page gets goes on only below, however long the process takes to start.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
    const reader = new PageReader({ timeoutMs: 60_000 });
    const reading = expect(reader.read(fileOf(drawnPdf([HEAVY])), page)).rejects.toThrow(
      'took too long',
    );
    await expect
      .poll(() => (reader as unknown as { running: { isOpen: boolean } | null }).running?.isOpen, {
        timeout: 30_000,
      })
      .toBe(true);
    vi.advanceTimersByTime(60_000);
    await reading;
    expect((await reader.read(fileOf(textPdf([PROSE])), page)).words).toContain('identity');
    await reader.close();
  });

  it('ends by itself when the server is gone', async () => {
    const file = fileOf(drawnPdf([{}, HEAVY]));
    // The server waits for the first page for as long as the process takes to start. After that page
    // the process is at the second at once, and hears nothing while it is.
    const script = `
      const { PageReader } = await import(${JSON.stringify(new URL('./page-reader/page-reader.ts', import.meta.url).href)});
      const { setTimeout: after } = globalThis;
      globalThis.setTimeout = () => ({ unref: () => {} });
      const reader = new PageReader({ timeoutMs: 8_000 });
      const page = ${JSON.stringify(page)};
      await reader.read(${JSON.stringify(file)}, page);
      reader.read(${JSON.stringify(file)}, { ...page, pageNum: 2 }).catch(() => {});
      after(() => console.log(reader.running.child.pid), 500);
    `;
    const server = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', script]);
    const [line] = (await once(server.stdout, 'data')) as [Buffer];
    const pid = Number(line.toString());
    expect(pid).toBeGreaterThan(0);
    server.kill('SIGKILL');
    const isRunning = () => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    expect(isRunning()).toBe(true);
    await expect.poll(isRunning, { timeout: 30_000, interval: 500 }).toBe(false);
  });

  it('does not blame the file when a part of Fairuz is missing', async () => {
    const file = fileOf(textPdf([PROSE]));
    const isGone = new PageReader({
      findParts: () => {
        throw new Error("Cannot find module 'tesseract.js-core'");
      },
    });
    await expect(isGone.read(file, page)).rejects.toBeInstanceOf(ReaderBrokenError);
    await isGone.close();
    const { wasm, tesseract, models } = findParts();
    const isEmpty = new PageReader({
      findParts: () => ({ wasm, tesseract, models: models.map((model) => `${model}.gone`) }),
    });
    await expect(isEmpty.read(file, page)).rejects.toBeInstanceOf(ReaderBrokenError);
    await isEmpty.close();
  });

  it('does not blame the file when no process can be started', async () => {
    const file = fileOf(textPdf([PROSE]));
    const reader = new PageReader();
    const { execPath } = process;
    try {
      // The first fails a little later, the second at once.
      for (const nothing of ['/nowhere/node', `${execPath}/node`]) {
        process.execPath = nothing;
        await expect(reader.read(file, page)).rejects.toBeInstanceOf(ReaderBrokenError);
      }
    } finally {
      process.execPath = execPath;
    }
    expect((await reader.read(file, page)).words.length).toBeGreaterThan(0);
    await reader.close();
  });

  it('says so when a file is gone, another version, or no PDF', async () => {
    const reader = new PageReader();
    const file = fileOf(textPdf([PROSE]));
    for (const wrong of [
      { ...file, path: `${file.path}.gone` },
      { ...file, sha256: 'other' },
      fileOf(Buffer.from('Not a PDF')),
    ]) {
      await expect(reader.read(wrong, page)).rejects.toBeInstanceOf(FileNotReadableError);
    }
    expect((await reader.read(file, page)).words).toContain('identity');
    await reader.close();
  });
});

describe('the text of pages for a plugin', () => {
  it('says where it is from, and never has a page read for that', async () => {
    const { promise: gate, resolve: open } = Promise.withResolvers<void>();
    const reader = new FakeReader((page) => (page === 2 ? table(PROSE) : ''));
    const read = reader.read.bind(reader);
    reader.read = async (...asked) => {
      await gate;
      return read(...asked);
    };
    const { db, library, add, isDone } = setUp(reader);
    // Two scanned pages between two with a text, and one with nothing on it.
    const [one, two] = chapter(2);
    const { id } = await add(textPdf([one!, [''], [''], two!]));
    const from = async (pageNums: number[]) =>
      (await library.textsOfPages(id, pageNums)).map((page) => page && page.textFrom);
    await expect
      .poll(() => from([1, 2, 3, 4, 5]))
      .toEqual(['file', 'not yet', 'not yet', 'file', null]);
    const waiting = db.nextPictureToRead(new Set());
    for (let i = 0; i < 5; i++) await from([3, 2]);
    // Which one is next goes by where the learner is, and not by who asked.
    expect(db.nextPictureToRead(new Set())).toEqual(waiting);
    expect(reader.asked).toEqual([]);

    open();
    await isDone();
    expect(await from([1, 2, 3, 4])).toEqual(['file', 'picture', 'none', 'file']);
    const [page] = await library.textsOfPages(id, [2]);
    expect(page!.text).toContain('exactly one identity element');
    expect(db.getReadPagesState(id)).toMatchObject({ pageNums: [2] });
    await library.close();
  });

  it('tells the pages whose own text is right from those that only have a picture', async () => {
    const reader = new FakeReader((_page, _with, onlyPictures) =>
      onlyPictures ? beside(['A photo of an old lecture hall']) : table(PROSE),
    );
    const { db, library, add, isDone } = setUp(reader);
    const { id } = await add(textPdf([['Figure 3'], [''], ...chapter(10)]));
    await isDone();
    const pages = await library.textsOfPages(id, [1, 2]);
    expect(pages.map((page) => page?.textFrom)).toEqual(['file', 'picture']);
    expect(pages[0]!.text).toMatch(/Figure 3[^]*photo/);
    // Both were read beside a text of the file's own, as far as was known then.
    expect(db.getReadPages(id, [1, 2]).map(({ adds }) => adds)).toEqual([true, true]);
    await library.close();
  });

  it('is Markdown for a text, and refused for a file that is gone', async () => {
    const { db, library, paths, project } = setUp(new FakeReader(() => ''));
    const sourcePath = join(paths.dataDir, 'notes.md');
    writeFileSync(sourcePath, '# Rings\n\nA **ring** has two operations.\n');
    const { id } = await library.importResource({ projectId: project.id, sourcePath });
    expect(await library.textsOfPages(id, [1, 2])).toEqual([
      { text: expect.stringContaining('A **ring** has') as string, textFrom: 'file' },
      null,
    ]);
    db.deleteResource(id);
    await expect(library.textsOfPages(id, [1])).rejects.toThrow('not found');
    await library.close();
  });
});
