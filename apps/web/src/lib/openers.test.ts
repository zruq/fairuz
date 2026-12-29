import { expect, it } from 'vite-plus/test';
import { openersFor, pageTopic, type Topic } from './openers.ts';

const said = (topic: Topic, starts: string[] = []) =>
  openersFor(
    topic,
    starts.map((message) => ({ message, leadsTo: '' })),
  ).map(({ message }) => message.replace(/[\u2068\u2069]/g, ''));

const BOOK = {
  kind: 'pdf' as const,
  pageCount: 300,
  toc: [{ title: '3. Forming a contract', pageNum: 41, level: 1 }].concat({
    title: '4. Breach',
    pageNum: 60,
    level: 1,
  }),
};
/** Five pages before the one that says “1”. */
const LABELS = ['', 'ii', 'iii', 'iv', 'v', '1', '2'];

it('asks about the whole of a file on its cover, and about the page further on', () => {
  const front = ['What is this about?', 'Go through it with me'];
  expect(said(pageTopic(BOOK, 1, LABELS))).toEqual(front);
  expect(said(pageTopic(BOOK, 4, LABELS))).toEqual(front);
  // The text starts here, before the first heading.
  expect(said(pageTopic(BOOK, 6, LABELS))).toEqual([
    'Explain this page',
    'Go through it with me',
    'Quiz me on this page',
  ]);
  expect(said(pageTopic(BOOK, 44, LABELS))).toEqual([
    'Explain this page',
    'Guide me through “3. Forming a contract”',
    'Quiz me on “3. Forming a contract”',
  ]);
});

it('has what plugins offer on the first pages of a file there, and nowhere else', () => {
  const own = [{ message: 'What should I know first?', skillId: 'flashcards/make' }];
  expect(openersFor(pageTopic(BOOK, 1, LABELS, own))[1]).toEqual(own[0]);
  expect(said(pageTopic(BOOK, 44, LABELS, own))).not.toContain(own[0]!.message);
  // The first place is Fairuz's own, and there are two more.
  const many = ['A', 'B', 'C', 'D'].map((message) => ({ message }));
  expect(said(pageTopic(BOOK, 1, LABELS, many))).toEqual(['What is this about?', 'A', 'B']);
});

it('does not take the first page of a sheet or of photos for a cover', () => {
  const first = (file: Parameters<typeof pageTopic>[0]) => said(pageTopic(file, 1, []))[0];
  expect(first({ ...BOOK, pageCount: 2, toc: [] })).toBe('Explain this page');
  expect(first({ ...BOOK, kind: 'images', toc: [] })).toBe('Explain this page');
  // An article is short.
  expect(said(pageTopic({ ...BOOK, pageCount: 12, toc: [] }, 1, []))).toContain(
    'Go through it with me',
  );
});

it('leaves out a title nobody would write', () => {
  const toc = [{ title: 'On '.repeat(30), pageNum: 41, level: 1 }];
  expect(said(pageTopic({ ...BOOK, toc }, 44, []))).toContain('Quiz me on this page');
});

it('puts what the tutor suggested for the project first, where it is about the project', () => {
  const starts = ['Help me find a question for the essay'];
  expect(said(pageTopic(BOOK, 1, LABELS), starts)[0]).toBe(starts[0]);
  expect(said({ kind: 'project', hasDays: false, toMake: [] }, starts)).toEqual([
    starts[0],
    'Where should I start?',
    'Check what I already know',
  ]);
  expect(said(pageTopic(BOOK, 44, LABELS), starts)).not.toContain(starts[0]);
  expect(said({ kind: 'note' }, starts)).not.toContain(starts[0]);
});

it('knows where what the tutor suggested begins', () => {
  const begun = [{ message: 'Chapter 3', leadsTo: '', resourceId: 'r', page: 40 }];
  expect(openersFor({ kind: 'project', hasDays: false, toMake: [] }, begun)[0]).toEqual({
    message: 'Chapter 3',
    begins: { resourceId: 'r', page: 40 },
  });
});

it('starts the study aid that the tutor suggested it with', () => {
  const start = { message: 'Read chapter 3 with me', leadsTo: '', skillId: 'read-together' };
  expect(openersFor({ kind: 'project', hasDays: false, toMake: [] }, [start])[0]).toEqual({
    message: start.message,
    skillId: 'read-together',
  });
});

it('says of an item of a plugin what that brings, or what fits everything', () => {
  const own = [{ message: 'Check what I drew' }];
  expect(said({ kind: 'plugin_item', openers: own })).toEqual(['Check what I drew']);
  expect(said({ kind: 'plugin_item', openers: [] })).toEqual([
    'Go through it with me',
    'What’s missing?',
    'Quiz me on this',
  ]);
});

it('goes by how a quiz went, and says nothing about one that is being taken', () => {
  expect(said({ kind: 'quiz', state: 'missed' })[0]).toBe('Go over what I got wrong');
  expect(said({ kind: 'quiz', state: 'perfect' })).not.toContain('Go over what I got wrong');
  expect(said({ kind: 'none' }, ['Read the first chapter with me'])).toEqual([]);
});

it('starts the study aid that fits what is said', () => {
  const skills = (topic: Topic) => openersFor(topic).map(({ skillId }) => skillId ?? null);
  expect(skills(pageTopic(BOOK, 44, LABELS))).toEqual([null, 'read-together', 'practice-drill']);
  const toMake = [{ message: 'Make me a study plan', skillId: 'study-plan/make' }];
  expect(skills({ kind: 'project', hasDays: false, toMake })).toEqual([
    null,
    'diagnostic-quiz',
    'study-plan/make',
  ]);
  // One is enough, and there is something to do today then.
  expect(said({ kind: 'project', hasDays: true, toMake: [] })).toEqual([
    'What should I do today?',
    'Check what I already know',
  ]);
});

it('offers a comment only on one passage', () => {
  expect(said({ kind: 'passage' })).toContain('Write a comment on it');
  expect(said({ kind: 'attached' })).not.toContain('Write a comment on it');
});
