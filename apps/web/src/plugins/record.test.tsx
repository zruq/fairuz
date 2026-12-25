// @vitest-environment jsdom
import {
  AssessmentPayloadSchema,
  type Artifact,
  type AssessmentRunResult,
  type Crop,
  type Mistake as SavedMistake,
  MistakePayloadSchema,
  type NormalizedBBox,
  type NotePage as SavedNote,
  type PageText,
  type ReadPage,
  type Resource,
} from '@fairuz/contracts';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { RpcError } from '../lib/server-messages.ts';
import { Autosave } from '../state/autosave.ts';
import { useMistakeDrafts } from '../state/mistake-drafts.ts';
import { noteSaveKey } from '../state/note-saving.ts';
import { queryKeys } from '../state/query-keys.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { fairuzFor } from './api/fairuz.ts';
import { fairuzNextFor } from './api/next.ts';
import { cardsOfRecord } from './testing/deck.tsx';
import { setUpWindow, settle, show } from './testing/window.tsx';

/** What the learner marked, wrote and got wrong, as a plugin reads it. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

setUpWindow();
afterEach(() => {
  getReadPageWords.mockClear();
  useMistakeDrafts.setState({}, true);
  vi.unstubAllGlobals();
});
const next = fairuzNextFor('flashcards');

const file = (id: string, more: Partial<Resource> = {}) =>
  ({
    id,
    projectId: 'p',
    title: id,
    kind: 'pdf',
    pageCount: 90,
    sha256: id,
    toc: [],
    ...more,
  }) as unknown as Resource;
/** What Fairuz read on the pages of the scan: words with their places, some beside a text of its own. */
const READ: Record<number, ReadPage> = {
  1: { pageNum: 1, adds: true, lines: [[['Cesare', 0.1, 0.1, 0.2, 0.02]]] },
  2: { pageNum: 2, adds: true, lines: [[['Romagna', 0.2, 0.5, 0.3, 0.02]]] },
  4: { pageNum: 4, adds: false, lines: [[['Urbino', 0.1, 0.1, 0.2, 0.02]]] },
};
const FILES = [file('book'), file('web', { kind: 'web', pageCount: 4 }), file('scan')];

const box = (y: number) => ({ x: 0.1, y, width: 0.5, height: 0.02 });
const crop = (id: string, more: Partial<Crop> & { y?: number } = {}) => {
  const { y = 0.1, ...rest } = more;
  return {
    id,
    projectId: 'p',
    resourceId: 'book',
    threadId: null,
    pageNum: 3,
    spot: { in: 'page', bbox: box(y), boxes: [box(y)] },
    captureKind: 'text_highlight',
    imagePath: null,
    extractedText: `Words of ${id}`,
    written: null,
    byTutor: false,
    onlyAsked: false,
    marginNote: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    ...rest,
  } as unknown as Crop;
};
const at = (one: NormalizedBBox) => ({ spot: { in: 'page' as const, bbox: one, boxes: [one] } });
const area = (one: NormalizedBBox) => ({ spot: { in: 'page' as const, bbox: one, boxes: [] } });
const note = (id: string, more: Partial<SavedNote> = {}): SavedNote => ({
  id,
  projectId: 'p',
  title: `Note ${id}`,
  anchor: null,
  excerpt: `What ${id} says`,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  ...more,
});

const PLACE = { resourceId: 'book', pageNum: 12, words: 'in 1494' };
const mistakePage = (id: string, payload: object): Artifact =>
  ({
    id,
    projectId: 'p',
    primitive: 'mistake',
    title: id,
    payload: MistakePayloadSchema.parse(payload),
  }) as unknown as Artifact;
const mistake = (id: string, more: Partial<SavedMistake> = {}) =>
  ({
    id,
    projectId: 'p',
    artifactId: `page_${id}`,
    topic: `Topic ${id}`,
    resolved: false,
    createdAt: '2026-12-20T00:00:00.000Z',
    ...more,
  }) as unknown as SavedMistake;
const quiz = (id: string, mistakeId?: string): Artifact =>
  ({
    id,
    projectId: 'p',
    primitive: 'assessment',
    title: id,
    payload: AssessmentPayloadSchema.parse({ items: [], ...(mistakeId && { mistakeId }) }),
  }) as unknown as Artifact;

interface Saved {
  crops?: Record<string, Crop[]>;
  notes?: SavedNote[];
  mistakes?: SavedMistake[];
  artifacts?: Artifact[];
  runs?: Record<string, string | null>;
  more?: Partial<FairuzRpcClient>;
}
const getReadPageWords = vi.fn(async (_file: string, pages: readonly number[]) =>
  pages.flatMap((page) => READ[page] ?? []),
);
/** What the lists give in a component, the last time and the first. */
async function read({
  crops = {},
  notes = [],
  mistakes = [],
  artifacts = [],
  runs = {},
  more,
}: Saved) {
  const seen: {
    highlights: ReturnType<typeof next.useHighlights>;
    notes: ReturnType<typeof next.useNotePages>;
    mistakes: ReturnType<typeof next.useMistakes>;
  }[] = [];
  const Record = () => {
    seen.push({
      highlights: next.useHighlights('p'),
      notes: next.useNotePages('p'),
      mistakes: next.useMistakes('p'),
    });
    return null;
  };
  const t = await show([], <Record />, {}, {
    listResources: async () => FILES,
    listCrops: async ({ resourceId }: { resourceId?: string }) => crops[resourceId ?? ''] ?? [],
    getReadPages: async (id: string) =>
      id === 'scan' ? { pageNums: [1, 2, 4], left: 0 } : { pageNums: [], left: 0 },
    getReadPageWords,
    getPageLabels: async (id: string) => (id === 'book' ? ['i', 'ii', 'iii'] : []),
    listNotePages: async () => notes,
    listMistakes: async () => mistakes,
    listArtifacts: async () => artifacts,
    getCurrentQuizRun: async ({ artifactId }: { artifactId: string }) =>
      ({
        run: runs[artifactId] ? { id: 'run', status: runs[artifactId], itemIds: null } : null,
        attempts: [],
        history: [],
        threadId: null,
      }) as unknown as AssessmentRunResult,
    ...more,
  } as unknown as Partial<FairuzRpcClient>);
  const now = () => seen.at(-1)!;
  await vi.waitFor(async () => {
    await settle();
    expect(now().highlights && now().notes && now().mistakes).toBeDefined();
  });
  return { ...t, now, first: seen[0]! };
}

describe('highlights', () => {
  const crops = {
    book: [
      crop('low', { y: 0.8 }),
      crop('high', { y: 0.2, extractedText: `  A  long\npassage ${'𝑥'.repeat(200)}` }),
      crop('early', { pageNum: 1, written: '$a^2$', extractedText: 'a2' }),
      crop('of-tutor', { byTutor: true }),
      crop('asked', { onlyAsked: true }),
    ],
    web: [
      crop('text', {
        resourceId: 'web',
        spot: { in: 'text', part: 0, start: 4, end: 9 },
      } as never),
    ],
    scan: [
      crop('seen', { resourceId: 'scan', pageNum: 1 }),
      crop('printed', { resourceId: 'scan', pageNum: 2 }),
      crop('photo', { resourceId: 'scan', pageNum: 2, captureKind: 'crop', y: 0.5 }),
      crop('letter', {
        resourceId: 'scan',
        pageNum: 2,
        ...at({ ...box(0.6), y: 0.505, x: 0.21, width: 0.03 }),
      }),
      crop('around', {
        resourceId: 'scan',
        pageNum: 2,
        captureKind: 'crop',
        ...area({ ...box(0.05), height: 0.4 }),
      }),
      crop('wrong', { resourceId: 'scan', pageNum: 4, y: 0.7 }),
      crop('drawing', {
        resourceId: 'scan',
        pageNum: 7,
        captureKind: 'crop',
        extractedText: ' ',
        imagePath: '/crops/drawing_1.png',
      }),
    ],
  };
  const notes = [
    note('n1', { anchor: { cropId: 'low', resourceId: 'book', pageNum: 3 } }),
    note('n2', { updatedAt: '2026-12-26T00:00:00.000Z' }),
  ];

  it('are those of the learner, in the order of the pages, with what their words are from', async () => {
    const { now, first } = await read({ crops, notes });
    expect(first).toEqual({ highlights: undefined, notes: undefined, mistakes: undefined });
    const list = now().highlights!;
    expect(list.map((one) => [one.id, one.pageName, one.isArea, one.textFrom])).toEqual([
      ['early', 'i', false, 'file'],
      ['high', 'iii', false, 'file'],
      ['low', 'iii', false, 'file'],
      ['text', '3/4', false, 'file'],
      ['seen', '1', false, 'picture'],
      ['around', '2', true, 'file'],
      ['printed', '2', false, 'file'],
      ['photo', '2', true, 'picture'],
      ['letter', '2', false, 'picture'],
      ['wrong', '4', false, 'picture'],
      ['drawing', '7', true, 'none'],
    ]);
    const high = list[1]!;
    expect(high.begins).toMatch(/^A long passage /);
    expect(high.begins.length).toBeLessThanOrEqual(200);
    // A letter that takes up two places is there as a whole or not at all.
    expect(high.begins).toMatch(/𝑥$/u);
    expect(high.begins.isWellFormed()).toBe(true);
    // Exactly there, for `openFile` and for a note in the margin.
    expect(high.place).toMatchObject({ spot: { in: 'page', boxes: [box(0.2)] } });
    expect(list.find(({ id }) => id === 'low')!.noteId).toBe('n1');
    expect(high.noteId).toBeNull();
    expect(await next.getHighlights('p')).toEqual(list);
    // Nothing is looked up for pages without highlights, and nothing twice.
    expect(getReadPageWords.mock.calls.map(([, pages]) => pages)).toEqual([[1], [2], [4]]);
    expect((await next.getHighlights('p', { fileId: 'web' })).map(({ id }) => id)).toEqual([
      'text',
    ]);
  });

  it('are a plugin’s own: what it does with them changes nothing in the app', async () => {
    const { cache } = await read({ crops });
    const saved = () => JSON.stringify(cache.getQueryData(queryKeys.crops('p', 'book')));
    const before = saved();
    for (const list of [await next.getHighlights('p'), await next.getHighlightsWithText('p')]) {
      const { spot } = list[0]!.place as unknown as { spot: { bbox: NormalizedBBox } };
      spot.bbox.x = 0.9;
    }
    expect(saved()).toBe(before);
  });

  it('have all of their words when they are asked for, and formulas as they are written', async () => {
    await read({ crops });
    const texts = await next.getHighlightsWithText('p', { ids: ['early', 'high', 'gone'] });
    expect(texts.map(({ text }) => text)).toEqual(['$a^2$', `A  long\npassage ${'𝑥'.repeat(200)}`]);
  });

  it('have a picture where Fairuz made one', async () => {
    await read({ crops });
    act(() =>
      workbenchStore.setState({
        connection: {
          status: 'connected',
          bootstrap: { httpUrl: 'http://127.0.0.1:1', sessionToken: 't' },
        } as never,
      }),
    );
    const asked = vi.fn(async (_url: string) => new Response('png'));
    vi.stubGlobal('fetch', asked);
    const picture = await next.getHighlightPicture({ id: 'drawing', fileId: 'scan' });
    expect(picture).toBeInstanceOf(Blob);
    expect(asked.mock.lastCall![0]).toContain('/crops/drawing.png');
    expect(await next.getHighlightPicture({ id: 'low', fileId: 'book' })).toBeNull();
    expect(await next.getHighlightPicture({ id: 'of-tutor', fileId: 'book' })).toBeNull();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('change by themselves, and there can be hundreds', async () => {
    const many = Array.from({ length: 600 }, (_, i) =>
      crop(`c${i}`, { pageNum: 1 + (i % 90), y: (i % 9) / 10 }),
    );
    const { now, cache } = await read({ crops: { book: many } });
    expect(now().highlights).toHaveLength(600);
    const before = now().highlights;
    await settle(() => cache.setQueryData(queryKeys.crops('p', 'book'), many.slice(0, 2)));
    expect(now().highlights).toHaveLength(2);
    // The same list while nothing changed, so that an effect can name it.
    const list = now().highlights;
    await settle(() => cache.setQueryData(queryKeys.notePages('p'), []));
    expect(now().highlights).toEqual(list);
    expect(before).not.toBe(list);
  });
});

describe('notes', () => {
  it('are there with what is written now, the last one first', async () => {
    const notes = [
      note('n1', { anchor: { cropId: 'c', resourceId: 'book', pageNum: 3 } }),
      note('n2', {
        updatedAt: '2026-12-26T00:00:00.000Z',
        excerpt: '## Luck\n\n- What **n2** says of [her](https://example.org)',
      }),
    ];
    let saved = 'As it was.';
    const { now } = await read({
      notes,
      more: {
        getNoteTexts: async (_project: string, ids?: readonly string[]) =>
          [
            { id: 'n1', markdown: saved },
            { id: 'n2', markdown: '**Two**' },
          ].filter(({ id }) => !ids || ids.includes(id)),
      },
    });
    expect(now().notes).toEqual([
      expect.objectContaining({ id: 'n2', highlightId: null, fileId: null, pageName: null }),
      expect.objectContaining({
        id: 'n1',
        highlightId: 'c',
        fileId: 'book',
        page: 3,
        pageName: 'iii',
      }),
    ]);
    expect(now().notes![0]!.begins).toBe('Luck What n2 says of her');
    // An editor that is open saves in a pause. Whoever asks gets what is there now.
    const editor = new Autosave(
      noteSaveKey('n1'),
      async () => {
        saved = 'As it is now.';
      },
      60_000,
    );
    editor.touch();
    const [one] = await next.getNotePagesWithText('p', { ids: ['n1'] });
    expect(one).toMatchObject({ id: 'n1', text: 'As it is now.' });
    expect(await next.getNotePagesWithText('p')).toHaveLength(2);
  });
});

describe('mistakes', () => {
  const AT = '2026-12-20T00:00:00.000Z';
  const today = () => new Date().toISOString();
  const recall = {
    ask: 'When did France invade?',
    answer: '1494',
    also: ['in 1494'],
    place: PLACE,
  };
  const heart = (more: object = {}) => ({
    id: 'h',
    right: 'Two years after Columbus.',
    addedAt: AT,
    recall,
    ...more,
  });
  const idea = (more: object = {}) => ({
    id: 'i',
    said: [
      { words: 'A prince is a king.', at: AT },
      { words: 'Any ruler is one.', at: AT },
    ],
    right: 'He holds a state by himself.',
    addedAt: AT,
    ...more,
  });
  const page = (points: object[], more: object = {}) => mistakePage('page_m', { points, ...more });
  const only = async (saved: Saved) => {
    const { now } = await read({ mistakes: [mistake('m')], ...saved });
    const [one] = now().mistakes!;
    expect(await next.getMistakes('p')).toEqual([one]);
    return one!.points;
  };

  it('are the open ones, with what was said last and where the book has it', async () => {
    const { now } = await read({
      mistakes: [
        mistake('old', { createdAt: '2026-12-01T00:00:00.000Z' }),
        mistake('m'),
        mistake('over', { resolved: true }),
      ],
      artifacts: [
        mistakePage('page_old', { points: [idea({ clearedAt: AT })] }),
        page([idea(), heart()]),
        mistakePage('page_over', { points: [idea()] }),
      ],
    });
    const list = now().mistakes!;
    // By the id of its page, as `openMistake` takes it.
    expect(list.map(({ id, title }) => [id, title])).toEqual([
      ['page_m', 'Topic m'],
      ['page_old', 'Topic old'],
    ]);
    expect(list[0]!.points).toEqual([
      {
        id: 'i',
        said: 'Any ruler is one.',
        right: 'He holds a state by himself.',
        isCleared: false,
        byHeart: null,
      },
      {
        id: 'h',
        said: null,
        right: 'Two years after Columbus.',
        isCleared: false,
        byHeart: {
          question: 'When did France invade?',
          answer: '1494',
          also: ['in 1494'],
          at: { fileId: 'book', page: 12, pageName: '12', place: 'in 1494' },
        },
      },
    ]);
    expect(list[1]!.points[0]!.isCleared).toBe(true);
  });

  const hidden = {
    said: null,
    right: null,
    byHeart: { answer: null, also: [], at: null },
  };
  it.each<[string, string | null]>([
    ['was not begun yet', null],
    ['is under way', 'in_progress'],
  ])('give nothing away while a quiz about it %s', async (_, status) => {
    const [i, h] = await only({
      artifacts: [page([idea(), heart({ said: [{ words: 'In 1500.', at: AT }] })]), quiz('q', 'm')],
      runs: { q: status },
    });
    expect(h).toMatchObject({ ...hidden, byHeart: { question: recall.ask, ...hidden.byHeart } });
    expect(JSON.stringify(h)).not.toContain('1494');
    // Its page has these for all to see.
    expect(i).toMatchObject({ said: 'Any ruler is one.', right: 'He holds a state by himself.' });
  });

  it('are whole once it is handed in, and with a quiz about something else', async () => {
    const artifacts = [page([heart()]), quiz('q', 'm'), quiz('other', 'x'), quiz('plain')];
    const [h] = await only({ artifacts, runs: { q: 'submitted', other: 'in_progress' } });
    expect(h!.byHeart!.answer).toBe('1494');
  });

  it('have what their page shows during such a quiz: what was tried today', async () => {
    const artifacts = (tried: string) => [
      page([heart({ tries: [{ at: tried, answer: '1492', isRight: false }] })]),
      quiz('q', 'm'),
    ];
    const [shown] = await only({ artifacts: artifacts(today()) });
    expect(shown!.byHeart!.answer).toBe('1494');
    const [asked] = await only({ artifacts: artifacts(AT) });
    expect(asked).toMatchObject(hidden);
  });

  it('cover what holds while the page has them find it first', async () => {
    const check = (more: object) => ({ id: 'c', status: 'done', isUnderstood: false, ...more });
    const right = async (more: object, point: object = idea()) =>
      (await only({ artifacts: [page([point], more), quiz('q', 'm')] }))[0]!.right;
    expect(await right({ check: check({ status: 'pending' }) })).toBeNull();
    expect(await right({ check: check({}) })).toBeNull();
    expect(await right({ check: check({}) }, idea({ clearedAt: AT }))).not.toBeNull();
    expect(await right({ check: check({ isUnderstood: true }) })).not.toBeNull();
    useMistakeDrafts.setState({ page_m: { projectId: 'p', text: 'It is one who' } });
    expect(await right({ check: check({ isUnderstood: true }) })).toBeNull();
    // While they write, also what they got right since: it would only be copied.
    expect(await right({}, idea({ clearedAt: AT }))).toBeNull();
  });

  it('give nothing away either when a quiz about it can’t be read', async () => {
    const [h] = await only({
      artifacts: [page([heart()]), quiz('q', 'm')],
      more: { getCurrentQuizRun: async () => Promise.reject(new Error('It is broken.')) },
    });
    expect(h).toMatchObject(hidden);
  });
});

describe('the text of pages', () => {
  it('is in the order that was asked for, and null for what is no page', async () => {
    const getPageTexts = vi.fn(async (_file: string, pages: readonly number[]) =>
      pages.map((page) => (page > 90 ? null : { text: `Page ${page}`, textFrom: 'file' as const })),
    );
    await read({ more: { getPageTexts } });
    expect(await next.getPageTexts('book', [3, 0, 1.5, 91, 2])).toEqual([
      { text: 'Page 3', textFrom: 'file' },
      null,
      null,
      null,
      { text: 'Page 2', textFrom: 'file' },
    ]);
    expect(getPageTexts.mock.lastCall).toEqual(['book', [3, 91, 2]]);
    await expect(
      next.getPageTexts(
        'book',
        Array.from({ length: 21 }, (_, i) => i + 1),
      ),
    ).rejects.toThrow('up to 20 pages');
  });
});

describe('a file that is gone from the disk', () => {
  it('is refused without saying where it was', async () => {
    const path = '/home/somebody/Documents/book.pdf';
    const gone = () =>
      Promise.reject(new RpcError({ code: 'pdf_file_missing', params: { path }, message: path }));
    await read({ more: { getPageTexts: gone, checkPassages: gone } });
    const said = await Promise.all([
      next.getPageTexts('book', [1]).catch((err: unknown) => err),
      fairuzFor('flashcards')
        .checkPassages('book', [{ page: 1, passage: 'x' }])
        .catch((err: unknown) => err),
    ]);
    for (const err of said) {
      expect(err).toBeInstanceOf(Error);
      expect(JSON.stringify([err, String(err)])).not.toContain('somebody');
      expect(String(err)).toContain('pdf_file_missing');
    }
  });
});

describe('a plugin that makes cards of it', () => {
  it('asks for a word in its sentence, from any file, and for what is to be known by heart', async () => {
    const PAGES: Record<string, PageText> = {
      book: { text: 'He was lucky. But virtù did the rest. So it went.', textFrom: 'file' },
      web: { text: '# On luck\n\nIt is *fickle*. We know.', textFrom: 'file' },
      scan: { text: '', textFrom: 'not yet' },
    };
    const inText = { in: 'text', part: 0, start: 4, end: 9 } as never;
    const recall = { ask: 'When?', answer: '1494' };
    await read({
      crops: {
        book: [
          crop('word', { extractedText: 'virtù' }),
          crop('whole', { extractedText: 'Fortune is the arbiter of half our actions.', y: 0.5 }),
        ],
        web: [crop('fickle', { resourceId: 'web', extractedText: 'fickle', spot: inText })],
        scan: [
          crop('seen', { resourceId: 'scan', extractedText: 'Cesena' }),
          crop('drawing', { resourceId: 'scan', pageNum: 9, extractedText: '' }),
        ],
      },
      mistakes: [mistake('m')],
      artifacts: [
        mistakePage('page_m', {
          points: [{ id: 'h', right: 'x', addedAt: '2026-12-20T00:00:00.000Z', recall }],
        }),
      ],
      more: {
        getPageTexts: async (id: string, pages: readonly number[]) => pages.map(() => PAGES[id]!),
      },
    });
    expect(await cardsOfRecord(next, 'p')).toEqual([
      'But … did the rest. = virtù',
      'Fortune is the arbiter of half our actions.',
      '# On luck\n\nIt is *…*. = fickle',
      'Cesena',
      'When? = 1494',
    ]);
  });
});
