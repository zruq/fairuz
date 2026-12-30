import type { NormalizedBBox, Passage } from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import { matchPassage, type PageChar, pageText } from './pdf/passage-match.ts';

const WIDTH = 600;
const HEIGHT = 800;
const ASPECT = WIDTH / HEIGHT;
const ADVANCE = 6;

/** A line of text at `x`, `y` points from the top left; in Arabic, `x` is its right edge. */
function line(text: string, y: number, { x = 50, rtl = false } = {}): PageChar[] {
  return [
    ...Array.from(text, (c, i): PageChar => {
      if (c === ' ') return { text: c, box: null };
      const left = rtl ? x - (i + 1) * ADVANCE : x + i * ADVANCE;
      return {
        text: c,
        box: { x: left / WIDTH, y: y / HEIGHT, width: 5 / WIDTH, height: 8 / HEIGHT },
      };
    }),
    { text: '\r', box: null },
    { text: '\n', box: null },
  ];
}

function page(...lines: string[]): PageChar[] {
  return lines.flatMap((text, i) => line(text, 40 + i * 14));
}

function match(chars: PageChar[], firstWords: string, lastWords?: string, next?: PageChar[]) {
  const passage: Passage = { firstWords, ...(lastWords ? { lastWords } : {}) };
  return matchPassage(chars, passage, { aspect: ASPECT, ...(next ? { next } : {}) });
}

/** The text under the boxes, a line per box: what the learner sees highlighted. */
function highlighted(chars: PageChar[], ...args: [string, string?, PageChar[]?]): string[] {
  const found = match(chars, ...args);
  if (found.status !== 'found') return [`${found.status} ${'part' in found ? found.part : ''}`];
  return found.boxes.map((b) =>
    chars
      .filter(
        ({ box }) =>
          box &&
          box.x >= b.x - 1e-9 &&
          box.x + box.width <= b.x + b.width + 1e-9 &&
          box.y >= b.y - 1e-9 &&
          box.y + box.height <= b.y + b.height + 1e-9,
      )
      .map((c) => c.text)
      .join(''),
  );
}

// PDF page 81 of the book this was asked for, as PDFium reads it.
const NATURALS = page(
  '1 Ensemble des entiers naturels 63',
  'À partir de la relation \u001f sur N , nous pouvons parler d’intervalles. Soient a, b deux élé\u0002',
  'ments de N donnés. On notera [a, b] l’ensemble des éléments x de N tels que a \u001f x \u001f b',
  'Cela étant, nous admettrons l’existence d’un ensemble ordonné non vide N vérifiant les',
  'trois propriétés suivantes :',
  '(N1) Toute partie non vide de N possède un plus petit élément.',
  '(N2) Toute partie non vide et majorée de N possède un plus grand élément.',
  '(N3) L’ensemble N lui-même n’est pas majoré, en particulier il ne possède pas de plus',
  'grand élément.',
  'Les éléments de N sont appelés entiers naturels.',
);

describe('matchPassage', () => {
  it('highlights from the first words to the last, one box per line', () => {
    expect(
      highlighted(
        NATURALS,
        'Cela étant, nous admettrons',
        'il ne possède pas de plus grand élément.',
      ),
    ).toEqual([
      'Celaétant,nousadmettronsl’existenced’unensembleordonnénonvideNvérifiantles',
      'troispropriétéssuivantes:',
      '(N1)ToutepartienonvidedeNpossèdeunpluspetitélément.',
      '(N2)ToutepartienonvideetmajoréedeNpossèdeunplusgrandélément.',
      '(N3)L’ensembleNlui-mêmen’estpasmajoré,enparticulierilnepossèdepasdeplus',
      'grandélément.',
    ]);
  });

  it('takes the first words alone as the whole passage, with its brackets and full stop', () => {
    expect(
      highlighted(NATURALS, 'N1) Toute partie non vide de N possède un plus petit élément'),
    ).toEqual(['(N1)ToutepartienonvidedeNpossèdeunpluspetitélément.']);
  });

  it('does not choose between two places', () => {
    expect(match(NATURALS, 'Toute partie non vide')).toEqual({
      status: 'repeated',
      part: 'firstWords',
      places: [
        { number: 1, around: ': (N1) Toute partie non vide de N possède' },
        { number: 2, around: 'élément. (N2) Toute partie non vide et majorée de' },
      ],
    });
    // Both (N2) and (N3) end this way: the nearest would cut the passage short.
    expect(match(NATURALS, 'Cela étant, nous admettrons', 'grand élément.')).toEqual({
      status: 'repeated',
      part: 'lastWords',
    });
    // The other end settles it.
    expect(highlighted(NATURALS, 'Toute partie non vide', 'un plus petit élément')).toHaveLength(1);
  });

  it('takes the place that the words around it name, and only the words', () => {
    const at = (firstWords: string, around: string) =>
      matchPassage(NATURALS, { firstWords, around }, { aspect: ASPECT });
    const found = at('Toute partie', 'N2) Toute partie non vide et majorée');
    expect(found).toMatchObject({ status: 'found', text: 'Toute partie', boxes: [{}] });
    const [n1, n2] = ['un plus petit élément', 'majorée de N'].map((words) =>
      match(NATURALS, words),
    );
    if (found.status !== 'found' || n1?.status !== 'found' || n2?.status !== 'found') throw found;
    expect(found.boxes[0]!.y).toBe(n2.boxes[0]!.y);
    expect(found.boxes[0]!.y).toBeGreaterThan(n1.boxes[0]!.y);
    // Words around it that are nowhere, or that settle nothing, are no reason to guess.
    for (const around of ['Soit G un groupe', 'Toute partie non vide']) {
      expect(at('Toute partie', around)).toMatchObject({ status: 'repeated', places: [{}, {}] });
    }
    // Where there is only one, nothing has to be said about it, and nothing can be wrong.
    expect(at('Cela étant', 'Soit G un groupe')).toMatchObject({ status: 'found' });
  });

  it('names each place so that its words lead there', () => {
    const pages = {
      latin: page('the end of war is the end', 'and then the end of it, had had no end'),
      arabic: line('الخبر خبر عن الخبر وما الخبر إلا خبر', 40, { x: 550, rtl: true }),
    };
    for (const [chars, words] of [
      [pages.latin, 'the end'],
      [pages.latin, 'end'],
      [pages.latin, 'had'],
      [pages.arabic, 'الخبر'],
      [pages.arabic, 'خبر'],
    ] as const) {
      const all = match(chars, words);
      if (all.status !== 'repeated' || !all.places) throw new Error(words);
      const places = all.places.map(({ around }) =>
        matchPassage(chars, { firstWords: words, around }, { aspect: ASPECT }),
      );
      const at = places.map((place) => (place.status === 'found' ? place.at : null));
      expect(at).not.toContain(null);
      expect(new Set(at).size).toBe(all.places.length);
      expect(at).toEqual(at.toSorted((a, b) => a! - b!));
    }
  });

  it('takes the number of a place, where words around it can not tell it apart', () => {
    const table = page('0 0 1', '0 1 0', '1 0 0');
    const found = [1, 2, 3, 4, 5, 6].map((n) =>
      matchPassage(table, { firstWords: '0', around: `${n}.` }, { aspect: ASPECT }),
    );
    const at = found.map((place) => (place.status === 'found' ? place.at : null));
    expect(new Set(at).size).toBe(6);
    expect(at).toEqual(at.toSorted((a, b) => a! - b!));
    expect(matchPassage(table, { firstWords: '0', around: '7' }, { aspect: ASPECT })).toMatchObject(
      {
        status: 'repeated',
      },
    );
  });

  it('says which end is missing', () => {
    expect(match(NATURALS, 'Soit G un groupe')).toEqual({
      status: 'not_found',
      part: 'firstWords',
    });
    expect(match(NATURALS, 'Les éléments de N sont appelés', 'Cela étant, nous')).toEqual({
      status: 'not_found',
      part: 'lastWords',
    });
    expect(match([], 'Soit')).toEqual({ status: 'no_text' });
    expect(match(page('— · —'), 'Soit')).toEqual({ status: 'no_text' });
  });

  it('reads words hyphenated at a line end', () => {
    expect(highlighted(NATURALS, 'Soient a, b deux éléments de N donnés')).toEqual([
      'Soienta,bdeuxélé',
      'mentsdeNdonnés.',
    ]);
    const plain = page('une loi de compo-', 'sition interne');
    expect(highlighted(plain, 'loi de composition interne')).toEqual([
      'loidecompo-',
      'sitioninterne',
    ]);
  });

  it('matches symbols the PDF has no readable character for', () => {
    expect(highlighted(NATURALS, 'des éléments x de N tels que a ⩽ x ⩽ b')).toEqual([
      'desélémentsxdeNtelsquea\u001fx\u001fb',
    ]);
    // Too little is left of a bare formula to be sure.
    expect(match(NATURALS, 'a ⩽ x').status).toBe('not_found');
  });

  it('keeps formulas with different symbols apart', () => {
    const chars = page('croissante si x < y donne f(x) < f(y)', 'puis x > y donne f(x) > f(y) ici');
    expect(highlighted(chars, 'x < y donne f(x) < f(y)')).toEqual(['x<ydonnef(x)<f(y)']);
    expect(match(page('si x < y alors f(x) < f(y)'), 'si x > y alors f(x) > f(y)').status).toBe(
      'not_found',
    );
    expect(highlighted(page('pour tout n ⩾ 1 on a'), 'pour tout n ≥ 1')).toEqual(['pourtoutn⩾1']);
    expect(match(page('soit {x, y} une paire'), 'x > y').status).toBe('not_found');
  });

  it('matches accents, ligatures, quotes, case and script letters written another way', () => {
    const chars = page(
      'D\u0065\u0301finition 2. L’e\ufb03cacit\u0065\u0301 d’un ESPACE \u{1D4A9} fini',
      'la mˆeme id´ee',
    );
    expect(highlighted(chars, "Définition 2. L'efficacité d'un espace N fini")).toHaveLength(1);
    expect(highlighted(chars, 'la même idée')).toEqual(['lamˆemeid´ee']);
    expect(highlighted(page('Die Straße endet'), 'die STRASSE')).toEqual(['DieStraße']);
  });

  it('matches words whose f-ligatures the PDF dropped', () => {
    const chars = page('Dénitions et caractérisations', 'un groupe inni est ainsi');
    expect(highlighted(chars, 'Définitions et caractérisations')).toHaveLength(1);
    expect(match(chars, 'fini est ainsi').status).toBe('not_found');
  });

  it('matches whole words only', () => {
    expect(match(page('a string of beads'), 'ring of beads').status).toBe('not_found');
    expect(match(page('the infinite group'), 'finite group').status).toBe('not_found');
    expect(match(page('two subgroups here'), 'two subgroup').status).toBe('not_found');
    // Written without spaces, so there are no word edges to go by.
    expect(highlighted(page('自然数集合是良序的。'), '集合是良序的')).toEqual(['集合是良序的。']);
  });

  it('follows a passage from one column into the next', () => {
    const chars = [
      ...line('left column text', 700),
      ...line('A set is finite when', 714),
      ...line('it has a last', 40, { x: 320 }),
      ...line('element. Then more', 54, { x: 320 }),
    ];
    expect(highlighted(chars, 'A set is finite', 'has a last element.')).toEqual([
      'Asetisfinitewhen',
      'ithasalast',
      'element.',
    ]);
  });

  it('draws one box per line of text that runs down the page', () => {
    const down = (text: string, x: number) =>
      Array.from(text, (c, i): PageChar => ({
        text: c,
        box: { x: x / WIDTH, y: (40 + i * 11) / HEIGHT, width: 10 / WIDTH, height: 10 / HEIGHT },
      }));
    const chars = [...down('自然数全体の集合', 500), ...down('は整列集合である。', 484)];
    expect(highlighted(chars, '自然数全体', '整列集合である')).toEqual([
      '自然数全体の集合',
      'は整列集合である。',
    ]);
  });

  it('highlights to the end of the page when the passage ends on the next one', () => {
    const chars = page('Some text. A ring is a set', 'with two operations', 'Algebra 12');
    const next = page('that satisfy the axioms below.', 'More text', 'Algebra 13');
    const found = match(chars, 'A ring is', 'the axioms below.', next);
    expect(found).toMatchObject({ status: 'found', continues: true });
    expect(highlighted(chars, 'A ring is', 'the axioms below.', next)).toEqual([
      'Aringisaset',
      'withtwooperations',
    ]);
    expect(match(chars, 'A ring is', 'no such words', next)).toEqual({
      status: 'not_found',
      part: 'lastWords',
    });
    const twice = page('the axioms below. And', 'the axioms below.');
    expect(match(chars, 'A ring is', 'the axioms below.', twice).status).toBe('not_found');
    // For a note, the first of two places is better than none.
    const passage = { firstWords: 'A ring is', lastWords: 'the axioms below.' };
    const first = matchPassage(chars, passage, { next: twice, takesFirst: true });
    expect(first).toMatchObject({ status: 'found', continues: true });
  });

  it('matches Arabic whatever its vowels, stretching and letter forms', () => {
    const chars = [
      ...line('الزمر الجزئية', 40, { x: 500, rtl: true }),
      ...line('نســمّي زُمرة كل مجموعة غير خالية', 54, { x: 500, rtl: true }),
    ];
    expect(highlighted(chars, 'نسمي زمرة كل مجموعة')).toEqual(['نســمّيزُمرةكلمجموعة']);
    expect(highlighted(chars, 'نسمي زمرة', 'خالية')).toHaveLength(1);
    // Presentation forms, as fonts store them.
    expect(highlighted(line('\ufeb3\ufee4\ufef2', 40, { x: 500, rtl: true }), 'سمي')).toHaveLength(
      1,
    );
  });

  it('puts Arabic stored in pieces from left to right back in order', () => {
    // "نسمي زمرة G كل مجموعة": the pieces are stored from the left end of the line.
    const text = 'نسمي زمرة GL كل مجموعة';
    const whole = line(text, 40, { x: 500, rtl: true }).slice(0, text.length);
    // On the page the Latin letters run left to right.
    const [g, l] = [whole[10] as PageChar, whole[11] as PageChar];
    [g.box, l.box] = [l.box, g.box];
    const pieces = [whole.slice(13), whole.slice(10, 13), whole.slice(5, 10), whole.slice(0, 5)];
    const chars = pieces.flatMap((p) => [
      ...p,
      { text: '\r', box: null },
      { text: '\n', box: null },
    ]);
    expect(match(chars, 'نسمي زمرة GL كل', 'مجموعة')).toMatchObject({ status: 'found' });
    expect(match(chars, 'نسمي زمرة GL كل', 'مجموعة')).toHaveProperty('boxes.length', 1);
  });

  it('reads Arabic fonts that box only a letter’s dot, or turn lam-alef round', () => {
    const chars = line('هذا بيان بلا زيادة', 40, { x: 500, rtl: true });
    // The dot under "ب", as some fonts report the whole letter, stored after the line.
    const dotted = chars.findIndex((c) => c.text === 'ب');
    const [ba] = chars.splice(dotted, 1) as [PageChar];
    if (ba.box) ba.box = { ...ba.box, y: 47 / HEIGHT, height: 2 / HEIGHT };
    chars.push(ba);
    // One glyph, read as "ال" instead of "لا".
    const lam = chars.findIndex((c, i) => c.text === 'ل' && chars[i + 1]?.text === 'ا');
    const [l, a] = [chars[lam] as PageChar, chars[lam + 1] as PageChar];
    const box = { ...(a.box as NormalizedBBox), width: 11 / WIDTH };
    chars.splice(lam, 2, { text: a.text, box }, { text: l.text, box });
    expect(match(chars, 'هذا بيان بلا زيادة')).toHaveProperty('boxes.length', 1);
  });

  it('treats the quote as plain text, not a pattern', () => {
    expect(match(NATURALS, '.*').status).toBe('not_found');
    expect(match(NATURALS, '(((((').status).toBe('not_found');
    expect(match(NATURALS, '…').status).toBe('not_found');
  });
});

describe('pageText', () => {
  const read = (...chars: PageChar[][]) =>
    pageText(chars.flat(), ASPECT)
      .trim()
      .split(/\s*\n\s*/);
  /** The line as many PDFs store it: from the left end. */
  const reversed = (chars: PageChar[]) => chars.filter(({ box }) => box).toReversed();
  const rtl = { x: 500, rtl: true };

  it('leaves text that runs left to right as it is stored', () => {
    const chars = page('Un groupe', 'est normal');
    expect(pageText(chars, ASPECT)).toBe('Un groupe\r\nest normal\r\n');
    expect(read(reversed(line('نواة', 40, rtl)), page('Un groupe'))).toEqual(['نواة', 'Un groupe']);
  });

  it('puts letters and words back in order, with a space where there is a gap', () => {
    expect(read(reversed(line('كل زمرة جزئية هي نواة', 40, rtl)))).toEqual([
      'كل زمرة جزئية هي نواة',
    ]);
  });

  it('reads numbers and formulas left to right, and what brackets hold right to left', () => {
    const digits = (text: string, from: number, y: number) =>
      line(text, y, { x: 500 - from * ADVANCE }).slice(0, text.length);
    // "[25 ,0]" from the left is how "[0, 25]" is printed in Arabic.
    expect(
      read(reversed(line('المجال', 40, rtl)), digits('25', 11, 40), digits('0', 8, 40)),
    ).toEqual(['المجال 0 25']);
    expect(read(reversed(line('الدالة', 40, rtl)), digits('x+1', 10, 40))).toEqual(['الدالة x+1']);
  });

  it('keeps vowel marks with their letters', () => {
    const letters = line('زمرة', 40, rtl).slice(0, 4);
    const marked = letters.toReversed().flatMap((c) => {
      const box = c.box as NormalizedBBox;
      return [c, { text: '\u064f', box: { ...box, y: box.y - 4 / HEIGHT, height: 2 / HEIGHT } }];
    });
    expect(read(marked)).toEqual(['زُمُرُةُ']);
  });

  it('puts a space the PDF stores where the letters leave little room', () => {
    // A space of one point: "كل" and "زمرة" are as close as two letters of a word.
    const words = line('كلزمرة', 40, rtl).slice(0, 6);
    const [before, after] = [words[1]?.box, words[2]?.box] as [NormalizedBBox, NormalizedBBox];
    const x = (after.x + after.width + before.x) / 2;
    const space = { text: ' ', box: { ...before, x, width: 0 } };
    expect(
      read([...words.slice(2).toReversed(), space, ...words.slice(0, 2).toReversed()]),
    ).toEqual(['كل زمرة']);
  });

  it('keeps columns close to each other apart', () => {
    const column = (words: string[], x: number) =>
      words.flatMap((text, i) => reversed(line(text, 40 + i * 14, { x, rtl: true })));
    const first = ['نسمي زمرة كل مجموعة', 'مزودة بقانون تركيب', 'داخلي تجميعي'];
    const second = ['والجبر الخطي يدرس', 'الفضاءات المتجهية', 'والتطبيقات بينها'];
    const gap = 9;
    const left = 500 - 19 * ADVANCE - gap;
    expect(read(column(first, 500), column(second, left))).toEqual([...first, ...second]);
  });
});
