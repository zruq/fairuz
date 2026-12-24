import {
  type AssessmentItem,
  AssessmentItemSchema,
  type Attempt,
  type RunAnswer,
  RunAnswerSchema,
} from '@fairuz/contracts';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import type { ProviderManager } from './providers/manager.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { createTestDir, removeTestDir } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { QuizService } from './workflows/quiz-service.ts';

const dirs: string[] = [];
const databases: FairuzDatabase[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

/** `right` are the choices that are, by their ids. */
const question = (
  id: string,
  prompt: string,
  { right = ['a'], ...more }: Partial<AssessmentItem> & { right?: string[] } = {},
) =>
  AssessmentItemSchema.parse({
    id,
    kind: 'mcq',
    prompt,
    choices: [
      { id: 'a', text: `Right: ${prompt}` },
      { id: 'b', text: `Wrong: ${prompt}`, why: 'It looks alike' },
      ...(right.length > 1 ? [{ id: 'c', text: `As well: ${prompt}` }] : []),
    ].map((choice) => ({ ...choice, right: right.includes(choice.id) })),
    ...more,
  });
const essay = (id: string, prompt: string, rubric = 'Says why') =>
  AssessmentItemSchema.parse({ id, kind: 'free_response', prompt, rubric });
const answer = (response: string, more: Partial<RunAnswer> = {}) =>
  RunAnswerSchema.parse({ response, ...more });

function setUp() {
  const dir = createTestDir('lasting-answers-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  databases.push(db);
  const project = db.createProject({ name: 'Geography' });
  const told: Attempt[] = [];
  const grader = { reply: '', prompts: [] as string[] };
  const providers = {
    supportsImageInput: () => false,
    runTextGeneration: ({ prompt }: { prompt: string }) => {
      grader.prompts.push(prompt);
      return grader.reply
        ? Promise.resolve({ text: grader.reply, providerId: 'codex', model: 'gpt-test' })
        : Promise.reject(new Error('offline'));
    },
  } as unknown as ProviderManager;
  const quizzes = new QuizService({ db, providers, onAttemptSaved: (a) => told.push(a) });
  const tools = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
  });
  const save = (items: AssessmentItem[], id?: string, mode = 'practice') =>
    db.saveArtifact({
      ...(id ? { id } : {}),
      projectId: project.id,
      primitive: 'assessment',
      title: 'Capitals',
      payload: { mode: mode as 'practice', timeLimitSeconds: null, instructions: '', items },
    }).id;
  const take = (quizId: string, answers: Record<string, RunAnswer>) =>
    quizzes.submit({ runId: quizzes.start(project.id, quizId).id, answers });
  const count = (table: string) =>
    (db.db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  const call = async (name: string, input: object) =>
    (await tools.execute({ projectId: project.id }, name, input)).output as Record<string, unknown>;
  const answersOf = (runId: string) => db.listAttempts({ projectId: project.id, runId });
  return { db, project, quizzes, told, grader, save, take, count, call, answersOf };
}
const settled = () => new Promise((done) => setTimeout(done, 20));

describe('answers and their questions', () => {
  it('keeps what was asked when the quiz is rewritten under the same ids', () => {
    const { db, project, quizzes, save, take } = setUp();
    const quiz = save([question('q1', 'France?'), question('q2', 'Spain?')]);
    const { run } = take(quiz, { q1: answer('b') });
    save([question('q1', 'Italy?')], quiz);

    const now = quizzes.current(project.id, quiz);
    expect(now.run?.id).toBe(run?.id);
    expect(now.run?.items.map((item) => item.prompt)).toEqual(['France?', 'Spain?']);
    const [attempt] = now.attempts.filter((a) => a.itemId === 'q1');
    expect(db.questions.get(attempt!.questionId)?.prompt).toBe('France?');
    // The next sitting asks what the quiz says now.
    expect(quizzes.start(project.id, quiz).items.map((item) => item.prompt)).toEqual(['Italy?']);
    // An earlier one can still be looked at.
    expect(quizzes.current(project.id, quiz, run!.id).attempts).toHaveLength(2);
  });

  it('keeps the answers of a deleted quiz, unless they are to go as well', () => {
    const { db, save, take, count } = setUp();
    const quiz = save([question('q1', 'France?'), question('q2', 'Spain?')]);
    take(quiz, { q1: answer('b') });
    const unanswered = save([question('q1', 'Peru?')]);
    db.createAssessmentRun({
      projectId: db.listProjects()[0]!.id,
      artifactId: unanswered,
      itemIds: null,
    });
    expect(count('asked_questions')).toBe(3);

    expect(db.deleteArtifact(quiz)).toBe(true);
    expect([count('attempts'), count('assessment_runs')]).toEqual([2, 1]);
    // Among them the one that is being asked in the other quiz.
    expect(count('asked_questions')).toBe(3);
    expect(db.deleteArtifact(unanswered)).toBe(true);
    expect(count('asked_questions')).toBe(2);
    expect(db.deleteArtifact(quiz)).toBe(false);

    const other = save([question('q1', 'France?'), question('q2', 'Chile?')]);
    take(other, { q1: answer('a') });
    db.deleteArtifact(other, { withAnswers: true });
    // “France?” was asked in the first quiz too.
    expect([count('attempts'), count('asked_questions')]).toEqual([2, 2]);
  });

  it('records a checked answer at once, as it was then, and only once', () => {
    const { project, quizzes, told, save, answersOf } = setUp();
    const quiz = save([question('q1', 'France?'), question('q2', 'Spain?')]);
    const run = quizzes.start(project.id, quiz);
    const checked = answer('b', { checked: true, confidence: 'guess', seconds: 12 });
    quizzes.saveAnswers(run.id, { q1: checked, q2: answer('a') });
    expect(answersOf(run.id)).toMatchObject([
      { itemId: 'q1', isCorrect: false, confidence: 'guess', seconds: 12 },
    ]);
    // Not a result yet.
    expect(quizzes.current(project.id, quiz).attempts).toEqual([]);

    // After the solution was shown.
    const later = { ...checked, confidence: 'sure', hintsUsed: 2 } as const;
    const { attempts } = quizzes.submit({ runId: run.id, answers: { q1: later } });
    expect(attempts).toHaveLength(2);
    expect(attempts.find((a) => a.itemId === 'q1')).toMatchObject({
      confidence: 'guess',
      hintsUsed: 0,
    });
    // Told of all of them, so that a plan can count the quiz.
    expect(told.map((a) => a.itemId).toSorted()).toEqual(['q1', 'q2']);
  });

  it('keeps checked answers when the sitting is started again', () => {
    const { project, quizzes, save, answersOf } = setUp();
    const quiz = save([question('q1', 'France?'), question('q2', 'Spain?')]);
    const run = quizzes.start(project.id, quiz);
    quizzes.saveAnswers(run.id, { q1: answer('b', { checked: true }) });
    quizzes.start(project.id, quiz);
    expect(answersOf(run.id)).toHaveLength(1);
  });

  it('lets a quiz change under a sitting without changing what was answered', () => {
    const { project, quizzes, save } = setUp();
    const quiz = save([
      question('q1', 'France?'),
      question('q2', 'Spain?'),
      question('q3', 'Peru?'),
    ]);
    const run = quizzes.start(project.id, quiz);
    quizzes.saveAnswers(run.id, { q1: answer('b'), q3: answer('a') });
    save([question('q1', 'Italy?'), question('q2', 'Portugal?'), question('q4', 'Chile?')], quiz);

    const now = quizzes.current(project.id, quiz).run!;
    expect(now.id).toBe(run.id);
    // Answered ones as they were read, also the one that is gone; the others follow the quiz.
    expect(now.items.map((item) => [item.id, item.prompt])).toEqual([
      ['q1', 'France?'],
      ['q2', 'Portugal?'],
      ['q4', 'Chile?'],
      ['q3', 'Peru?'],
    ]);
    const { attempts } = quizzes.submit({ runId: run.id, answers: now.answers });
    expect(attempts.filter((a) => a.isCorrect).map((a) => a.itemId)).toEqual(['q3']);
  });

  it('marks an open answer with a corrected key, and leaves a marked one as it was', () => {
    const { db, project, quizzes, save, take } = setUp();
    const wrongKey = question('q1', 'France?', { right: ['b'] });
    const quiz = save([wrongKey]);
    const first = take(quiz, { q1: answer('a') }).attempts[0]!;
    expect(first.isCorrect).toBe(false);

    const run = quizzes.start(project.id, quiz);
    // As the window sends it, also after the key was corrected: they have not touched it since.
    const answers = { q1: answer('a', { questionId: run.items[0]!.questionId }) };
    quizzes.saveAnswers(run.id, answers);
    save([question('q1', 'France?')], quiz);
    quizzes.saveAnswers(run.id, answers);
    const { attempts } = quizzes.submit({ runId: run.id, answers });
    expect(attempts[0]?.isCorrect).toBe(true);
    expect(db.getAttempt(first.id)?.isCorrect).toBe(false);
    expect(db.questions.get(first.questionId)?.choices.map(({ right }) => right)).toEqual([
      false,
      true,
    ]);
  });

  it('marks a question with several right choices by all of them, and by nothing else', async () => {
    const { save, take, call } = setUp();
    const several = (id: string) => question(id, `${id}?`, { right: ['a', 'c'], topic: 'Rivers' });
    const quiz = save(['all', 'half', 'also', 'none', 'any'].map(several));
    const { attempts, run } = take(quiz, {
      all: answer('a\nc'),
      half: answer('c', { confidence: 'sure' }),
      also: answer('a\nb\nc'),
      none: answer('b'),
      any: answer('', { unknown: true }),
    });
    const marks = Object.fromEntries(attempts.map((a) => [a.itemId, [a.isCorrect, a.score]]));
    expect(marks).toEqual({
      all: [true, 1],
      half: [false, 0.5],
      also: [false, 0.5],
      none: [false, 0],
      any: [false, 0],
    });

    // What goes by right and wrong counts it as wrong, as it does a written answer that is half right.
    const { topics, stillWrong } = await call('get_weak_spots', {});
    expect(topics).toMatchObject([{ topic: 'Rivers', answered: 5, correct: 1 }]);
    const spots = stillWrong as Array<{ question: string }>;
    expect(spots.map(({ question: asked }) => asked).toSorted()).toEqual([
      'also?',
      'half?',
      'none?',
    ]);
    expect(spots.find((spot) => spot.question === 'half?')).toMatchObject({
      answer: 'As well: half?',
      missed: ['Right: half?'],
    });
    expect(spots.find((spot) => spot.question === 'also?')).toMatchObject({
      answer: 'Right: also?; Wrong: also?; As well: also?',
      whyItTempts: 'It looks alike',
      missed: [],
    });

    const results = await call('get_quiz_results', { artifactId: quiz, runId: run!.id });
    const { questions } = results as { questions: Array<{ choices: object[]; result: object }> };
    expect(questions[1]).toMatchObject({
      choices: [{ right: true }, { right: false }, { right: true, picked: true }],
      result: { outcome: 'incorrect', score: 0.5 },
    });
    expect(questions[1]!.choices[0]).not.toHaveProperty('picked');
  });

  it('keeps an answer to a question that asked for one when several are right now', () => {
    const { project, quizzes, save } = setUp();
    const quiz = save([question('q1', 'France?')]);
    const run = quizzes.start(project.id, quiz);
    const answers = { q1: answer('a', { questionId: run.items[0]!.questionId }) };
    quizzes.saveAnswers(run.id, answers);
    const { choices } = question('q1', 'France?');
    save(
      [question('q1', 'France?', { choices: choices.map((c) => ({ ...c, right: true })) })],
      quiz,
    );
    // They were told to pick one.
    expect(quizzes.submit({ runId: run.id, answers }).attempts[0]?.isCorrect).toBe(true);
  });

  it('does not count the help with a question for the one that took its place', () => {
    const { db, project, quizzes, save } = setUp();
    const quiz = save([question('q1', 'France?')]);
    const run = quizzes.start(project.id, quiz);
    const answers = { q1: answer('', { questionId: run.items[0]!.questionId, hintsUsed: 2 }) };
    quizzes.saveAnswers(run.id, answers);
    db.markRunQuestionAskedTutor(run.id, 'q1');
    save([question('q1', 'Italy?')], quiz);
    expect(quizzes.submit({ runId: run.id, answers }).attempts[0]).toMatchObject({
      hintsUsed: 0,
      askedTutor: false,
    });
  });

  it('goes on with the whole quiz when the questions of a retry are gone', () => {
    const { project, quizzes, save } = setUp();
    const quiz = save([question('q1', 'France?'), question('q2', 'Spain?')]);
    quizzes.start(project.id, quiz, ['q2']);
    save([question('p1', 'Italy?'), question('p2', 'Peru?')], quiz);
    const run = quizzes.current(project.id, quiz).run!;
    expect(run.itemIds).toBeNull();
    expect(run.items).toHaveLength(2);
  });

  it('keeps to the questions of a retry that were answered before they were gone', () => {
    const { project, quizzes, save } = setUp();
    const quiz = save([question('q1', 'France?'), question('q2', 'Spain?')]);
    const { id } = quizzes.start(project.id, quiz, ['q2']);
    quizzes.saveAnswers(id, { q2: answer('a') });
    save([question('p1', 'Italy?'), question('p2', 'Peru?')], quiz);
    const run = quizzes.current(project.id, quiz).run!;
    expect(run.itemIds).toEqual(['q2']);
    expect(run.items.map((item) => item.prompt)).toEqual(['Spain?']);
  });

  it('grades again what was asked, and remembers who graded', async () => {
    const { project, quizzes, grader, save, take, db } = setUp();
    const quiz = save([essay('q1', 'Why Paris?')]);
    const attempt = take(quiz, { q1: answer('Because of the river.') }).attempts[0]!;
    await settled();
    expect(db.getAttempt(attempt.id)?.grading?.status).toBe('failed');

    save([essay('q1', 'Why Rome?')], quiz);
    grader.reply = '## Item q1\nscore: 1\n### Feedback\nYes.';
    quizzes.regrade({ attemptId: attempt.id });
    await settled();
    expect(grader.prompts.at(-1)).toContain('Why Paris?');
    expect(db.getAttempt(attempt.id)).toMatchObject({
      isCorrect: true,
      grading: { status: 'done', by: { providerId: 'codex', model: 'gpt-test' } },
    });
    expect(project.id).toBe(attempt.projectId);
  });

  it('records a checked written answer once it has a grade', async () => {
    const { db, project, quizzes, grader, save, answersOf } = setUp();
    const quiz = save([essay('q1', 'Why Paris?')]);
    const run = quizzes.start(project.id, quiz);
    const check = () =>
      quizzes.checkAnswer({ runId: run.id, itemId: 'q1', response: 'The river', drawingId: null });
    check();
    await settled();
    expect(answersOf(run.id)).toEqual([]);
    grader.reply = '## Item q1\nscore: 0.2\n### Feedback\nNot only.';
    check();
    // Too late to be of any help with this answer.
    db.markRunQuestionAskedTutor(run.id, 'q1');
    await settled();
    expect(answersOf(run.id)).toMatchObject([{ score: 0.2, isCorrect: false, askedTutor: false }]);
  });

  it('keeps an answer that was on its way when the quiz changed, with what it answers', () => {
    const { project, quizzes, save } = setUp();
    const quiz = save([
      question('q1', 'France?'),
      essay('q2', 'Why Paris?'),
      question('q3', 'Peru?'),
    ]);
    const run = quizzes.start(project.id, quiz);
    const read = (id: string) => run.items.find((item) => item.id === id)!.questionId;
    save([question('q1', 'Italy?', { right: ['b'] }), essay('q2', 'Why Rome?')], quiz);
    // Neither had reached the server.
    const answers = {
      q1: answer('a', { questionId: read('q1') }),
      q3: answer('b', { questionId: read('q3') }),
    };
    const saved = quizzes.saveAnswers(run.id, answers);
    expect(saved.items.map((item) => item.prompt)).toEqual(['France?', 'Why Rome?', 'Peru?']);
    quizzes.checkAnswer({
      runId: run.id,
      itemId: 'q2',
      questionId: read('q2'),
      response: 'The river',
      drawingId: null,
    });
    const { run: done, attempts } = quizzes.submit({ runId: run.id, answers });
    expect(done?.items.map((item) => item.prompt)).toEqual(['France?', 'Why Paris?', 'Peru?']);
    expect(attempts.find((a) => a.itemId === 'q1')?.isCorrect).toBe(true);
    expect(attempts.find((a) => a.itemId === 'q3')?.isCorrect).toBe(false);
  });

  it('keeps an answer that is handed in before it was ever saved, when the quiz changed', () => {
    const { project, quizzes, save } = setUp();
    const quiz = save([question('q1', 'France?'), question('q2', 'Peru?')]);
    const run = quizzes.start(project.id, quiz);
    const answers = Object.fromEntries(
      run.items.map((item) => [item.id, answer('a', { questionId: item.questionId })]),
    );
    save([question('q1', 'Italy?', { right: ['b'] })], quiz);
    const { run: done, attempts } = quizzes.submit({ runId: run.id, answers });
    expect(done?.items.map((item) => item.prompt)).toEqual(['France?', 'Peru?']);
    expect(attempts.map((attempt) => attempt.isCorrect)).toEqual([true, true]);
  });

  it('keeps the rubric that a written answer is being graded with', async () => {
    const { db, project, quizzes, grader, save, answersOf } = setUp();
    grader.reply = '## Item q1\nscore: 1\n### Feedback\nYes.';
    const quiz = save([essay('q1', 'Why Paris?', 'Names the river')]);
    const run = quizzes.start(project.id, quiz);
    quizzes.checkAnswer({ runId: run.id, itemId: 'q1', response: 'The Seine', drawingId: null });
    save([essay('q1', 'Why Paris?', 'Names the kings')], quiz);
    await settled();
    const [attempt] = answersOf(run.id);
    expect(db.questions.get(attempt!.questionId)?.rubric).toBe('Names the river');
  });

  it('loses nothing about a question to a copy that says less', () => {
    const { db, project, save } = setUp();
    const run = (items: AssessmentItem[]) =>
      db.createAssessmentRun({ projectId: project.id, artifactId: save(items), itemIds: null });
    const first = run([
      question('q1', 'France?', {
        explanation: 'It is.',
        hints: ['A river'],
        citation: { resourceId: 'res_1', pageNum: 3 },
      }),
    ]);
    const bare = question('q9', 'France?', { citation: { pageNum: 3 }, explanation: ' ' });
    run([{ ...bare, choices: bare.choices.map(({ id, text, right }) => ({ id, text, right })) }]);
    const [item] = db.getAssessmentRun(first.id)!.items;
    expect(item).toMatchObject({ id: 'q1', explanation: 'It is.', hints: ['A river'] });
    expect(item?.choices[1]?.why).toBe('It looks alike');
    expect(item).toMatchObject({ citation: { resourceId: 'res_1' } });
  });

  it('gives a second question with the same id one of its own', () => {
    const { db, save } = setUp();
    const quiz = db.getArtifact(
      save([question('q1', 'France?'), question('q1', 'Spain?'), question('q1-2', 'Peru?')]),
    );
    const ids = quiz?.primitive === 'assessment' ? quiz.payload.items.map((item) => item.id) : [];
    expect(ids).toEqual(['q1', 'q1-3', 'q1-2']);
  });

  it('takes all of it along when the project is deleted', () => {
    const { db, project, save, take, count } = setUp();
    take(save([question('q1', 'France?', { topic: 'Capitals' })]), { q1: answer('b') });
    db.deleteProject(project.id);
    const tables = ['attempts', 'asked_questions', 'topics', 'assessment_runs'];
    expect(tables.map(count)).toEqual([0, 0, 0, 0]);
  });
});

describe('get_weak_spots', () => {
  it('says what was asked and answered, and how each topic went', async () => {
    const { save, take, call } = setUp();
    const quiz = save([
      question('q1', 'France?', { topic: 'Europe' }),
      question('q2', 'Spain?', { topic: 'Europe' }),
      question('q3', 'Peru?', { topic: 'America' }),
    ]);
    take(quiz, { q1: answer('b', { confidence: 'sure' }), q2: answer('a'), q3: answer('a') });
    expect(await call('get_weak_spots', {})).toMatchObject({
      stillWrong: [
        {
          question: 'France?',
          topic: 'Europe',
          answer: 'Wrong: France?',
          whyItTempts: 'It looks alike',
          confidence: 'sure',
        },
      ],
      topics: [
        { topic: 'Europe', answered: 2, correct: 1 },
        { topic: 'America', answered: 1, correct: 1 },
      ],
    });
    // A blank says nothing about a topic; “I don’t know yet” does.
    const other = save([
      question('q1', 'Chile?', { topic: 'America' }),
      question('q2', 'Kenya?', { topic: 'Africa' }),
    ]);
    take(other, { q2: answer('', { unknown: true }) });
    expect((await call('get_weak_spots', {})).topics).toMatchObject([
      { topic: 'Africa', answered: 1, correct: 0 },
      { topic: 'Europe', answered: 2 },
      { topic: 'America', answered: 1 },
    ]);
  });

  it('tells what they got right by themselves, on how many days, and what goes wrong again', async () => {
    const { db, save, take, call } = setUp();
    const quiz = save([
      question('q1', 'France?', { topic: 'Helped' }),
      question('q2', 'Spain?', { topic: 'Helped' }),
      question('q3', 'Peru?', { topic: 'Helped' }),
      question('q4', 'Kenya?', { topic: 'Alone' }),
      question('q5', 'Chile?', { topic: 'Alone' }),
    ]);
    const answers = {
      q1: answer('a', { hintsUsed: 1 }),
      q2: answer('a', { confidence: 'guess' }),
      q3: answer('a', { askedTutor: true }),
      q4: answer('a', { seconds: 40 }),
      q5: answer('b'),
    };
    const { run } = take(quiz, answers);
    const spots = () => call('get_weak_spots', {});
    expect((await spots()).topics).toMatchObject([
      { topic: 'Helped', answered: 3, correct: 3, rightAlone: 0, daysRightAlone: 0 },
      { topic: 'Alone', answered: 2, correct: 1, rightAlone: 1, daysRightAlone: 1 },
    ]);
    // Once is a slip.
    expect((await spots()).stillWrong).toEqual([expect.not.objectContaining({ timesWrong: 1 })]);

    db.db.exec("UPDATE attempts SET created_at = '2026-01-02T12:00:00.000Z'");
    take(quiz, answers);
    expect(await spots()).toMatchObject({
      topics: [{ topic: 'Helped' }, { topic: 'Alone', rightAlone: 2, daysRightAlone: 2 }],
      stillWrong: [{ question: 'Chile?', timesWrong: 2 }],
    });

    // Another question in its place is another question, and the same one in another quiz is not.
    save([question('q5', 'Italy?', { topic: 'Alone' })], quiz);
    take(quiz, { q5: answer('b') });
    take(save([question('x', 'Chile?', { topic: 'Alone' })]), { x: answer('b') });
    const wrong = (await spots()).stillWrong as Array<{ question: string; timesWrong?: number }>;
    expect(wrong.find((spot) => spot.question === 'Italy?')?.timesWrong).toBeUndefined();
    expect(wrong.find((spot) => spot.question === 'Chile?')?.timesWrong).toBe(3);

    // How long each took is there when it looks at the quiz.
    const results = await call('get_quiz_results', { artifactId: quiz, runId: run!.id });
    const told = JSON.stringify(results).replaceAll('\\', '');
    expect(told.match(/"aboutSeconds": ?\d+/g)).toEqual([expect.stringMatching(/40$/)]);
  });

  it('leaves out what is right by now, not known yet, or of a deleted quiz', async () => {
    const { db, save, take, call } = setUp();
    const wrong = async () =>
      ((await call('get_weak_spots', {})).stillWrong as Array<{ question: string }>).map(
        (spot) => spot.question,
      );
    const quiz = save([question('q1', 'Frnace?'), question('q2', 'Spain?')]);
    take(quiz, { q1: answer('b'), q2: answer('', { unknown: true }) });
    expect(await wrong()).toEqual(['Frnace?']);
    // Its typo is corrected, so it is another question, in the same place.
    save([question('q1', 'France?'), question('q2', 'Spain?')], quiz);
    take(quiz, { q1: answer('a'), q2: answer('b') });
    expect(await wrong()).toEqual(['Spain?']);
    // Right since, in another quiz.
    const other = save([question('q7', 'Spain?')]);
    take(other, { q7: answer('a') });
    expect(await wrong()).toEqual([]);
    take(other, { q7: answer('b') });
    expect(await wrong()).toEqual(['Spain?']);
    db.deleteArtifact(other);
    expect(await wrong()).toEqual([]);

    const diagnostic = save(
      [question('q1', 'Peru?'), question('q2', 'Chile?')],
      undefined,
      'diagnostic',
    );
    take(diagnostic, { q2: answer('b') });
    expect(await wrong()).toEqual(['Chile?']);
  });
});

describe('mistakes', () => {
  it('belong to a topic, and know how they were closed', () => {
    const { db, project, save, take } = setUp();
    take(save([question('q1', 'France?', { topic: 'Europe' })]), { q1: answer('b') });
    const log = (topic: string) =>
      db.createMistake({
        projectId: project.id,
        errorType: 'execution_slip',
        topic,
        contents: { points: [], toDo: [] },
      }).mistake;
    const topicOf = (id: string) =>
      (
        db.db
          .prepare(
            'SELECT t.name FROM mistakes m JOIN topics t ON t.id = m.topic_id WHERE m.id = ?',
          )
          .get(id) as { name: string } | undefined
      )?.name;
    // The one its quizzes have, or a new one.
    const mistake = log('europe');
    expect(topicOf(mistake.id)).toBe('Europe');
    expect(topicOf(log('Maps').id)).toBe('Maps');

    const set = (resolved: boolean, by: 'learner' | 'tutor') =>
      db.updateMistake({ mistakeId: mistake.id, resolved }, by);
    expect(set(true, 'tutor')).toMatchObject({ resolvedBy: 'tutor', timesReopened: 0 });
    const closedAt = db.listMistakes({ projectId: project.id, resolved: true })[0]!.resolvedAt;
    // Putting it away once more is not putting it away anew.
    expect(set(true, 'learner')).toMatchObject({ resolvedBy: 'tutor', resolvedAt: closedAt });
    expect(set(false, 'learner')).toMatchObject({ resolvedAt: null, timesReopened: 1 });
  });
});
