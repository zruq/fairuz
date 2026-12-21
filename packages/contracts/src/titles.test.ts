import { describe, expect, it } from 'vite-plus/test';
import {
  cleanGeneratedTitle,
  markdownToPlainLine,
  markdownToPlainText,
  normalizePdfText,
  threadTitleFromText,
  topicsInGeneratedTitle,
} from './titles.ts';

describe('threadTitleFromText', () => {
  it('drops leading bullets and sentence-cases shouting text', () => {
    expect(threadTitleFromText('• DEFINITION 1. GROUPE')).toBe('Definition 1. groupe');
  });

  it('keeps ordinary mixed-case text and collapses whitespace', () => {
    expect(threadTitleFromText('  On appelle\n groupe un ensemble  ')).toBe(
      'On appelle groupe un ensemble',
    );
  });

  it('cuts long text at a word boundary', () => {
    const title = threadTitleFromText(
      'The definition of a group captures the minimal set of rules shared by symmetries',
      40,
    );
    expect(title).toBe('The definition of a group captures the…');
    expect(title.length).toBeLessThanOrEqual(41);
  });

  it('leaves scripts without letter case alone', () => {
    expect(threadTitleFromText('تعريف الزمرة')).toBe('تعريف الزمرة');
  });

  it('returns an empty string when nothing readable is left', () => {
    expect(threadTitleFromText(' • — ')).toBe('');
  });
});

describe('normalizePdfText', () => {
  it('joins hyphenated line breaks and collapses whitespace', () => {
    expect(normalizePdfText(' loi de compo\u0002\r\nsition  interne ')).toBe(
      'loi de composition interne',
    );
    expect(normalizePdfText('trans\u00adformation')).toBe('transformation');
  });
});

describe('cleanGeneratedTitle', () => {
  it('keeps the first line as plain text without labels, quotes or a closing stop', () => {
    expect(cleanGeneratedTitle('Title: "**Groupes** et noyaux."\nmore')).toBe('Groupes et noyaux');
    expect(cleanGeneratedTitle('«نواة التشاكل»')).toBe('نواة التشاكل');
    expect(cleanGeneratedTitle('\n\n')).toBe('');
    expect(
      cleanGeneratedTitle(
        'one two three four five six seven eight nine ten eleven twelve thirteen',
      ),
    ).toBe('');
  });

  it('reads Markdown escapes as plain characters', () => {
    expect(markdownToPlainLine('See [p. 3](fairuz-resource:r#page=5 "f(x) is … (so)") now')).toBe(
      'See p. 3 now',
    );
    expect(
      markdownToPlainText(
        'Voir [p. 3](fairuz-resource:r#page=5 "l\'ensemble (fini)") (« fermé »).',
      ),
    ).toBe('Voir p. 3 (« fermé »).');
    // An excerpt that ends inside one.
    expect(markdownToPlainLine('See [p. 3](fairuz-resource:r#page=5 "f(x')).toBe('See p. 3');
    expect(markdownToPlainLine('2\\*3 \\[not a link\\]')).toBe('2*3 [not a link]');
  });
});

describe('what a model says a chat is about', () => {
  it.each([
    ['Kernels\nTopics: Kernels; Injective maps', ['Kernels', 'Injective maps']],
    ['النواة\nTopics: النواة؛ التطبيقات المتباينة', ['النواة', 'التطبيقات المتباينة']],
    ['Kernels\n**Topics:** “Kernels”.', ['Kernels']],
    ['A\ntopics: a; b; c; d', ['a', 'b', 'c']],
    ['Planning the week\nTopics:', []],
    ['Planning the week\nTopics: -', []],
    ['Planning the week\nTopics: None', []],
    ['Planning the week\nTopics: (none).', []],
    ['Planning the week\nTopics: N/A', []],
    ['Planning the week\nTopics: No specific idea.', []],
    ['La semaine\nTopics: Aucun', []],
    ['خطة الأسبوع\nTopics: لا شيء', []],
    ['Kernels and images\nTopics: Kernels, Images', ['Kernels', 'Images']],
    ['Kernels and images\nTopics:\n- Kernels\n- Images', ['Kernels', 'Images']],
    ['Kernels and images Topics: Kernels', ['Kernels']],
    ["Derivatives\nTopics: f'; Dual space V*", ["f'", 'Dual space V*']],
    ['None but the brave\nTopics: None but the brave', ['None but the brave']],
    ['Kernels\n**Topics: Kernels; Images**', ['Kernels', 'Images']],
    ['Intervals\nTopics: Open interval (0, 1)', ['Open interval (0, 1)']],
    ['The week\nTopics: None (planning)', []],
    ['The week\nTopics: Not applicable', []],
    ['Kernels\n*Topics: Kernels; V*', ['Kernels', 'V']],
    ['Kernels\n## Topics: Kernels', ['Kernels']],
    ['1. Kernels\n2. Topics: Kernels', ['Kernels']],
    ['> Kernels\n> Topics: Kernels', ['Kernels']],
    ['Kernels\n• Topics: Kernels', ['Kernels']],
    ['Exam topics: groups and rings', null],
    ['Kernels', null],
  ])('is read from %j', (text, topics) => {
    expect(topicsInGeneratedTitle(text)).toEqual(topics);
  });

  it('is never taken for the title', () => {
    expect(cleanGeneratedTitle('Topics: Kernels\nKernels and images')).toBe('Kernels and images');
    expect(cleanGeneratedTitle('Topics in algebra\nTopics: Groups')).toBe('Topics in algebra');
    expect(cleanGeneratedTitle('Kernels and images Topics: Kernels')).toBe('Kernels and images');
    expect(cleanGeneratedTitle('Exam topics: groups\nTopics: Groups')).toBe('Exam topics: groups');
    expect(cleanGeneratedTitle('Kernels and images | Topics: Kernels')).toBe('Kernels and images');
    expect(cleanGeneratedTitle('Kernels and images -- Topics: Kernels')).toBe('Kernels and images');
    expect(cleanGeneratedTitle('Kernels and images | | Topics: V')).toBe('Kernels and images');
    expect(cleanGeneratedTitle('Derivative of |x|')).toBe('Derivative of |x|');
    expect(cleanGeneratedTitle('The ion Cl-')).toBe('The ion Cl-');
    expect(cleanGeneratedTitle('Exam topics: groups and rings')).toBe(
      'Exam topics: groups and rings',
    );
  });

  it('is found in no time in the reply of a model that got stuck', () => {
    const stuck = `Kernels and${' '.repeat(5000)}images`;
    const start = performance.now();
    expect(cleanGeneratedTitle(stuck)).toBe('Kernels and images');
    expect(topicsInGeneratedTitle(stuck)).toBeNull();
    expect(cleanGeneratedTitle(`${stuck} Topics: Kernels`)).toBe('Kernels and images');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
