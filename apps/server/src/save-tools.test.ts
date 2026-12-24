import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { type AssessmentItem, type AssessmentPayload, RunAnswerSchema } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { WHITEBOARD_ITEM } from './testing/our-plugins.ts';
import { FAIRUZ_STUDY_TOOLS, FairuzToolExecutor } from './tools/tool-handlers.ts';
import { QuizService } from './workflows/quiz-service.ts';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function setUp() {
  const base = join(process.cwd(), '.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'save-tools-'));
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  cleanups.push(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
  });
  const project = db.createProject({ name: 'Algebra' });
  const call = async (tool: string, input: object, projectId = project.id) => {
    const { output, isError } = await executor.execute({ projectId }, tool, input);
    return { ...(output as { artifactId: string; error?: string }), isError };
  };
  const quizOf = (id: string) => db.getArtifact(id)!.payload as AssessmentPayload;
  return { db, project, call, quizOf };
}

const question = (id: string, more: object = {}) => ({
  id,
  kind: 'mcq',
  prompt: 'What is the trace of the identity of size 2?',
  choices: [
    { text: 'Two', right: true, why: 'One for each row.' },
    { text: 'One', right: false, why: 'That is the determinant.' },
  ],
  explanation: 'Add up the diagonal.',
  topic: 'Trace',
  ...more,
});
const quiz = (...items: object[]) => ({ title: 'Traces', mode: 'practice', items });

describe('saving a quiz', () => {
  const inOrder = ({ choices }: AssessmentItem) => choices.map(({ id, text }) => [id, text]);

  it('calls each choice by its place, and leaves the ids of a quiz that is sent again', async () => {
    const { call, quizOf } = setUp();
    const { artifactId } = await call('save_quiz', quiz(question('q1')));
    const [first, second] = quizOf(artifactId).items[0]!.choices;
    expect([first?.id, second?.id]).toEqual(['a', 'b']);
    expect([first, second]).toContainEqual(expect.objectContaining({ text: 'Two', right: true }));
    // With one more between them, and one that has the id of another.
    const choices = [first, { text: 'None', right: false }, second, { ...second, text: 'Three' }];
    await call('save_quiz', { ...quiz(question('q1', { choices })), artifactId });
    expect(inOrder(quizOf(artifactId).items[0]!)).toEqual([
      ['a', first?.text],
      ['b', second?.text],
      ['c', 'None'],
      ['d', 'Three'],
    ]);
  });

  it('has the right choice in every place, wherever the tutor wrote it', async () => {
    const { call, quizOf } = setUp();
    // First each time, as models like to do.
    const items = Array.from({ length: 40 }, (_, i) =>
      question(`q${i}`, {
        choices: ['Right', 'Wrong', 'Off', 'Not this'].map((text) => ({
          text: `${text} ${i}`,
          right: text === 'Right',
          why: `Of ${text}`,
        })),
      }),
    );
    const saved = await call('save_quiz', quiz(...items));
    // It only knows the order it wrote them in.
    expect(saved).toMatchObject({ choices: expect.stringContaining('get_artifact') });
    const asked = quizOf(saved.artifactId).items;
    const places = asked.map(({ choices }) => choices.findIndex(({ right }) => right));
    for (const place of [0, 1, 2, 3]) {
      expect(places.filter((each) => each === place).length, `${place}`).toBeGreaterThan(4);
    }
    for (const { choices } of asked) {
      expect(choices.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
      for (const { text, why } of choices) expect(text).toContain(why!.replace('Of ', ''));
    }
  });

  it('has the same words in the same order at every question, and numbers by their size', async () => {
    const { call, quizOf } = setUp();
    const choices = (...texts: string[]) => ({
      choices: texts.map((text, i) => ({ text, right: i === 0, why: 'So.' })),
    });
    const { artifactId } = await call(
      'save_quiz',
      quiz(
        question('q1', choices('True', 'False')),
        question('q2', choices('False', 'True')),
        question('q3', choices('$12$', '40', '-3', '7.5')),
      ),
    );
    const texts = quizOf(artifactId).items.map((item) => item.choices.map(({ text }) => text));
    expect(texts[0]).toEqual(texts[1]);
    expect(texts[2]).toEqual(['-3', '7.5', '$12$', '40']);
  });

  it('moves nothing under somebody who takes a quiz, and counts the key that was corrected', async () => {
    const { db, project, call, quizOf } = setUp();
    const cities = (right: string) => ({
      choices: ['Paris', 'Rome', 'Oslo', 'Bern'].map((text) => ({ text, right: text === right })),
    });
    const { artifactId } = await call(
      'save_quiz',
      quiz(question('q1', cities('Paris')), question('q2', cities('Paris'))),
    );
    const before = quizOf(artifactId).items.map(inOrder);
    const quizzes = new QuizService({ db, providers: {} as never });
    const { id: runId } = quizzes.start(project.id, artifactId);
    const rome = quizOf(artifactId).items[0]!.choices.find(({ text }) => text === 'Rome')!.id;
    const answers = { q1: RunAnswerSchema.parse({ response: rome }) };
    quizzes.saveAnswers(runId, answers);

    // The tutor sees that they are right. All it has is what it wrote, in its own order.
    const corrected = quiz(question('q1', cities('Rome')), question('q2', cities('Paris')));
    await call('save_quiz', { ...corrected, artifactId });
    expect(quizOf(artifactId).items.map(inOrder)).toEqual(before);
    expect(db.getAssessmentRun(runId)?.items.map(inOrder)).toEqual(before);
    const { attempts } = quizzes.submit({ runId, answers });
    expect(attempts.find(({ itemId }) => itemId === 'q1')).toMatchObject({ isCorrect: true });
  });

  it('knows a choice by its words, and one in other words by the place that is free', async () => {
    const { call, quizOf } = setUp();
    const colors = (...texts: string[]) =>
      quiz(question('q1', { choices: texts.map((text, i) => ({ text, right: i === 0 })) }));
    const { artifactId } = await call('save_quiz', colors('Red', 'Green', 'Blue', 'Grey'));
    const now = () => inOrder(quizOf(artifactId).items[0]!);
    const before = now();
    const again = async (...texts: string[]) => {
      await call('save_quiz', { ...colors(...texts), artifactId });
    };

    await again('Red', 'Green', 'Navy', 'Grey', 'Pink');
    const reworded = before.map(([id, text]) => [id, text === 'Blue' ? 'Navy' : text]);
    expect(now()).toEqual([...reworded, ['e', 'Pink']]);
    await again('Grey', 'Pink', 'Red');
    expect(now()).toEqual(
      [...reworded, ['e', 'Pink']].filter(([, text]) => ['Grey', 'Pink', 'Red'].includes(text!)),
    );
    // Nothing of it is left, so this is another question, whatever it is called.
    await again('One', 'Two', 'Three');
    expect(now().map(([id]) => id)).toEqual(['a', 'b', 'c']);
  });

  it('takes several right choices, and no model answer beside them', async () => {
    const { call, quizOf } = setUp();
    const choices = question('q1').choices.map((choice) => ({ ...choice, right: true }));
    const sent = quiz(question('q1', { choices, expectedAnswer: 'a' }));
    const { artifactId } = await call('save_quiz', sent);
    const [item] = quizOf(artifactId).items;
    expect(item?.choices.map(({ right }) => right)).toEqual([true, true]);
    expect(item).not.toHaveProperty('expectedAnswer');
  });

  it('says at once what is wrong with every question, and saves nothing', async () => {
    const { db, project, call } = setUp();
    const { isError, error } = await call(
      'save_quiz',
      quiz(
        question('q1'),
        question('q2', { choices: [{ text: 'Two', right: false }, { text: 'One' }] }),
        // As it was sent before each choice said so.
        question('q3', { choices: [{ text: 'Two' }, { text: 'One' }], expectedAnswer: 'a' }),
        question('q4', { choices: [{ text: 'Two', right: true }] }),
        question('q5', { prompt: '' }),
      ),
    );
    expect(isError).toBe(true);
    expect(error).toContain('Question q2 has no right choice: say `right: true` at each one');
    expect(error).toContain('Question q3 has no right choice: say `right: true` at each one');
    expect(error).toContain('Question q4 is a mcq, which needs two choices or more');
    expect(error).toContain('items[4].prompt');
    expect(error).not.toContain('q1');
    // For a model to read, and not the JSON of the library that checks it.
    expect(error).not.toContain('"code"');
    expect(db.listArtifacts({ projectId: project.id })).toEqual([]);
  });

  it('refuses one without questions, however it is sent', async () => {
    const { call } = setUp();
    expect((await call('save_quiz', quiz())).error).toContain('needs at least one question');
    // All that some services let through of what a model sends.
    const { error } = await call('save_quiz', { title: 'Traces', payload: {} });
    expect(error).toContain('expected array, received undefined\n  → at items');
  });

  it('takes blanks for what was left out', async () => {
    const { call, quizOf } = setUp();
    const { artifactId, isError } = await call('save_quiz', {
      ...quiz(question('q1', { rubric: null, hints: null, citation: null })),
      artifactId: '',
      skillId: null,
    });
    expect(isError).toBe(false);
    expect(quizOf(artifactId).items[0]).toMatchObject({ hints: [], choices: [{ id: 'a' }, {}] });
  });

  it('takes one again as get_artifact gives it, and only in the place of a quiz', async () => {
    const { db, project, call, quizOf } = setUp();
    const { artifactId } = await call('save_quiz', quiz(question('q1')));
    const read = await call('get_artifact', { artifactId });
    const { payload } = (read as unknown as { artifact: { payload: AssessmentPayload } }).artifact;
    const items = [...payload.items, question('q2')];
    const again = await call('save_quiz', { title: 'More', artifactId, ...payload, items });
    expect(again).toMatchObject({ artifactId, questions: 2, isError: false });
    expect(quizOf(artifactId).items[0]).toEqual(payload.items[0]);

    const item = db.items.create({ ...WHITEBOARD_ITEM, projectId: project.id, title: 'Board' });
    const other = db.createProject({ name: 'Private' });
    for (const [id, projectId] of [[item.id], ['art_gone'], [artifactId, other.id]] as const) {
      const { error } = await call(
        'save_quiz',
        { ...quiz(question('q1')), artifactId: id },
        projectId,
      );
      expect(error).toContain(`There is no quiz with the id ${id}`);
    }
    expect(db.getArtifact('art_gone')).toBeNull();
  });
});

describe('what get_artifact gives to be sent again', () => {
  /** As an app that holds a call to the description of its tool does it. */
  const problems = (tool: string, input: object) => {
    const { jsonSchema } = FAIRUZ_STUDY_TOOLS.find(({ name }) => name === tool)!;
    const checked = z.fromJSONSchema(jsonSchema as never).safeParse(input);
    return checked.success ? [] : checked.error.issues;
  };

  it.each([
    ['save_quiz', quiz(question('q1'), question('q2', { kind: 'free_response', rubric: 'Clear' }))],
    ['save_quiz', { ...quiz(question('q1')), mode: 'timed', timeLimitSeconds: 600 }],
  ])('fits %s', async (tool, input) => {
    const { call } = setUp();
    expect(problems(tool, input)).toEqual([]);
    const { artifactId, error } = await call(tool, input);
    expect(error).toBeUndefined();
    const read = await call('get_artifact', { artifactId });
    const { artifact } = read as unknown as { artifact: { title: string; payload: object } };
    const { title, payload } = artifact;
    expect(problems(tool, { artifactId, title, ...payload })).toEqual([]);
  });
});
