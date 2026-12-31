import type {
  Artifact,
  Crop,
  GuidedReading,
  Mistake,
  NotePage,
  PluginItem,
  Resource,
  Thread,
} from '@fairuz/contracts';
import { describe, expect, it } from 'vite-plus/test';
import type { ItemKind } from '../../plugins/plugin.ts';
import {
  begunIn,
  byLastUse,
  fileInUse,
  inSection,
  isAbout,
  type Lists,
  pageOf,
  thingsOf,
} from './things.ts';

const NONE: Lists = {
  crops: [],
  threads: [],
  notePages: [],
  items: [],
  artifacts: [],
  mistakes: [],
  readings: [],
  overview: { chats: [], quizzes: [], reading: [] },
  kindOf: () => null,
  standingOf: () => null,
  chatTitle: ({ title }) => title,
};
const at = (minute: number) => `2026-12-26T10:${String(minute).padStart(2, '0')}:00.000Z`;

const crop = (id: string, more: Partial<Crop> = {}) =>
  ({
    id,
    resourceId: 'book',
    pageNum: 3,
    extractedText: ` ${id} `,
    byTutor: false,
    onlyAsked: false,
    createdAt: at(1),
    ...more,
  }) as Crop;
const chat = (id: string, more: Partial<Thread> = {}) =>
  ({
    id,
    title: id,
    messageCount: 2,
    resourceId: null,
    pageNum: null,
    updatedAt: at(2),
    ...more,
  }) as Thread;

describe('the things of a project', () => {
  it('have only the highlights the learner made, with their notes', () => {
    const things = thingsOf({
      ...NONE,
      crops: [crop('mine'), crop('tutor', { byTutor: true }), crop('asked', { onlyAsked: true })],
      notePages: [{ id: 'n', anchor: { cropId: 'mine' }, excerpt: 'Length!' } as NotePage],
    });
    expect(things).toMatchObject([{ kind: 'highlight', title: 'mine', note: 'Length!', page: 3 }]);
  });

  it('leave out chats in which nothing was said, and come newest first', () => {
    const things = thingsOf({
      ...NONE,
      threads: [chat('old'), chat('empty', { messageCount: 0 }), chat('new', { updatedAt: at(9) })],
    });
    expect(things.map(({ title }) => title)).toEqual(['new', 'old']);
  });

  it('sort what plugins have by who makes it, and leave out what is off or in a note', () => {
    const item = (id: string, kind: string, inNote = false) =>
      ({
        id,
        kind,
        title: id,
        inNote,
        signs: [],
        createdAt: at(1),
        learnerUpdatedAt: null,
      }) as unknown as PluginItem;
    const things = thingsOf({
      ...NONE,
      items: [
        item('board', 'board'),
        item('map', 'map'),
        item('sketch', 'board', true),
        item('x', 'off'),
      ],
      kindOf: ({ kind }) =>
        kind === 'off' ? null : ({ askForNew: kind === 'map' ? {} : undefined } as ItemKind),
    });
    expect(inSection(things, 'notes').map(({ title }) => title)).toEqual(['board']);
    expect(inSection(things, 'aids').map(({ title }) => title)).toEqual(['map']);
  });

  it('come with how somebody stands with them, where a plugin says so', () => {
    const item = (id: string) =>
      ({ id, title: id, inNote: false, signs: [], createdAt: at(1) }) as unknown as PluginItem;
    const standing = { of: 'Topics', text: '2 of 7 solid' };
    const things = thingsOf({
      ...NONE,
      items: [item('plan'), item('map')],
      kindOf: () => ({ askForNew: {} }) as ItemKind,
      standingOf: ({ id }) => (id === 'plan' ? standing : null),
    });
    expect(things).toMatchObject([{ standing }, { standing: null }]);
  });

  it('know the page of an item that is about one place, and the file of one about several', () => {
    const item = (id: string, ...places: Array<[string, number]>) =>
      ({
        id,
        title: id,
        inNote: false,
        signs: places.map(([resourceId, pageNum], i) => ({
          id: `${i}`,
          resourceId,
          pageNum,
          at: null,
        })),
        createdAt: at(1),
        learnerUpdatedAt: null,
      }) as unknown as PluginItem;
    const things = thingsOf({
      ...NONE,
      items: [
        item('none'),
        item('one', ['book', 4]),
        item('map', ['book', 4], ['book', 90]),
        item('both', ['book', 4], ['slides', 2]),
      ],
      kindOf: () => ({}) as ItemKind,
    });
    expect(things.map(({ title, fileId, page }) => [title, fileId, page])).toEqual([
      ['none', null, null],
      ['one', 'book', 4],
      ['map', 'book', null],
      ['both', null, null],
    ]);
    const about = (file: string) =>
      things.filter((thing) => isAbout(thing, file)).map(({ title }) => title);
    expect(about('book')).toEqual(['one', 'map', 'both']);
    expect(about('slides')).toEqual(['both']);
  });

  it('keep mistakes that are over out of the way, and give nothing away of what is to be recalled', () => {
    const page = (id: string, recall: object | null) =>
      ({
        id,
        title: id,
        primitive: 'mistake',
        createdAt: at(1),
        payload: {
          toDo: [],
          check: null,
          points: [
            { said: [{ words: 'old' }, { words: 'new' }], right: 'So', clearedAt: null, recall },
          ],
        },
      }) as unknown as Artifact;
    const mistake = (artifactId: string, resolved = false) =>
      ({ artifactId, threadId: 'c', resolved }) as Mistake;
    const things = thingsOf({
      ...NONE,
      threads: [chat('c', { resourceId: 'book', pageNum: 9 })],
      artifacts: [page('open', null), page('over', null), page('heart', { front: '?' })],
      mistakes: [mistake('open'), mistake('over', true), mistake('heart')],
    });
    expect(inSection(things, 'mistakes')).toMatchObject([
      { title: 'open', said: 'new', right: 'So', fileId: 'book', page: 9 },
      { title: 'heart', right: null },
    ]);
  });

  it('keep what holds instead to themselves while it is for them to find', () => {
    const cleared = { said: [{ words: 'old' }], right: 'Known', clearedAt: at(2), recall: null };
    const open = { said: [{ words: 'new' }], right: 'To find', clearedAt: null, recall: null };
    const shown = (points: object[], check: object | null) => {
      const payload = { toDo: [], points, check };
      const page = { id: 'm', title: 'm', primitive: 'mistake', createdAt: at(1), payload };
      return thingsOf({ ...NONE, artifacts: [page as unknown as Artifact] })[0];
    };
    const isMissing = { status: 'done', isUnderstood: false };
    expect(shown([cleared, open], null)).toMatchObject({ said: 'new', right: 'To find' });
    expect(shown([cleared, open], isMissing)).toMatchObject({ said: 'new', right: null });
    expect(shown([open], { status: 'failed' })).toMatchObject({ right: null });
    expect(shown([cleared], { status: 'pending' })).toMatchObject({ right: null });
    expect(shown([open], { status: 'done', isUnderstood: true })).toMatchObject({
      right: 'To find',
    });
    // Of one that they never said, there is nothing to show then but what is cleared up.
    const unsaid = { ...open, said: [] };
    expect(shown([cleared, unsaid], isMissing)).toMatchObject({
      said: 'old',
      right: 'Known',
      points: 2,
      cleared: 1,
    });
  });
});

describe('what was begun', () => {
  const quiz = (id: string) =>
    ({
      id,
      title: id,
      primitive: 'assessment',
      createdAt: at(1),
      payload: { items: [{}] },
    }) as unknown as Artifact;

  it('is the last question of the tutor’s, readings that go on, and quizzes with open questions', () => {
    const things = thingsOf({
      ...NONE,
      threads: [
        chat('asked', { updatedAt: at(8) }),
        chat('asked before'),
        chat('reading'),
        chat('read'),
      ],
      artifacts: [quiz('half'), quiz('done'), quiz('untouched')],
      readings: [
        { threadId: 'reading', stage: 'reading' } as GuidedReading,
        { threadId: 'read', stage: 'done' } as GuidedReading,
      ],
      overview: {
        reading: [],
        chats: [
          { threadId: 'asked', lastWords: '', question: 'Why?' },
          { threadId: 'asked before', lastWords: '', question: 'What?' },
        ],
        quizzes: [
          { artifactId: 'half', marks: ['answered', 'open'], isSubmitted: false },
          { artifactId: 'done', marks: ['right', 'missed'], isSubmitted: true },
          { artifactId: 'untouched', marks: ['open', 'open'], isSubmitted: false },
        ],
      },
    });
    const { question, others } = begunIn(things);
    expect(question?.title).toBe('asked');
    expect(others.map(({ title }) => title)).toEqual(['reading', 'half']);
  });
});

describe('files', () => {
  const file = (id: string, lastViewedAt: string | null, more: Partial<Resource> = {}) =>
    ({ id, lastViewedAt, lastPage: null, pageCount: 10, ...more }) as Resource;

  it('put the one they were in last first', () => {
    const files = [file('a', null), file('b', at(1)), file('c', at(5))];
    expect(fileInUse(files)?.id).toBe('c');
    expect(byLastUse(files).map(({ id }) => id)).toEqual(['c', 'b', 'a']);
    expect(fileInUse([file('a', null), file('b', null)])?.id).toBe('a');
    expect(fileInUse([])).toBeNull();
  });

  it('open at a page they still have', () => {
    expect(pageOf(file('a', null))).toBe(1);
    expect(pageOf(file('a', null, { lastPage: 40 }))).toBe(10);
  });
});
