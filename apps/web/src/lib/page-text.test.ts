import type { NormalizedBBox } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import {
  keepWordsWhole,
  lineStartAt,
  linesOf,
  nearestWord,
  needsPicture,
  passagesAt,
  pressedOf,
  readingOrder,
  sentencesOn,
  stripsOf,
  textOf,
  wordAt,
} from './page-text.ts';

const HEIGHT = 0.012;

/** Words side by side from `x`, each as wide as its letters. */
function row(text: string, x: number, y: number, gap = 0.008) {
  let left = x;
  return text.split(' ').map((word) => {
    const bbox = { x: left, y, width: word.length * 0.01, height: HEIGHT };
    left += bbox.width + gap;
    return { text: word, bbox };
  });
}

const read = (words: ReturnType<typeof row>) => {
  const page = readingOrder(words);
  return page.lines.map((line) => textOf(page.words, line.from, line.to));
};

/** What dragging from one point to another selects. */
function drag(words: ReturnType<typeof row>, from: [number, number], to: [number, number]) {
  const page = readingOrder(words);
  const point = ([x, y]: [number, number]) => ({ x, y });
  const a = wordAt(page.words, page.lines, point(from));
  const b = nearestWord(page.words, page.lines, point(to));
  if (a === null || b === null) return null;
  return textOf(page.words, Math.min(a, b), Math.max(a, b));
}

describe('reading order', () => {
  it('puts formulas stored after the prose back inside their sentences', () => {
    const words = [
      ...row('Let', 0.1, 0.2),
      ...row('be a group with neutral', 0.16, 0.2),
      ...row('The inverse is unique', 0.1, 0.24),
      ...row('G', 0.14, 0.2),
      ...row('e', 0.4, 0.2),
    ];
    expect(read(words)).toEqual(['Let G be a group with neutral e', 'The inverse is unique']);
  });

  it('reads one column, then the next, under a title and above a footnote', () => {
    const lines = [0.2, 0.22, 0.24, 0.26];
    const words = [
      ...lines.flatMap((y, i) => row(`right${i} column text runs along here`, 0.52, y)),
      ...row('A title across the whole page from one side to the other side', 0.1, 0.1),
      ...lines.flatMap((y, i) => row(`left${i} column text runs along here`, 0.1, y)),
      ...row('A footnote across the whole page from one side to the other', 0.1, 0.4),
    ];
    expect(read(words).map((line) => line.split(' ')[0])).toEqual([
      'A',
      'left0',
      'left1',
      'left2',
      'left3',
      'right0',
      'right1',
      'right2',
      'right3',
      'A',
    ]);
  });

  /** Two columns 12 pt apart. Beside a line that ends in a formula, the other one may be short. */
  const columns = (between: number) => {
    const line = (tag: string, x: number, y: number, short = false) => {
      const text = `${tag} ${short ? 'ends' : 'the column of a paper is set in small type'}`;
      const [first = '', ...rest] = text.split(' ');
      const words = [...row(first, x, y), ...row(rest.join(' '), x + 0.04, y)];
      const end = Math.max(...words.map((w) => w.bbox.x + w.bbox.width));
      return { words, end };
    };
    const lines = Array.from({ length: 8 }, (_, i) => 0.2 + i * 0.02);
    const left = lines.map((y, i) => line(`L${i}`, 0.05, y));
    const start = Math.max(...left.map((l) => l.end)) + 0.03 + between;
    // Drawn after the prose, at the right edge of its column.
    const formulas = [2, 5].map((i) => row('xy', start - between - 0.02, lines[i] ?? 0)[0]!);
    return [
      ...left.flatMap((l) => l.words),
      ...lines.flatMap((y, i) => line(`R${i}`, start, y, i === 5).words),
      ...formulas,
    ];
  };

  it('keeps two columns apart where a formula ends right beside the other one', () => {
    const text = read(columns(0.0196));
    const last = (tag: string) =>
      text
        .find((line) => line.startsWith(tag))
        ?.split(' ')
        .at(-1);
    expect(['L2', 'R2', 'L5', 'R5'].map(last)).toEqual(['xy', 'type', 'xy', 'ends']);
    const tags = text.flatMap((line) => line.match(/[LR]\d/g) ?? []);
    const eight = Array.from({ length: 8 }, (_, i) => i);
    expect(tags).toEqual([...eight.map((n) => `L${n}`), ...eight.map((n) => `R${n}`)]);
  });

  it('takes a very long page in its stride', () => {
    const words = Array.from({ length: 1200 }, (_, i) => ({
      text: `w${i}`,
      bbox: { x: 0.1 + (i % 7) * 0.001, y: i / 1200, width: 0.7, height: 0.0003 },
    }));
    // The time of the processor. On a busy computer, the clock goes on without it.
    const started = process.threadCpuUsage();
    expect(readingOrder(words).words).toHaveLength(1200);
    // Trying every block of lines took seconds.
    expect(process.threadCpuUsage(started).user).toBeLessThan(1_000_000);
  });

  it('keeps the stored order of a right-to-left line, and restores it around a formula', () => {
    const line = [
      { text: 'لتكن', bbox: { x: 0.8, y: 0.2, width: 0.05, height: HEIGHT } },
      { text: 'زمرة', bbox: { x: 0.7, y: 0.2, width: 0.05, height: HEIGHT } },
    ];
    expect(read(line)).toEqual(['لتكن زمرة']);
    const formula = { text: 'G', bbox: { x: 0.77, y: 0.2, width: 0.01, height: HEIGHT } };
    expect(read([...line, formula])).toEqual(['لتكن G زمرة']);
    // A Latin phrase inside the line keeps its own direction.
    const phrase = row('finite group', 0.572, 0.2);
    const below = [0.85, 0.75, 0.65, 0.55].map((x) => ({
      text: 'كلمة',
      bbox: { x, y: 0.24, width: 0.05, height: HEIGHT },
    }));
    expect(read([...line, ...phrase, formula, ...below])[0]).toBe('لتكن G زمرة finite group');
  });
});

describe('a right-to-left page', () => {
  /** Words from the right edge of a line, as Arabic runs. */
  const line = (text: string, from: number, y: number) => {
    let end = from;
    return text.split(' ').map((word) => {
      const width = word.length * 0.008;
      end -= width + 0.006;
      return { text: word, bbox: { x: end + 0.006, y, width, height: HEIGHT } };
    });
  };

  it('puts the two halves of a line around a formula together, right half first', () => {
    const right = line('هذه فقرة عربية طويلة لا تحتوي على شيء', 0.9, 0.2);
    const left = line('وهدفها اختبار التحديد من منتصف السطر', 0.58, 0.2005);
    const formula = { text: 'G', bbox: { x: 0.585, y: 0.2, width: 0.01, height: HEIGHT } };
    expect(read([...left, ...right, formula])).toEqual([
      'هذه فقرة عربية طويلة لا تحتوي على شيء G وهدفها اختبار التحديد من منتصف السطر',
    ]);
  });

  it('reads the column on the right first', () => {
    const lines = [0.2, 0.22, 0.24, 0.26];
    const words = [
      ...lines.flatMap((y) => line('العمود الأيسر من الصفحة فيه نص', 0.45, y)),
      ...lines.flatMap((y) => line('العمود الأيمن من الصفحة فيه نص', 0.95, y)),
    ];
    expect(read(words).map((text) => text.split(' ')[1])).toEqual([
      ...lines.map(() => 'الأيمن'),
      ...lines.map(() => 'الأيسر'),
    ]);
  });

  it('reads an English sentence that quotes an Arabic word from the left', () => {
    const arabic = [0.3, 0.32, 0.34].flatMap((y) =>
      line('كلمات عربية كثيرة في هذه الصفحة', 0.9, y),
    );
    const [quoted] = line('زمرة', 0.27, 0.2);
    const sentence = [...row('The word', 0.15, 0.2), quoted!, ...row('means group', 0.28, 0.2)];
    // PDFium can hand over the part after the Arabic word first.
    const stored = [...sentence.slice(3), ...sentence.slice(0, 3)];
    expect(read([...stored, ...arabic])[0]).toBe('The word زمرة means group');
  });
});

describe('an Arabic phrase in a left-to-right line', () => {
  it('keeps its own direction', () => {
    const [first, second] = [
      { text: 'زمرة', bbox: { x: 0.26, y: 0.2, width: 0.04, height: HEIGHT } },
      { text: 'منتهية', bbox: { x: 0.2, y: 0.2, width: 0.05, height: HEIGHT } },
    ];
    const line = [
      ...row('We say', 0.12, 0.2),
      first,
      second,
      ...row('for a finite group', 0.31, 0.2),
    ];
    expect(read(line)).toEqual(['We say زمرة منتهية for a finite group']);
    expect(read([...line.slice(4), ...line.slice(0, 4)])).toEqual([
      'We say زمرة منتهية for a finite group',
    ]);
  });
});

describe('Arabic words that a browser wrote in pieces', () => {
  const piece = (text: string, x: number, width: number, open = true) => ({
    text,
    bbox: { x, y: 0.2, width, height: HEIGHT },
    ...(open ? { openLeft: true, openRight: true } : {}),
  });

  it('puts them back together, up to the space between words', () => {
    // Read from the right: "كان القانون", the last letter of each a dot off to the side.
    const words = [
      piece('ن', 0.3, 0.002),
      piece('القانو', 0.308, 0.03),
      piece('ن', 0.35, 0.002),
      piece('كا', 0.358, 0.02),
    ];
    expect(read(words)).toEqual(['كان القانون']);
  });

  it('leaves words apart where the PDF has a space', () => {
    const words = [piece('زمرة', 0.3, 0.03, false), piece('كل', 0.332, 0.02, false)];
    expect(read(words)).toEqual(['كل زمرة']);
  });

  it('never joins on to a letter that only ends words', () => {
    // The space between these two is missing from what PDFium reports.
    expect(read([piece('زمرة', 0.34, 0.03), piece('منتهية', 0.306, 0.03)])).toEqual([
      'زمرة منتهية',
    ]);
  });
});

describe('selecting text', () => {
  const words = [
    ...row('one two three four five six', 0.1, 0.2),
    ...row('seven eight nine ten eleven', 0.1, 0.23),
  ];

  it('runs from the middle of one line to the middle of the next', () => {
    // A rectangle between these two points holds only "two three" and "eight".
    expect(drag(words, [0.25, 0.206], [0.13, 0.236])).toBe('four five six seven');
    expect(drag(words, [0.13, 0.236], [0.25, 0.206])).toBe('four five six seven');
  });

  it('starts on text from between two lines, but not from a margin or a figure', () => {
    expect(drag(words, [0.11, 0.216], [0.11, 0.236])).toContain('seven');
    expect(drag(words, [0.02, 0.206], [0.2, 0.206])).toBeNull();
    expect(drag(words, [0.3, 0.5], [0.4, 0.6])).toBeNull();
  });

  it('marks each line by itself', () => {
    expect(linesOf(words, 3, 7).map((line) => line.box.y)).toEqual([0.2, 0.23]);
  });

  it('leaves out a word that a mixed line puts between two selected ones', () => {
    // Read: "زمرة finite group", with the Arabic word on the right.
    const mixed = [
      { text: 'زمرة', bbox: { x: 0.5, y: 0.2, width: 0.05, height: HEIGHT } },
      { text: 'finite', bbox: { x: 0.41, y: 0.2, width: 0.04, height: HEIGHT } },
      { text: 'group', bbox: { x: 0.455, y: 0.2, width: 0.035, height: HEIGHT } },
    ];
    expect(stripsOf(mixed, 0, 1).map((box) => box.x)).toEqual([0.41, 0.5]);
    expect(stripsOf(mixed, 0, 2)).toHaveLength(1);
  });

  it('knows the sentences that what is marked stands in, also over two lines', () => {
    const page = [
      ...row('It is small. The cell has', 0.1, 0.2),
      ...row('a wall. The wall is thin.', 0.1, 0.23),
    ];
    const boxOf = (i: number) => page[i]!.bbox;
    expect(sentencesOn(page, [boxOf(5), boxOf(6)])).toBe('The cell has a wall.');
    // The same word twice on the page: it is the marked one.
    expect(sentencesOn(page, [boxOf(9)])).toBe('The wall is thin.');
    expect(sentencesOn(page, [{ x: 0.1, y: 0.8, width: 0.2, height: 0.1 }])).toBe('');
  });

  it('grows an area so that it cuts no word, and stays on the page', () => {
    const area: NormalizedBBox = { x: 0.12, y: 0.195, width: 0.1, height: 0.022 };
    const grown = keepWordsWhole(words, area);
    expect(grown.x).toBeLessThanOrEqual(0.1);
    expect(grown.y).toBe(0.195);
    const edge = row('edge', 0, 0);
    expect(keepWordsWhole(edge, { x: 0.01, y: 0, width: 0.1, height: 0.1 }).x).toBe(0);
  });
});

describe('when the tutor needs a picture', () => {
  const A4 = 1.414;

  it('sends prose and numbered headings as text', () => {
    expect(needsPicture(row('The treaty was signed in 1648', 0.1, 0.2), A4)).toBe(false);
    expect(needsPicture([...row('2.1', 0.1, 0.2), ...row('Cell division', 0.18, 0.2)], A4)).toBe(
      false,
    );
  });

  it('adds one for notation, right-to-left text, lost characters and no text at all', () => {
    for (const text of ['x ∈ G', 'angle θ', 'نسمي زمرة', 'broken \ufffd text']) {
      expect(needsPicture(row(text, 0.1, 0.2), A4)).toBe(true);
    }
    expect(needsPicture([], A4)).toBe(true);
  });

  it('adds one for a table, whose cells mean nothing in a row', () => {
    expect(needsPicture(row('Year Births Deaths 1990', 0.1, 0.2, 0.05), A4)).toBe(true);
  });
});

describe('marks on a page', () => {
  it('stand where their line begins, on the side it is read from', () => {
    const start = (words: ReturnType<typeof row>, box: NormalizedBBox) => {
      const page = readingOrder(words);
      return lineStartAt(page.words, page.lines, box);
    };
    const english = row('An offer is a statement', 0.1, 0.2);
    expect(start(english, english[3]!.bbox)).toEqual({ x: 0.1, rtl: false });

    // Drawn from the left, read from the right.
    const arabic = row('الالتزام يظهر تعبير الإيجاب', 0.3, 0.2);
    const end = arabic.at(-1)!.bbox;
    const found = start(arabic, arabic[1]!.bbox);
    expect(found.rtl).toBe(true);
    expect(found.x).toBeCloseTo(end.x + end.width);

    // With the mark over a letter, which comes first where it is taken for a line.
    const { words, lines } = readingOrder(arabic);
    const { x, y, width } = arabic[1]!.bbox;
    const mark = { box: { x: x + width / 3, y: y + 0.001, width: 0.005, height: 0.003 } };
    const marked = [{ ...mark, from: 1, to: 1 }, ...lines];
    expect(lineStartAt(words, marked, arabic[1]!.bbox).x).toBeCloseTo(end.x + end.width);

    // A figure is on no line.
    const figure = { x: 0.4, y: 0.5, width: 0.3, height: 0.2 };
    expect(start(english, figure)).toEqual({ x: 0.4, rtl: false });
  });

  it('gives the passages under the pointer, the shortest first', () => {
    const long = { id: 'long', boxes: [{ x: 0.1, y: 0.2, width: 0.6, height: 0.02 }] };
    const short = { id: 'short', boxes: [{ x: 0.3, y: 0.2, width: 0.1, height: 0.02 }] };
    const same = { ...short, id: 'same' };
    const at = (x: number, y = 0.21) =>
      passagesAt([long, short, same], { x, y }).map(({ id }) => id);
    expect(at(0.35)).toEqual(['same', 'short', 'long']);
    expect(at(0.5)).toEqual(['long']);
    expect(at(0.5, 0.4)).toEqual([]);
  });

  it('goes on to the next of them with every press', () => {
    const there = [{ id: 'comment' }, { id: 'highlight' }];
    const next = (openId: string | null) => pressedOf(there, openId)?.id;
    expect([null, 'elsewhere', 'comment', 'highlight'].map(next)).toEqual([
      'comment',
      'comment',
      'highlight',
      'comment',
    ]);
    expect(pressedOf([], null)).toBeUndefined();
  });
});
