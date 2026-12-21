import { describe, expect, it } from 'vite-plus/test';
import {
  excerptAt,
  findSearchMatches,
  parseSearchQuery,
  searchExcerpt,
  searchWords,
} from './search-text.ts';

/** What a search marks in a text; null when it does not fit. */
function marked(text: string, typed: string): string[] | null {
  const matches = findSearchMatches(text, parseSearchQuery(typed));
  return matches && matches.ranges.map(({ start, end }) => text.slice(start, end));
}

describe('findSearchMatches', () => {
  it('ignores case, accents and vowel marks, on either side', () => {
    expect(marked('Un DIFFÉOMORPHISME de classe', 'diffeomorphisme')).toEqual(['DIFFÉOMORPHISME']);
    expect(marked('un element neutre', 'élément')).toEqual(['element']);
    expect(marked('الزُّمْرَةُ مجموعة', 'الزمرة')).toEqual(['الزُّمْرَةُ']);
    expect(marked('Œuvres complètes', 'oeuvres')).toEqual(['Œuvres']);
    expect(marked('page ٤٢', '42')).toEqual(['٤٢']);
  });

  it('finds words as PDFs store them', () => {
    // Split at the end of a line, with the accent beside its letter, without its ligature.
    expect(marked('un sous\ufffegroupe normal', 'sousgroupe')).toEqual(['sous\ufffegroupe']);
    expect(marked('un sous\ufffegroupe normal', 'sous-groupe')).toEqual(['sous\ufffegroupe']);
    expect(marked('théore`me des noyaux', 'théorème')).toEqual(['théore`me']);
    expect(marked('Dénition d’un groupe', 'définition')).toEqual(['Dénition']);
    expect(marked('Dé\ue0aenition d’un groupe', 'définition')).toEqual(['Dé\ue0aenition']);
  });

  it('finds the other forms a word is likely to have', () => {
    expect(marked('Sous-groupes et groupes', 'groupe')).toEqual(['groupes', 'groupes']);
    expect(marked('un groupe', 'groupes')).toEqual(['groupe']);
    expect(marked('والجبر الخطي', 'جبر')).toEqual(['والجبر']);
    // A word still being typed.
    expect(marked('Homomorphismes', 'hom')).toEqual(['Homomorphismes']);
    // Not one that is finished: "a" is not every word with an a in front.
    expect(marked('anneau commutatif', 'a commutatif')).toEqual(['commutatif']);
    expect(marked('page 420', '42')).toBeNull();
  });

  it('finds plurals that are more than an added s, in both directions', () => {
    for (const [one, many] of [
      ['class', 'classes'],
      ['category', 'categories'],
      ['axis', 'axes'],
      ['analysis', 'analyses'],
      ['matrix', 'matrices'],
      ['noyau', 'noyaux'],
      ['idéal', 'idéaux'],
      ['travail', 'travaux'],
    ] as const) {
      expect(marked(`the ${one}.`, many)).toEqual([one]);
      expect(marked(`the ${many}.`, one)).toEqual([many]);
    }
  });

  it('finds an Arabic word after one that is written on to it', () => {
    expect(marked('ومجموعة ومجموعات', 'مجموعة')).toEqual(['ومجموعة']);
    expect(marked('كمجموعة ثم مجموعة', 'مجموعة')).toEqual(['كمجموعة', 'مجموعة']);
    expect(marked('ٱلحمد', 'الحمد')).toEqual(['ٱلحمد']);
    // "ولد" is a boy, not "and" with something.
    expect(marked('ولد', 'لد')).toBeNull();
  });

  it('does not take a word that ends in s for a shorter one that goes on', () => {
    expect(marked('basic axioms, think', 'basis')).toBeNull();
    expect(marked('basic axioms, think', 'axis')).toBeNull();
    expect(marked('basic axioms, think', 'this')).toBeNull();
    expect(marked('un groupe, des groupes', 'groupes')).toEqual(['groupe', 'groupes']);
    expect(marked('la dénition des dénitions', 'définitions')).toEqual(['dénition', 'dénitions']);
  });

  it('does not take the start of an Arabic word for its article', () => {
    // "ألم", "والد" and "إلى" would leave a single letter, "الله" the word "له".
    for (const typed of ['ألم', 'والد', 'إلى', 'الله']) {
      expect(marked('له مجموعة دالة مستمرة ينتهي', typed)).toBeNull();
    }
    expect(marked('إلى المجموعة', 'إلى')).toEqual(['إلى']);
    expect(marked('مجموعة منتهية', 'المجموعة')).toEqual(['مجموعة']);
  });

  it('finds a two-letter Arabic word with and without its article', () => {
    expect(marked('حد المتتالية', 'الحد')).toEqual(['حد']);
    expect(marked('أب وابن', 'الأب')).toEqual(['أب']);
    expect(marked('الحد الأعلى', 'حد')).toEqual(['الحد']);
    expect(marked('عدد محدود بالحد الأعلى', 'الحد')).toEqual(['بالحد']);
    expect(marked('للحد من الخطأ', 'والحد')).toEqual(['للحد']);
    // No longer word: "حدث" is an event.
    expect(marked('حدث عشوائي', 'الحد')).toBeNull();
  });

  it('does not find words that never take the Arabic article in ones that look like it', () => {
    for (const [text, typed] of [
      ['قال له إن المجموعة منتهية', 'الله'],
      ['نعلم أن المجموعة منتهية', 'الآن'],
      ['في المجموعة', 'ألفي'],
      ['هي مجموعة', 'إلهي'],
      ['الآن المجموعة التي', 'أن'],
      ['بالله', 'له'],
    ] as const) {
      expect(marked(text, typed)).toBeNull();
    }
  });

  it('finds words in scripts without spaces', () => {
    expect(marked('线性代数是数学的一个分支', '代数')).toEqual(['代数']);
    expect(marked('线性代数是数学的一个分支', '数代')).toBeNull();
    expect(marked('선형대수학은 수학의', '선형대수학')).toEqual(['선형대수학은']);
  });

  it('needs every word, short ones aside', () => {
    expect(marked('le groupe', 'groupe distingué')).toBeNull();
    expect(marked('théorème de Lagrange', 'théorème Lagrange')).toEqual(['théorème', 'Lagrange']);
    expect(marked('Lagrange, théorème', 'théorème de Lagrange')).toEqual(['Lagrange', 'théorème']);
  });

  it('keeps to the places where the words are together', () => {
    const page = `Un groupe. ${'Autre chose encore. '.repeat(8)}Le groupe distingué. Un groupe.`;
    expect(marked(page, 'groupe distingué')).toEqual(['groupe distingué', 'groupe']);
    expect(marked('Un groupe est normal', 'groupe')).toEqual(['groupe']);
  });

  it('marks neighbours as one, but not across punctuation', () => {
    expect(marked('le sous-groupe G', 'sous-groupe')).toEqual(['sous-groupe']);
    expect(marked('sous-groupes . . .\r\n• DEFINITION', 'définition groupe')).toEqual([
      'groupes',
      'DEFINITION',
    ]);
  });

  it('has nothing to find without letters or digits', () => {
    expect(parseSearchQuery('  -> ?')).toEqual([]);
    expect(marked('a -> b', '->')).toBeNull();
  });
});

describe('excerpts', () => {
  const page = `Header\r\n${'Words before it. '.repeat(20)}The kernel of a map.\r\n${'After. '.repeat(40)}`;

  it('shows the text around the match, on one line', () => {
    const excerpt = searchExcerpt(page, parseSearchQuery('kernel'));
    expect(excerpt).toMatch(/^….*The kernel of a map\. After\..*…$/);
    expect(excerpt.length).toBeLessThan(140);
  });

  it('starts at the start when nothing fits, and keeps the end of a short text', () => {
    expect(searchExcerpt('A short text (this).', parseSearchQuery('kernel'))).toBe(
      'A short text (this).',
    );
    expect(excerptAt('', 0)).toBe('');
  });

  it('shows the place asked for when no word is near it', () => {
    const page = `Opening words. ${'Some text. '.repeat(20)}So a ${'= '.repeat(30)}≤ ∅`;
    expect(excerptAt(page, page.indexOf('≤'))).toContain('≤');
    expect(excerptAt(page, page.indexOf('≤'))).not.toContain('Opening');
    // The next word is far behind it.
    const early = `First. ${'∀ '.repeat(40)}≤ ${'∃ '.repeat(100)}Last word.`;
    expect(excerptAt(early, early.indexOf('≤'))).toContain('≤');
    // No words at all.
    const signs = `${'∀ '.repeat(200)}≤ ${'∃ '.repeat(200)}`;
    const excerpt = excerptAt(signs, signs.indexOf('≤'));
    expect(excerpt).toContain('≤');
    expect(excerpt.length).toBeLessThan(140);
  });

  it('is readable where the page text is not', () => {
    expect(excerptAt('Dé\ue0aenition d’un sous\ufffegroupe \u001f 0', 0)).toBe(
      'Dénition d’un sousgroupe 0',
    );
    expect(excerptAt('2.1 Groupes . . . . . . . . . 37 2.2 Anneaux', 0)).toBe(
      '2.1 Groupes … 37 2.2 Anneaux',
    );
  });
});

it('keeps where each word is', () => {
  const text = 'L’anneau (A, +)';
  expect(searchWords(text).map(({ start, end }) => text.slice(start, end))).toEqual([
    'L',
    'anneau',
    'A',
  ]);
});
