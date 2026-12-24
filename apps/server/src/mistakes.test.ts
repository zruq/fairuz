import {
  type AiChoice,
  type Answering,
  type AssessmentPayload,
  type MessageRole,
  type Mistake,
  type MistakePayload,
  RunAnswerSchema,
} from '@fairuz/contracts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { mistakeOf, MistakeService } from './mistakes/mistake-service.ts';
import { OwnWords } from './mistakes/own-words.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import type { ProviderManager } from './providers/manager.ts';
import { exportProjectMarkdown } from './resources/export-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { searchItems } from './search/project-search.ts';
import { textPdf } from './test-pdf.ts';
import { closedAfterTest, createTestDir, removeTestDir, waitUntil } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { QuizService } from './workflows/quiz-service.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

const IDEA = {
  errorType: 'conceptual_confusion',
  topic: 'What makes a number an eigenvalue',
  points: [
    { said: 'a nonzero scalar', right: '0 can be one too.' },
    { said: 'unchanged by the operator', right: 'The operator scales the vector.' },
  ],
};
const BY_HEART = {
  errorType: 'fact_or_rule_recall',
  topic: 'Time limit for a simple contract',
  points: [
    {
      right: 'Half of what a deed has.',
      recall: { ask: 'How long can you sue?', answer: 'six years', also: ['6 years'] },
    },
  ],
};
const HOUR = 60 * 60 * 1000;

type Generate = ProviderManager['runTextGeneration'];
/** One AI can reach several services. */
const readerOf: ProviderManager['readerOf'] = ({ providerId, model }) =>
  providerId === 'opencode' ? `opencode ${model?.split('/')[0]}` : providerId;
const CLAUDE: AiChoice = { providerId: 'claude_code', model: 'opus', effort: null };

async function setUp(generate?: Generate) {
  const dir = createTestDir('mistakes-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const library = new LibraryService(db, paths, new PdfiumService());
  const heard: string[] = [];
  const mistakes = new MistakeService({
    db,
    library,
    hasAid: (skillId) => skillId === 'interactive/make',
    onMistakeSaved: ({ resolved }) => heard.push(`mistake:${resolved}`),
    onArtifactSaved: ({ title }) => heard.push(`page:${title}`),
  });
  const profile = new ProfileService(paths.profilePath);
  const executor = new FairuzToolExecutor({ db, paths, library, mistakes, profile });
  const providers = {
    runTextGeneration: generate ?? (() => Promise.reject(new Error('none'))),
    addToChat: async (
      threadId: string,
      said: ReadonlyArray<{ role: MessageRole; content: string; ai?: AiChoice }>,
    ) => {
      for (const one of said) db.insertMessage({ threadId, ...one });
    },
    readerOf,
    readerOfText: ({ providerId, model }: Partial<Answering>) =>
      providerId ? readerOf({ providerId, model }) : null,
  };
  const ownWords = new OwnWords({ db, mistakes, providers });
  const quizzes = new QuizService({ db, providers: providers as unknown as ProviderManager });
  const project = db.createProject({ name: 'Studies' });
  const sourcePath = join(dir, 'law.pdf');
  writeFileSync(
    sourcePath,
    textPdf([
      ['Displays', 'A price in a window is no offer.'],
      ['Limits', 'A claim has to be brought within six years of the breach.'],
    ]),
  );
  const book = await library.importResource({ projectId: project.id, sourcePath, title: 'Law' });
  const run = async (tool: string, input: object, projectId = project.id) => {
    const saved: string[] = [];
    const scope = { projectId, onTurnArtifactSaved: (id: string) => saved.push(id) };
    const { output, isError } = await executor.execute(scope, tool, input);
    return { output: output as Record<string, unknown>, isError: Boolean(isError), saved };
  };
  const log = async (input: object) => {
    const { output, isError } = await run('log_mistake', input);
    expect(isError, JSON.stringify(output)).toBe(false);
    return output as { mistake: Mistake; notShown?: Array<{ what: string; why: string }> };
  };
  const pageOf = (mistake: Mistake): MistakePayload =>
    mistakeOf(db.getArtifact(mistake.artifactId))!;
  return { db, project, book, mistakes, ownWords, quizzes, run, log, pageOf, heard };
}

describe('a mistake the tutor flags', () => {
  it('gets a page, which the reply shows and the window hears of', async () => {
    const { run, db, heard, project, mistakes } = await setUp();
    const { output, saved } = await run('log_mistake', IDEA);
    const { mistake } = output as { mistake: Mistake };
    expect(saved).toEqual([mistake.artifactId]);
    expect(heard).toEqual([`page:${IDEA.topic}`, 'mistake:false']);
    expect(db.getArtifact(mistake.artifactId)).toMatchObject({
      primitive: 'mistake',
      title: IDEA.topic,
      payload: {
        points: [
          { id: 'p1', said: [{ words: 'a nonzero scalar' }], right: '0 can be one too.' },
          { id: 'p2', clearedAt: null, recall: null },
        ],
        toDo: [],
        words: '',
        chatId: null,
      },
    });
    expect(mistakes.list(project.id)).toEqual([mistake]);
    // One goes with the other.
    db.deleteArtifact(mistake.artifactId);
    expect(mistakes.list(project.id)).toEqual([]);
  });

  it('is saved without what can’t be shown, and the tutor hears why', async () => {
    const { log, pageOf, book, db, project } = await setUp();
    const at = { resourceId: book.id, pageNum: 1, what: 'See what a window does' };
    const { mistake: other } = await log({ ...IDEA, topic: 'Another idea' });
    const foreign = db.createMistake({
      projectId: db.createProject({ name: 'Private' }).id,
      errorType: 'execution_slip',
      topic: 'Secret',
      contents: { points: [], toDo: [] },
    }).artifact;
    const { mistake, notShown } = await log({
      ...IDEA,
      toDo: [
        { ...at, firstWords: 'A price in a window' },
        { ...at, what: 'Not there', firstWords: 'Nobody wrote this' },
        { ...at, what: 'No such page', pageNum: 9, firstWords: 'A price' },
        { ...at, what: 'No such file', resourceId: 'res_other' },
      ],
    });
    // The page is right though the words are not, so that is where it leads.
    expect(pageOf(mistake).toDo).toEqual([
      { kind: 'read', ...at, firstWords: 'A price in a window' },
      { kind: 'read', ...at, what: 'Not there' },
    ]);
    expect(notShown?.map(({ what }) => what)).toEqual([
      'Not there',
      'No such page',
      'No such file',
    ]);

    const made = await log({
      ...IDEA,
      toDo: [
        { what: 'Turn a vector', recipe: 'interactive/make' },
        { what: 'Open the other', itemId: other.artifactId },
        { what: 'Not theirs', itemId: foreign.id },
        { what: 'Nothing', recipe: 'nothing' },
        { what: 'Take a quiz', recipe: 'practice-drill' },
      ],
    });
    expect(pageOf(made.mistake).toDo).toEqual([
      { kind: 'aid', what: 'Turn a vector', skillId: 'interactive/make' },
      {
        kind: 'item',
        what: 'Open the other',
        item: { kind: 'artifact', id: other.artifactId },
      },
    ]);
    expect(made.notShown).toHaveLength(3);
    expect(project.id).toBe(made.mistake.projectId);
  });

  it('covers an answer only where the book has it', async () => {
    const { log, pageOf, book } = await setUp();
    const recallAt = (words: string) => ({
      ...BY_HEART,
      points: BY_HEART.points.map((point) => ({
        ...point,
        recall: { ...point.recall, place: { resourceId: book.id, pageNum: 2, words } },
      })),
    });
    const placeOf = (mistake: Mistake) => pageOf(mistake).points[0]!.recall?.place;
    const there = await log(recallAt('six years'));
    expect(placeOf(there.mistake)).toEqual({
      resourceId: book.id,
      pageNum: 2,
      words: 'six years',
    });
    const elsewhere = await log({ ...recallAt('ten years'), topic: 'Another limit' });
    expect(placeOf(elsewhere.mistake)).toBeNull();
    expect(elsewhere.notShown).toHaveLength(1);
  });

  it('holds what goes wrong about the same idea later', async () => {
    const { log, run, pageOf, mistakes, db } = await setUp();
    const { mistake } = await log(IDEA);
    const update = async (input: object) => {
      const { isError, output } = await run('update_mistake', { mistakeId: mistake.id, ...input });
      expect(isError, JSON.stringify(output)).toBe(false);
    };
    const states = () =>
      pageOf(mistake).points.map(({ id, clearedAt }) => [id, clearedAt !== null]);
    // Only what is sent changes, and nothing moves under the learner.
    await update({ points: [{ id: 'p1', right: 'Better.', cleared: true }] });
    expect(pageOf(mistake).points[0]).toMatchObject({
      right: 'Better.',
      said: [{ words: 'a nonzero scalar' }],
    });
    expect(states()).toEqual([
      ['p1', true],
      ['p2', false],
    ]);
    await update({ points: [{ id: 'p2', cleared: true }], resolved: true });
    mistakes.savePage(mistake.id, (payload) => ({
      ...payload,
      words: 'Mine',
      check: {
        id: 'c',
        status: 'done',
        isUnderstood: true,
        reply: 'So it is.',
        readBy: null,
        error: null,
      },
    }));

    // Something else about it: it comes first, and the mistake is one of theirs again. What they
    // wrote stays to go on from.
    await update({ points: [{ said: '2v goes with 6', right: 'It goes with 3 as well.' }] });
    expect(states()).toEqual([
      ['p3', false],
      ['p1', true],
      ['p2', true],
    ]);
    expect(pageOf(mistake)).toMatchObject({ words: 'Mine', check: null });
    expect(db.getMistake(mistake.id)).toMatchObject({ resolved: false, timesReopened: 1 });

    // The same thing once more.
    await update({ points: [{ id: 'p1', said: 'The zero operator has none.' }] });
    expect(pageOf(mistake).points[1]).toMatchObject({
      id: 'p1',
      clearedAt: null,
      said: [{ words: 'a nonzero scalar' }, { words: 'The zero operator has none.' }],
    });
    const { isError, output } = await run('update_mistake', {
      mistakeId: mistake.id,
      points: [{ id: 'p9', cleared: true }],
    });
    expect(isError).toBe(true);
    expect(JSON.stringify(output)).toContain('p3, p1, p2');
  });

  it('is one of theirs again when the same thing goes wrong, also one they put away themselves', async () => {
    const { log, run, mistakes, db } = await setUp();
    const { mistake } = await log(IDEA);
    // Nothing on its page was cleared up.
    mistakes.set(mistake.id, true, 'learner');
    const change = (point: object) =>
      run('update_mistake', { mistakeId: mistake.id, points: [{ id: 'p1', ...point }] });
    await change({ right: 'Better.' });
    expect(db.getMistake(mistake.id)?.resolved).toBe(true);
    await change({ said: 'So 0 is none.' });
    expect(db.getMistake(mistake.id)?.resolved).toBe(false);
  });

  it('has something to do again when it is taken up again', async () => {
    const { log, run, mistakes, pageOf } = await setUp();
    const { mistake } = await log(IDEA);
    const points = ['p1', 'p2'].map((id) => ({ id, cleared: true }));
    await run('update_mistake', { mistakeId: mistake.id, points, resolved: true });
    mistakes.set(mistake.id, false, 'learner');
    expect(pageOf(mistake).points.map(({ clearedAt }) => clearedAt)).toEqual([null, null]);
  });

  it('tells the tutor what it needs to change it: the points by id, and all there is to do', async () => {
    const { log, run, book } = await setUp();
    const toDo = [
      { what: 'See it', resourceId: book.id, pageNum: 1, firstWords: 'A price in a window' },
      { what: 'Turn a vector', recipe: 'interactive/make' },
    ];
    const recall = { ...BY_HEART.points[0]!.recall, place: undefined };
    const place = { resourceId: book.id, pageNum: 2, words: 'ten years' };
    const { mistake, points, notShown } = (await log({
      ...BY_HEART,
      points: [{ right: 'Half.', recall: { ...recall, place } }],
      toDo,
    })) as Awaited<ReturnType<typeof log>> & { points: unknown };
    expect(points).toEqual([{ id: 'p1', right: 'Half.' }]);
    expect(notShown?.[0]?.what).toContain('How long can you sue?');
    // As it was sent, so that it can be sent again.
    const { output } = await run('get_weak_spots', {});
    expect(output.openMistakes).toMatchObject([{ id: mistake.id, toDo }]);
    const page = await run('get_artifact', { artifactId: mistake.artifactId });
    const kept = { ask: 'How long can you sue?', answer: 'six years', also: ['6 years'] };
    expect(page.output).toMatchObject({
      artifact: {
        mistakeId: mistake.id,
        payload: { toDo, points: [{ id: 'p1', recall: kept }] },
      },
    });
  });

  it('keeps both of two changes that are made at once', async () => {
    const { log, run, pageOf, book } = await setUp();
    const { mistake } = await log(IDEA);
    const place = { resourceId: book.id, pageNum: 2, words: 'six years' };
    const add = (right: string) =>
      run('update_mistake', {
        mistakeId: mistake.id,
        points: [{ right, recall: { ask: `${right}?`, answer: 'six years', place } }],
      });
    await Promise.all([add('One'), add('Two')]);
    const { points } = pageOf(mistake);
    expect(
      points
        .map(({ right }) => right)
        .slice(0, 2)
        .toSorted(),
    ).toEqual(['One', 'Two']);
    expect(new Set(points.map(({ id }) => id)).size).toBe(4);
  });

  it('can get a better name, with its page', async () => {
    const { log, run, db, heard } = await setUp();
    const { mistake } = await log(IDEA);
    await run('update_mistake', { mistakeId: mistake.id, topic: 'Eigenvalues and their vectors' });
    expect(db.getMistake(mistake.id)?.topic).toBe('Eigenvalues and their vectors');
    expect(db.getArtifact(mistake.artifactId)?.title).toBe('Eigenvalues and their vectors');
    expect(heard).toContain('page:Eigenvalues and their vectors');
  });

  it('is not made, overwritten or read from another project', async () => {
    const { log, run, db } = await setUp();
    const { mistake } = await log(IDEA);
    const { artifactId } = mistake;
    const quiz = { title: 'x', items: [{ id: 'q1', kind: 'short_answer', prompt: 'x' }] };
    expect((await run('save_quiz', { ...quiz, artifactId })).isError).toBe(true);
    expect(db.getArtifact(artifactId)).toMatchObject({ primitive: 'mistake' });
    const other = db.createProject({ name: 'Private' });
    const foreign = { mistakeId: mistake.id, resolved: true };
    expect((await run('update_mistake', foreign, other.id)).isError).toBe(true);
    expect(db.getMistake(mistake.id)?.resolved).toBe(false);
  });

  it('is what the tutor goes by later, and is in the export', async () => {
    const { log, run, db, project } = await setUp();
    await log(IDEA);
    const { output } = await run('get_weak_spots', {});
    expect(output.openMistakes).toMatchObject([
      { topic: IDEA.topic, points: [{ id: 'p1', right: '0 can be one too.' }, { id: 'p2' }] },
    ]);
    const { markdown } = exportProjectMarkdown(db, '', project.id, false);
    expect(markdown).toContain('0 can be one too.');
  });
});

describe('something to know by heart', () => {
  /** A mistake flagged at noon, and tries so many hours after that. */
  const byHeart = async () => {
    const t = await setUp();
    const { mistake } = await t.log(BY_HEART);
    const noon = new Date(2026, 5, 1, 12);
    const isFlagged = (at: Date) =>
      t.db.db
        .prepare('UPDATE mistakes SET created_at = ?, updated_at = ? WHERE id = ?')
        .run(at.toISOString(), at.toISOString(), mistake.id);
    isFlagged(noon);
    const isAdded = (at: Date) =>
      t.mistakes.savePage(mistake.id, (payload) => ({
        ...payload,
        points: payload.points.map((point) => ({ ...point, addedAt: at.toISOString() })),
      }));
    isAdded(noon);
    const tried = (answer: string, hours: number, pointId = 'p1') =>
      t.mistakes.recall({ mistakeId: mistake.id, pointId, answer }, new Date(+noon + hours * HOUR))
        .mistake;
    return { ...t, mistake, tried, isFlagged, isAdded, noon };
  };

  it('is put away when it is right on a later day than the answer was seen', async () => {
    const { mistake, tried, pageOf } = await byHeart();
    // It was just explained: that says nothing yet.
    expect(tried('Six years.', 1).resolved).toBe(false);
    // Wrong first, and then with the answer in sight.
    expect(tried('ten years', 48).resolved).toBe(false);
    expect(tried('six years', 48.1).resolved).toBe(false);
    expect(tried('6 years', 72)).toMatchObject({ resolved: true, resolvedBy: 'learner' });
    expect(
      pageOf(mistake).points[0]!.tries.map(({ isRight, isOver }) => [isRight, isOver]),
    ).toEqual([
      [true, false],
      [false, false],
      [true, false],
      [true, true],
    ]);
  });

  it('is not put away minutes later because it is another day', async () => {
    const { tried } = await byHeart();
    // Two minutes before midnight, and one after.
    expect(tried('ten years', 11.97).resolved).toBe(false);
    expect(tried('six years', 12.02).resolved).toBe(false);
    expect(tried('six years', 21).resolved).toBe(false);
    expect(tried('six years', 40).resolved).toBe(true);
  });

  it('has to be right on a later day again once it came back', async () => {
    const { db, mistake, run, tried, isFlagged, noon } = await byHeart();
    expect(tried('six years', 24).resolved).toBe(true);
    const again = { id: 'p1', cleared: false };
    await run('update_mistake', { mistakeId: mistake.id, points: [again] });
    isFlagged(new Date(+noon + 240 * HOUR));
    expect(tried('six years', 241).resolved).toBe(false);
    expect(tried('six years', 264).resolved).toBe(true);
    expect(db.getMistake(mistake.id)?.timesReopened).toBe(1);
  });

  it('stays taken up again until it is known on a later day', async () => {
    const { mistake, mistakes, tried, isFlagged, noon, pageOf } = await byHeart();
    expect(tried('six years', 24).resolved).toBe(true);
    mistakes.set(mistake.id, false, 'learner');
    isFlagged(new Date(+noon + 30 * HOUR));
    expect(tried('ten years', 31).resolved).toBe(false);
    expect(tried('six years', 32).resolved).toBe(false);
    expect(pageOf(mistake).points[0]!.clearedAt).toBeNull();
    expect(tried('six years', 56).resolved).toBe(true);
  });

  it('is not cleared up any more once it is wrong again', async () => {
    const { mistake, run, tried, pageOf } = await byHeart();
    const more = { right: 'Twice that.', recall: { ask: 'And with a deed?', answer: '12 years' } };
    await run('update_mistake', { mistakeId: mistake.id, points: [more] });
    const isCleared = () =>
      pageOf(mistake).points.find(({ id }) => id === 'p1')!.clearedAt !== null;
    tried('six years', 24);
    expect(isCleared()).toBe(true);
    tried('ten years', 48);
    expect(isCleared()).toBe(false);
  });

  it('is over as well when the tutor had cleared it up before', async () => {
    const { mistake, run, tried } = await byHeart();
    await run('update_mistake', { mistakeId: mistake.id, points: [{ id: 'p1', cleared: true }] });
    expect(tried('six years', 1).resolved).toBe(false);
    expect(tried('six years', 25)).toMatchObject({ resolved: true, resolvedBy: 'learner' });
    // Wrong on its page, it is on their list again.
    expect(tried('ten years', 49).resolved).toBe(false);
  });

  it('is still asked for after an update that sends it empty', async () => {
    const { mistake, run, pageOf } = await byHeart();
    const points = [{ id: 'p1', cleared: true, recall: null }];
    expect((await run('update_mistake', { mistakeId: mistake.id, points })).isError).toBe(false);
    expect(pageOf(mistake).points[0]!.recall?.answer).toBe('six years');
  });

  it('is over once all of it is known', async () => {
    const { mistake, run, tried, isAdded, noon, pageOf } = await byHeart();
    const more = { right: 'Twice that.', recall: { ask: 'And with a deed?', answer: '12 years' } };
    await run('update_mistake', { mistakeId: mistake.id, points: [more] });
    isAdded(noon);
    expect(tried('six years', 24).resolved).toBe(false);
    expect(pageOf(mistake).points.map(({ id, clearedAt }) => [id, clearedAt !== null])).toEqual([
      ['p2', false],
      ['p1', true],
    ]);
    expect(tried('12 years', 25, 'p2').resolved).toBe(true);
  });

  it('is not asked of an idea, nor explained in words', async () => {
    const { log, mistakes, ownWords } = await setUp();
    const idea = (await log(IDEA)).mistake.id;
    const byHeart = (await log(BY_HEART)).mistake.id;
    const recall = (mistakeId: string) =>
      mistakes.recall({ mistakeId, pointId: 'p1', answer: 'x' });
    expect(() => recall(idea)).toThrow();
    expect(() => ownWords.check({ mistakeId: byHeart, words: 'x' })).toThrow();
    expect(() => recall('mst_gone')).toThrow('Mistake not found');
  });
});

describe('an idea in their own words', () => {
  const says = (text: string) =>
    Promise.resolve({
      text,
      providerId: 'opencode' as const,
      model: null,
      stopReason: 'end_turn' as const,
    });

  /** Hands words in, and waits until they were read. */
  const checked = async (
    t: Awaited<ReturnType<typeof setUp>>,
    mistake: Mistake,
    words: string,
    ai?: AiChoice,
  ) => {
    t.ownWords.check({ mistakeId: mistake.id, words, ai });
    await waitUntil(() => t.pageOf(mistake).check?.status !== 'pending');
    return t.pageOf(mistake);
  };

  it('is read by the tutor, and what is left goes on in a chat', async () => {
    const asked: Array<Parameters<Generate>[0]> = [];
    const replies = [
      'right: 2\nwrong: 1\nWhat are the eigenvalues of $T = 0$?',
      'right: 1, 2\nwrong: none\nAny scalar counts now.',
    ];
    const t = await setUp((input) => {
      asked.push(input);
      return says(replies.shift()!);
    });
    const { mistake } = await t.log(IDEA);
    const kept = t.ownWords.check({
      mistakeId: mistake.id,
      words: 'A nonzero scalar that scales some vector.',
      ai: CLAUDE,
    });
    expect(mistakeOf(kept.artifact)).toMatchObject({
      words: 'A nonzero scalar that scales some vector.',
      check: { status: 'pending' },
    });
    await waitUntil(() => t.pageOf(mistake).check?.status !== 'pending');
    const { check, points, chatId } = t.pageOf(mistake);
    expect(check).toMatchObject({ status: 'done', isUnderstood: false });
    expect(points.map(({ clearedAt }) => clearedAt !== null)).toEqual([false, true]);
    expect(asked[0]).toMatchObject({ providerId: 'claude_code', model: 'opus' });
    expect(asked[0]!.prompt).toContain('a nonzero scalar');

    // It begins with what was said on the page.
    expect(t.db.getThread(chatId!)).toMatchObject({ title: IDEA.topic, ai: CLAUDE });
    const said = () => t.db.listMessages(chatId!).map(({ role, content }) => [role, content]);
    const wroteIt = t.db.db.prepare("SELECT ai_json FROM messages WHERE role = 'assistant'").all();
    expect(wroteIt.map((row) => JSON.parse(String(row.ai_json)))).toEqual([CLAUDE]);
    expect(said()).toEqual([
      ['user', 'A nonzero scalar that scales some vector.'],
      ['assistant', 'What are the eigenvalues of $T = 0$?'],
    ]);
    expect(t.db.getMistakeOfChat(t.db.getThread(chatId!)!)?.id).toBe(mistake.id);

    // The next words are read by the AI of that chat, which knows what was said there.
    t.db.insertMessage({ threadId: chatId!, role: 'user', content: 'It has none.' });
    const other: AiChoice = { providerId: 'antigravity_cli', model: null, effort: null };
    const after = await checked(t, mistake, 'A scalar that scales some nonzero vector.', other);
    expect(asked[1]).toMatchObject({ providerId: 'claude_code' });
    expect(asked[1]!.prompt).toContain('It has none.');
    expect(after).toMatchObject({ chatId, check: { isUnderstood: true } });
    expect(said()).toHaveLength(5);
    // Having explained it well once does not show that it is over.
    expect(t.db.getMistake(mistake.id)?.resolved).toBe(false);
  });

  it('is not right when something else in it is wrong, which is on the page from then on', async () => {
    const prompts: string[] = [];
    const replies = [
      'right: 2\nwrong: none\nalso wrong: for every vector\nholds: One vector is enough.\nWhat does $T$ do to the others?',
      'right: 1, 2, 3\nwrong: none\nOne is enough.',
    ];
    const t = await setUp(({ prompt }) => {
      prompts.push(prompt);
      return says(replies.shift()!);
    });
    const { mistake } = await t.log(IDEA);
    const cleared = ['p1', 'p2'].map((id) => ({ id, cleared: true }));
    await t.run('update_mistake', { mistakeId: mistake.id, points: cleared, resolved: true });
    const after = await checked(t, mistake, 'A scalar for every vector.');
    expect(after.points.map(({ id, clearedAt }) => [id, clearedAt !== null])).toEqual([
      ['p3', false],
      ['p1', true],
      ['p2', true],
    ]);
    expect(after.points[0]).toMatchObject({
      said: [{ words: 'for every vector' }],
      right: 'One vector is enough.',
    });
    expect(after.check).toMatchObject({
      isUnderstood: false,
      reply: 'What does $T$ do to the others?',
    });
    expect(after.chatId).not.toBeNull();
    expect(t.db.getMistake(mistake.id)?.resolved).toBe(false);
    // The next words are read with it.
    expect(await checked(t, mistake, 'For some vector.')).toMatchObject({
      check: { isUnderstood: true },
    });
    expect(prompts[1]).toContain('for every vector');
  });

  it('is read on a page with nothing on it yet', async () => {
    const t = await setUp(() =>
      says(
        'right: none\nwrong: none\nalso wrong: a nonzero scalar\nholds: 0 can be one too.\nWhat has the zero operator?',
      ),
    );
    const { mistake } = t.db.createMistake({
      projectId: t.project.id,
      errorType: 'conceptual_confusion',
      topic: 'What makes a number an eigenvalue',
      contents: { points: [], toDo: [] },
    });
    const { points, check, chatId } = await checked(t, mistake, 'A nonzero scalar.');
    expect(points).toMatchObject([{ id: 'p1', said: [{ words: 'a nonzero scalar' }] }]);
    expect(check?.isUnderstood).toBe(false);
    expect(chatId).not.toBeNull();
  });

  it('leaves what the tutor adds meanwhile, and is on their list again when it is wrong', async () => {
    const replies: Array<(text: string) => void> = [];
    const t = await setUp(
      () => new Promise((resolve) => replies.push((text) => void says(text).then(resolve))),
    );
    const { mistake } = await t.log(IDEA);
    const read = async (words: string, reply: string, meanwhile?: () => Promise<unknown>) => {
      t.ownWords.check({ mistakeId: mistake.id, words });
      await waitUntil(() => replies.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await meanwhile?.();
      replies.shift()!(reply);
      await waitUntil(() => t.pageOf(mistake).check?.status === 'done');
      return t.pageOf(mistake);
    };
    const points = [
      { id: 'p1', said: 'The zero operator has none.' },
      { said: '2v goes with 6', right: 'It goes with 3 as well.' },
    ];
    const after = await read('x', 'right: 1, 2\nwrong: none\nIt counts.', () =>
      t.run('update_mistake', { mistakeId: mistake.id, points }),
    );
    expect(after.points.map(({ id, clearedAt }) => [id, clearedAt !== null])).toEqual([
      ['p3', false],
      ['p1', false],
      ['p2', true],
    ]);
    // The words had right what was asked of them, so there is no question to go on from.
    expect(after).toMatchObject({ chatId: null, check: { isUnderstood: true } });

    t.mistakes.set(mistake.id, true, 'learner');
    await read('y', 'right: none\nwrong: 2\nAnd here?');
    expect(t.db.getMistake(mistake.id)?.resolved).toBe(false);
  });

  it('is not told of by one AI to another', async () => {
    const asked: string[] = [];
    const t = await setUp(({ prompt }) => {
      asked.push(prompt);
      return says('right: none\nwrong: 1\nDoes 0 count?');
    });
    const { mistake } = await t.log(IDEA);
    const openCode = (model: string): AiChoice => ({ providerId: 'opencode', model, effort: null });
    /** As when the chat was deleted, so that it is up to Settings who reads the words. */
    const checkWithout = async (words: string, ai: AiChoice) => {
      const { chatId } = t.pageOf(mistake);
      if (chatId) t.db.deleteThread(chatId);
      await checked(t, mistake, words, ai);
      return asked.at(-1)!;
    };
    await checkWithout('My first words.', openCode('ollama/qwen3'));
    expect(await checkWithout('My second.', openCode('ollama/gemma4'))).toContain(
      'My first words.',
    );
    expect(await checkWithout('My third.', openCode('openrouter/qwen3'))).not.toMatch(
      /My (first|second)/,
    );
    expect(await checkWithout('My fourth.', CLAUDE)).not.toMatch(/My (first|second|third)/);
  });

  it('needs no chat when nothing is left, and a new one when the first is gone', async () => {
    const replies = [
      'right: 1, 2\nwrong: none\nIt counts.',
      'right: 2\nwrong: 1\nDoes 0 count?',
      'right: none\nwrong: 1\nAnd here?',
    ];
    const t = await setUp(() => says(replies.shift()!));
    const { mistake } = await t.log(IDEA);
    expect(await checked(t, mistake, 'x')).toMatchObject({
      chatId: null,
      check: { isUnderstood: true },
    });
    // What was right before can be wrong again.
    const { chatId, points } = await checked(t, mistake, 'y');
    expect(points.map(({ clearedAt }) => clearedAt !== null)).toEqual([false, true]);
    t.db.deleteThread(chatId!);
    const after = await checked(t, mistake, 'z');
    expect(after.chatId).not.toBe(chatId);
    expect(t.db.listMessages(after.chatId!)).toHaveLength(2);
  });

  it('is asked for once more when the reply can’t be read, and then says so', async () => {
    let calls = 0;
    const t = await setUp(() => says(`Hm. ${++calls}`));
    const { mistake } = await t.log(IDEA);
    t.ownWords.check({ mistakeId: mistake.id, words: 'x' });
    await waitUntil(() => t.pageOf(mistake).check?.status === 'failed');
    expect(calls).toBe(2);
    expect(t.pageOf(mistake)).toMatchObject({
      words: 'x',
      check: { error: { code: 'words_unread' } },
    });
  });

  it('keeps a late reply off words that were sent since', async () => {
    const answers: Array<(text: string) => void> = [];
    const t = await setUp(
      () => new Promise((resolve) => answers.push((text) => void says(text).then(resolve))),
    );
    const { mistake } = await t.log(IDEA);
    t.ownWords.check({ mistakeId: mistake.id, words: 'first' });
    t.ownWords.check({ mistakeId: mistake.id, words: 'second' });
    await waitUntil(() => answers.length === 2);
    answers[1]!('right: 1, 2\nwrong: none\nAbout the second.');
    await waitUntil(() => t.pageOf(mistake).check?.status === 'done');
    answers[0]!('right: none\nwrong: 1\nAbout the first.');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(t.pageOf(mistake)).toMatchObject({
      words: 'second',
      check: { isUnderstood: true, reply: 'About the second.' },
    });
  });

  it('is not left waiting when the app was closed meanwhile', async () => {
    const t = await setUp(() => new Promise(() => {}));
    const { mistake } = await t.log(IDEA);
    t.ownWords.check({ mistakeId: mistake.id, words: 'x' });
    t.ownWords.settleInterrupted();
    expect(t.pageOf(mistake)).toMatchObject({ words: 'x', check: { status: 'failed' } });
  });

  it('is not told twice that something is wrong', async () => {
    const replies = [
      'right: 2\nwrong: 1\nalso wrong: A nonzero scalar.\nholds: Zero counts.\nAnd $0$?',
      'right: 1, 2\nwrong: none\nalso wrong: for every vector\nholds: One is enough.\nAnd here?',
      'right: 1, 2\nwrong: none\nalso wrong: “for every vector”\nholds: One is enough.\nAnd there?',
    ];
    const t = await setUp(() => says(replies.shift()!));
    const { mistake } = await t.log(IDEA);
    const states = ({ points }: MistakePayload) =>
      points.map(({ id, clearedAt }) => [id, clearedAt !== null]);
    // In the list, whatever it is called.
    expect(states(await checked(t, mistake, 'x'))).toEqual([
      ['p1', false],
      ['p2', true],
    ]);
    const open = [
      ['p3', false],
      ['p1', true],
      ['p2', true],
    ];
    expect(states(await checked(t, mistake, 'y'))).toEqual(open);
    const again = await checked(t, mistake, 'y');
    expect(states(again)).toEqual(open);
    expect(again.check?.isUnderstood).toBe(false);
  });

  it('is asked for again when it is not clear what was found, and never counts as right then', async () => {
    const unclear = 'right: 1, 2\nwrong: none\nalso wrong: for every vector\nWhat of the others?';
    const t = await setUp(() => says(unclear));
    const { mistake } = await t.log(IDEA);
    expect((await checked(t, mistake, 'x')).check).toMatchObject({
      status: 'failed',
      isUnderstood: false,
    });
  });
});

it('is found by what it says, but not by an answer that is to be remembered', async () => {
  const { log, db, project } = await setUp();
  await log(IDEA);
  await log(BY_HEART);
  const found = (query: string) => searchItems(db, project.id, query).map(({ title }) => title);
  expect(found('scales')).toEqual([IDEA.topic]);
  expect(found('sue')).toEqual([BY_HEART.topic]);
  expect(found('six years')).toEqual([]);
});

describe('a quiz about a mistake', () => {
  const quiz = (mistakeId: string) => ({
    title: 'Eigenvalues',
    mode: 'practice',
    mistakeId,
    items: ['q1', 'q2'].map((id) => ({
      id,
      kind: 'mcq',
      prompt: `${id}?`,
      choices: [
        { text: 'Yes', right: true },
        { text: 'No', right: false },
      ],
    })),
  });

  it('shows on its page once it is handed in, the last one only', async () => {
    const { log, run, quizzes, mistakes, project, db } = await setUp();
    const { mistake } = await log(IDEA);
    const lastQuiz = () => mistakes.list(project.id)[0]!.lastQuiz;
    const take = async (answers: Record<string, string>) => {
      const { output } = await run('save_quiz', quiz(mistake.id));
      const { artifactId: id } = output as { artifactId: string };
      const sitting = quizzes.start(project.id, id);
      expect(lastQuiz()?.artifactId).not.toBe(id);
      const { items } = db.getArtifact(id)!.payload as AssessmentPayload;
      // By its words: the choices do not stand in the order they were sent in.
      const pick = (item: string, said: string) =>
        items.find((each) => each.id === item)!.choices.find(({ text }) => text === said)!.id;
      quizzes.submit({
        runId: sitting.id,
        answers: Object.fromEntries(
          Object.entries(answers).map(([item, said]) => [
            item,
            RunAnswerSchema.parse({ response: pick(item, said) }),
          ]),
        ),
      });
      return id;
    };
    expect(lastQuiz()).toBeNull();
    const first = await take({ q1: 'Yes', q2: 'No' });
    expect(lastQuiz()).toMatchObject({ artifactId: first, correct: 1, total: 2 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await take({ q1: 'Yes', q2: 'Yes' });
    expect(lastQuiz()).toMatchObject({ artifactId: second, correct: 2, total: 2 });
  });

  it('shows the answer too, so what is right after it on the same day says nothing', async () => {
    const { log, run, quizzes, mistakes, project, db } = await setUp();
    const { mistake } = await log(BY_HEART);
    const before = new Date(Date.now() - 72 * HOUR).toISOString();
    db.db.prepare('UPDATE mistakes SET updated_at = ? WHERE id = ?').run(before, mistake.id);
    mistakes.savePage(mistake.id, (payload) => ({
      ...payload,
      points: payload.points.map((point) => ({ ...point, addedAt: before })),
    }));
    const { output } = await run('save_quiz', quiz(mistake.id));
    const { artifactId: id } = output as { artifactId: string };
    quizzes.submit({ runId: quizzes.start(project.id, id).id, answers: {} });
    const { mistake: after } = mistakes.recall({
      mistakeId: mistake.id,
      pointId: 'p1',
      answer: 'six years',
    });
    expect(after.resolved).toBe(false);
  });

  it('is refused for a mistake that is not there', async () => {
    const { run } = await setUp();
    expect((await run('save_quiz', quiz('mst_gone'))).isError).toBe(true);
  });
});
