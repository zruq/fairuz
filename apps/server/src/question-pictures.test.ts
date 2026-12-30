import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type AssessmentPayload,
  drawingIdOf,
  picturesIn,
  type QuizRef,
  type RunAnswer,
  RunAnswerSchema,
} from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { ProviderManager, type TextGenerationRequest } from './providers/manager.ts';
import type { ProviderTurnRequest } from './providers/types.ts';
import { exportProjectMarkdown } from './resources/export-service.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { textPdf } from './test-pdf.ts';
import { createTestDir, removeTestDir, waitUntil } from './test-support.ts';
import { standInAdapter } from './testing/stand-in.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { QuizService } from './workflows/quiz-service.ts';

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const LATER = () => new Date(Date.now() + 48 * 3_600_000);

let dir: string;
let db: FairuzDatabase;
let library: LibraryService;
let tools: FairuzToolExecutor;
let projectId: string;
let threadId: string;

function executor(tokensPerReply = 50_000) {
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  return new FairuzToolExecutor({
    db,
    paths,
    library,
    profile: new ProfileService(paths.profilePath),
    readingLimits: { tokensPerReply },
  });
}

const newChat = (project = projectId) =>
  db.createThread({
    projectId: project,
    scope: 'project',
    title: 'Chat',
    resourceId: null,
    pageNum: null,
    pinned: false,
  }).id;

beforeEach(() => {
  dir = createTestDir('question-pictures-');
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  db = new FairuzDatabase(paths.dbPath);
  library = new LibraryService(db, paths, new PdfiumService());
  tools = executor();
  projectId = db.createProject({ name: 'Calculus' }).id;
  threadId = newChat();
});

afterEach(async () => {
  await library.close();
  db.close();
  removeTestDir(dir);
});

/** A plot, or a picture from the learner. Each is another file, if only by its last byte. */
const draw = (n = 0, project = projectId) =>
  library.saveDrawing({
    projectId: project,
    kind: 'attachment',
    mimeType: 'image/png',
    fileBase64: Buffer.concat([Buffer.from(PIXEL, 'base64'), Buffer.from([n])]).toString('base64'),
    width: 560,
    height: 560,
  }).id;

const call = async (tool: string, input: object, project = projectId) => {
  const scope = { projectId: project, threadId, turnId: 'turn' };
  const { output, isError, images = [] } = await tools.execute(scope, tool, input);
  const labels = images.map(({ label }) => label);
  const said = output as {
    artifactId: string;
    error?: string;
    cropId: string;
    notePage: { id: string };
    picturesNotShown?: unknown;
  };
  return { ...said, isError, labels };
};
const question = (more: object = {}) => ({
  id: 'q1',
  kind: 'free_response',
  prompt: 'What does it show?',
  explanation: 'Look at it.',
  topic: 'Graphs',
  ...more,
});
const choices = (...texts: string[]) => ({
  kind: 'mcq',
  choices: texts.map((text, i) => ({ text, right: i === 0, why: 'So.' })),
});
const save = (items: object[], more: object = {}) =>
  call('save_quiz', { title: 'Graphs', mode: 'practice', items, ...more });
const quizOf = (id: string) => db.getArtifact(id)!.payload as AssessmentPayload;
const idsIn = (text: string) => picturesIn(text).map(({ address }) => drawingIdOf(address));

async function figureOf(page = 2) {
  const sourcePath = join(dir, 'Book.pdf');
  writeFileSync(sourcePath, textPdf([['one'], ['Figure 3: a parabola'], ['three']]));
  const file = await library.importResource({ projectId, sourcePath, title: 'Book' });
  const bbox = { x: 0.05, y: 0.05, width: 0.6, height: 0.4 };
  const crop = await call('crop_region', { resourceId: file.id, pageNum: page, bbox });
  expect(crop.isError).toBe(false);
  return { file, cropId: crop.cropId };
}

describe('pictures in a question', () => {
  it('stay with the quiz and with what was answered, whatever else needed them', async () => {
    const [asked, a, b, lost] = [draw(1), draw(2), draw(3), draw(4)];
    const { artifactId, error } = await save([
      question({
        prompt: `![A graph](fairuz-drawing:${asked})\n\nWhich is its derivative?`,
        ...choices(`![A line](fairuz-drawing:${a})`, `![Another](fairuz-drawing:${b})`),
      }),
    ]);
    expect(error).toBeUndefined();
    const sweep = () => {
      library.removeUnreferencedDrawingFiles(db.sweepUnreferencedDrawings({ now: LATER() }));
      return [asked, a, b, lost].map((id) => db.getDrawing(id) !== null);
    };
    expect(sweep()).toEqual([true, true, true, false]);

    // Another question by now, and what was answered is still about the pictures of then.
    const run = db.createAssessmentRun({ projectId, artifactId, itemIds: null });
    const quizzes = new QuizService({ db, providers: {} as ProviderManager });
    quizzes.submit({ runId: run.id, answers: { q1: RunAnswerSchema.parse({ response: 'a' }) } });
    await save([question()], { artifactId });
    expect(sweep()).toEqual([true, true, true, false]);
    db.deleteArtifact(artifactId);
    expect(sweep()).toEqual([true, true, true, false]);
    expect(db.deleteDrawingIfUnreferenced(asked)).toBeNull();
    expect(db.getDrawing(asked)).not.toBeNull();
  });

  it('go with a quiz that is deleted with its answers', async () => {
    const id = draw();
    const { artifactId } = await save([question({ prompt: `![A graph](fairuz-drawing:${id})` })]);
    db.createAssessmentRun({ projectId, artifactId, itemIds: null });
    db.deleteArtifact(artifactId, { withAnswers: true });
    db.sweepUnreferencedDrawings({ now: LATER() });
    expect(db.getDrawing(id)).toBeNull();
  });

  it('can be a part of a page, which stays without its file, its chat and its highlight', async () => {
    const { file, cropId } = await figureOf();
    const prompt = `![A curve](fairuz-crop:${cropId}) What is it called?`;
    const { artifactId } = await save([question({ prompt })]);
    const [saved] = quizOf(artifactId).items;
    const [id] = idsIn(saved!.prompt);
    expect(saved!.prompt).toBe(`![A curve](fairuz-drawing:${id}) What is it called?`);
    // Shown once they have answered.
    expect(saved!.citation).toEqual({ resourceId: file.id, pageNum: 2 });

    // Sent again, it is the same picture and the same question: somebody can be answering it.
    const { questionId } = db.createAssessmentRun({ projectId, artifactId, itemIds: null })
      .items[0]!;
    await save([question({ prompt })], { artifactId });
    expect(db.listAssessmentRuns(artifactId)[0]!.items[0]!.questionId).toBe(questionId);

    db.deleteThread(threadId);
    db.removeHighlight(cropId);
    db.forgetRemovedCrops();
    library.deleteResource(file.id);
    library.removeUnreferencedDrawingFiles(db.sweepUnreferencedDrawings({ now: LATER() }));
    expect(db.getCrop(cropId)).toBeNull();
    expect(existsSync(db.getDrawing(id!)!.imagePath)).toBe(true);
  });

  it('are only those of the project, each with a description, and all that is wrong is said', async () => {
    const other = draw(5, db.createProject({ name: 'Other' }).id);
    const { error, isError } = await save([
      question({ prompt: `![A graph](fairuz-drawing:${other})` }),
      question({
        id: 'q2',
        ...choices(`![](fairuz-drawing:${draw(6)})`, '![A cell](https://evil.example/cell.png)'),
      }),
      question({ id: 'q3', explanation: '![A graph](fairuz-drawing:drw_nothing)' }),
    ]);
    expect(isError).toBe(true);
    expect(error).toMatch(/^Nothing was saved\./);
    expect(error).toContain(`Question q1: there is no picture ${other} in this project`);
    expect(error).toMatch(/Question q2: the picture drw_\w+ has no description/);
    expect(error).toContain('Question q2: https://evil.example/cell.png can’t be shown');
    expect(error).toContain('Question q3: there is no picture drw_nothing');
    expect(error).toContain('run_python_sandbox');
    expect(db.listArtifacts({ projectId })).toEqual([]);
  });

  it('are known however a model writes their address, and are only text in code', async () => {
    const id = draw();
    const { artifactId, error } = await save([
      question({ prompt: `![A](drawings/${id}.png) ![B](fairuz-crop:${id}) ![C](${id})` }),
      question({ id: 'q2', prompt: 'What does `![a cat](cat.png)` show?' }),
    ]);
    expect(error).toBeUndefined();
    const [first, second] = quizOf(artifactId).items;
    expect(idsIn(first!.prompt)).toEqual([id, id, id]);
    expect(second!.prompt).toBe('What does `![a cat](cat.png)` show?');
  });

  it('have choices at the letters that they have in the picture', async () => {
    const prompt = `![Four curves](fairuz-drawing:${draw()}) Which one is the derivative?`;
    const inOrder = async (texts: string[], more: object = {}) => {
      const { artifactId } = await save([question({ prompt, ...choices(...texts), ...more })]);
      return quizOf(artifactId).items[0]!.choices.map(({ id, text }) => `${id}: ${text}`);
    };
    const curves = ['Curve C', 'Curve A', 'Curve D', 'Curve B'];
    expect(await inOrder(curves)).toEqual(['a: Curve A', 'b: Curve B', 'c: Curve C', 'd: Curve D']);
    expect(await inOrder(['None', '$C$', '$A$', '**B**'])).toEqual([
      'a: $A$',
      'b: **B**',
      'c: $C$',
      'd: None',
    ]);
    // These are no letters of the picture, but for one of them.
    for (const texts of [
      ['$\\ln x + C$', '$e^x + C$', '$2x + C$', '$x + C$'],
      ['Vitamin C', 'Iron', 'Zinc', 'Salt'],
    ]) {
      expect(await inOrder(texts)).toEqual(await inOrder(texts, { prompt: 'Which one?' }));
    }
    // Without a picture nothing says that these are letters of anything.
    const orders = await inOrder(curves, { prompt: 'Which one?' });
    expect(orders).not.toEqual(['a: Curve A', 'b: Curve B', 'c: Curve C', 'd: Curve D']);
  });
});

describe('what an AI is shown of a question with pictures', () => {
  const four = (from: number) =>
    choices(...[0, 1, 2, 3].map((n) => `![Graph](fairuz-drawing:${draw(from + n)})`));

  it('says which picture belongs to which choice, and what is left out', async () => {
    const shown = draw(1);
    const { artifactId } = await save([
      question({
        prompt: `![A graph](fairuz-drawing:${shown})`,
        explanation: `![The same with its tangent](fairuz-drawing:${draw(2)})`,
        ...four(10),
      }),
      question({ id: 'q2', ...four(20) }),
    ]);
    const all = await call('get_artifact', { artifactId });
    expect(all.labels).toHaveLength(6);
    expect(all.labels[0]).toBe(
      `Question 1 (itemId=q1), the question itself: fairuz-drawing:${shown}`,
    );
    const [, second] = quizOf(artifactId).items;
    const [id] = idsIn(second!.choices[0]!.text);
    expect(all.labels[5]).toBe(`Question 2 (itemId=q2), choice a: fairuz-drawing:${id}`);
    expect(all.picturesNotShown).toMatchObject({ questions: ['q2', 'q1'] });

    const one = await call('get_artifact', { artifactId, picturesOf: 'q2' });
    expect(one.labels.map((label) => label.slice(0, 32))).toEqual(
      ['a', 'b', 'c', 'd'].map((letter) => `Question 2 (itemId=q2), choice ${letter}`),
    );
    expect(one).not.toHaveProperty('picturesNotShown');
    expect((await call('get_artifact', { artifactId, picturesOf: 'q9' })).isError).toBe(true);

    const run = db.createAssessmentRun({ projectId, artifactId, itemIds: null });
    // Before it is handed in there are no results, and no pictures either.
    expect((await call('get_quiz_results', { artifactId })).labels).toEqual([]);
    new QuizService({ db, providers: {} as ProviderManager }).submit({
      runId: run.id,
      answers: { q1: RunAnswerSchema.parse({ response: 'a' }) },
    });
    const { labels } = await call('get_quiz_results', { artifactId, itemId: 'q1' });
    expect(labels).toHaveLength(6);
    expect(labels.at(-1)).toContain('the explanation');
  });

  it('counts in the reply, like what is in an item', async () => {
    // One of these is 400 tokens for Claude.
    tools = executor(700);
    const { artifactId } = await save([
      question({ prompt: `![A](fairuz-drawing:${draw(1)}) ![B](fairuz-drawing:${draw(2)})` }),
    ]);
    const { labels, picturesNotShown } = await call('get_artifact', { artifactId });
    expect(labels).toHaveLength(1);
    expect(picturesNotShown).toMatchObject({ note: expect.stringContaining('one reply') });
    expect((await call('get_artifact', { artifactId })).labels).toEqual([]);
  });

  it('is with the question for whoever marks a written answer, also at a second try', async () => {
    const [shown, hidden, model] = [draw(1), draw(2), draw(3)];
    const { artifactId } = await save([
      question({
        prompt: `![A graph](fairuz-drawing:${shown}) Read it.`,
        hints: [`![Nearer](fairuz-drawing:${hidden})`],
        expectedAnswer: `![With its slope](fairuz-drawing:${model})`,
      }),
    ]);
    const requests: TextGenerationRequest[] = [];
    const mark = async (canSee: boolean, answer: Partial<RunAnswer>) => {
      requests.length = 0;
      const providers = {
        supportsImageInput: () => canSee,
        readerOf: () => null,
        readerOfText: () => null,
        runTextGeneration: (request: TextGenerationRequest) => {
          requests.push(request);
          const text = 'I can’t say.';
          return Promise.resolve({ text, providerId: 'claude_code', model: null, stopReason: '' });
        },
      } as unknown as ProviderManager;
      const run = db.createAssessmentRun({ projectId, artifactId, itemIds: null });
      const quizzes = new QuizService({ db, providers });
      const q1 = RunAnswerSchema.parse({ response: 'It rises.', ...answer });
      quizzes.submit({ runId: run.id, answers: { q1 } });
      await waitUntil(() => requests.length === 2);
      return requests.map(({ attachments }) => attachments!.map(({ id, name }) => [id, name]));
    };
    const [first, second] = await mark(true, {});
    expect(first).toEqual([
      [shown, `fairuz-drawing:${shown}, a picture of the question itself`],
      [model, `fairuz-drawing:${model}, a picture of the model answer`],
    ]);
    expect(second).toEqual(first);
    // A sketch in the answer is called by its number, so it comes first.
    const sketch = draw(9);
    const [withSketch] = await mark(true, {
      response: `![sketch](fairuz-drawing:${sketch})`,
      hintsUsed: 1,
    });
    expect(withSketch!.map(([id]) => id)).toEqual([sketch, shown, hidden, model]);
    expect(requests[0]!.prompt).toContain('image 1');
    expect(await mark(false, {})).toEqual([[], []]);
  });

  it('goes along with a message about it, only as they read it', async () => {
    const [shown, choice, solution] = [draw(1), draw(2), draw(3)];
    const quiz = question({
      prompt: `![A graph](fairuz-drawing:${shown}) Which is its slope?`,
      explanation: `![Solved](fairuz-drawing:${solution})`,
      ...choices(`![A line](fairuz-drawing:${choice})`, 'None'),
    });
    const asked: ProviderTurnRequest[] = [];
    let done = () => {};
    const providers = new ProviderManager({
      db,
      paths: resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') }),
      coalesceMs: 0,
      adapterOverrides: {
        opencode: standInAdapter((request) => {
          asked.push(request);
          return 'It asks for the slope.';
        }),
      },
      emitProviderEvent: () => undefined,
      emitMessageSaved: (_id, { role }) => role === 'assistant' && done(),
    });
    const ask = async (threadId: string, quizRef?: QuizRef) => {
      const finished = new Promise<void>((resolve) => (done = resolve));
      const how = { providerId: 'opencode' as const, captureIds: [], quizRef };
      const sent = await providers.sendMessage({ threadId, content: 'What is this?', ...how });
      await finished;
      // The learner did not attach it.
      expect(sent.userMessage.drawingIds).toEqual([]);
      const { prompt, attachments, history } = asked.at(-1)!;
      const ids = (sent: { id: string }[] = []) => sent.map(({ id }) => id);
      return { prompt, ids: ids(attachments), before: history.map((m) => ids(m.attachments)) };
    };
    try {
      const exam = await save([quiz], { mode: 'timed' });
      const run = db.createAssessmentRun({ projectId, artifactId: exam.artifactId, itemIds: null });
      const about = { artifactId: exam.artifactId, runId: run.id, itemId: 'q1' };
      const chat = newChat();
      const first = await ask(chat, about);
      expect(first.prompt).toContain(`fairuz-drawing:${choice}`);
      expect(first.ids).toEqual([shown, choice]);
      const names = asked.at(-1)!.attachments.map(({ name }) => name);
      expect(names[1]).toMatch(/, a picture of choice [ab]$/);
      // A session that starts over gets them again, and only there.
      const next = await ask(chat);
      expect(next).toMatchObject({ ids: [], before: [[shown, choice], []] });

      // Where it helps, the tutor looks the question up.
      const practice = await save([quiz]);
      const { artifactId } = practice;
      const { id: runId } = db.createAssessmentRun({ projectId, artifactId, itemIds: null });
      const helped = await ask(newChat(), { artifactId, runId, itemId: 'q1' });
      expect(helped).toMatchObject({ ids: [] });
      expect(helped.prompt).toContain('get_artifact, picturesOf: q1');
    } finally {
      await providers.shutdown();
    }
  });

  it('is in an export with its choices under their letters', async () => {
    const id = draw();
    const code = '```python\nprint(1)\n```';
    await save([question({ prompt: `![A graph](fairuz-drawing:${id})`, ...choices(code, '2') })]);
    const { markdown } = exportProjectMarkdown(db, dir, projectId, false);
    expect(markdown).toContain(`![A graph](fairuz-drawing:${id})`);
    expect(markdown).toMatch(/- \*\*[ab]\.\*\* ```python\n {2}print\(1\)\n {2}```/);
  });
});

describe('pictures that the tutor puts into a note', () => {
  const note = (markdown: string) => call('append_to_note', { noteTitle: 'Curves', markdown });

  it('are those of the project, and stay when the chat is gone', async () => {
    const id = draw();
    const { cropId } = await figureOf();
    const written = await note(
      `Two:\n\n![A graph](drawings/${id}.png)\nThe first\n\n- ![A figure](fairuz-crop:${cropId})`,
    );
    expect(written.isError).toBe(false);
    const { id: notePageId } = written.notePage;
    expect(db.getNotePageDetail(notePageId)!.markdown).toBe(
      `Two:\n\n![A graph](fairuz-drawing:${id})\nThe first\n\n- ![A figure](fairuz-crop:${cropId})`,
    );
    db.deleteThread(threadId);
    db.forgetRemovedCrops();
    db.sweepUnreferencedDrawings({ now: LATER() });
    expect(db.getDrawing(id)).not.toBeNull();
    expect(db.getCrop(cropId)).not.toBeNull();
  });

  it('are refused before anything is written when the note could not show them', async () => {
    const other = draw(1, db.createProject({ name: 'Other' }).id);
    expect((await note(`![A graph](fairuz-drawing:${other})`)).error).toContain('no picture');
    const id = draw();
    const link = `![A graph](fairuz-drawing:${id})`;
    for (const text of [`See ${link} here.`, `${link} ${link}`, `## ${link}`, `${link}.`]) {
      expect((await note(text)).error, text).toContain('line of its own');
    }
    expect((await note('![A graph]()')).error).toContain('without an address');
    expect(db.listNotePages(projectId)).toEqual([]);
    for (const text of [`> ${link}`, `1. ${link}`, `| a |\n| - |\n| ${link} |`, `- [ ] ${link}`]) {
      expect((await note(text)).isError, text).toBe(false);
    }
  });

  it('go into a place of a note that is there, past pictures that are gone', async () => {
    const markdown = 'One.\n\n![Gone](fairuz-drawing:drw_gone)\n\nTwo.';
    const page = db.createNotePage({ projectId, title: 'Mine', markdown });
    const id = draw();
    const change = (find: string, replaceWith: string) =>
      call('change_note', { notePageId: page.id, changes: [{ find, replaceWith }] });
    const inWords = await change('Two.', `Two, as in ![A graph](fairuz-drawing:${id}).`);
    expect(inWords.error).toContain('line of its own');
    // The address of one that is there begins like this one.
    expect((await change('Two.', '![Other](fairuz-drawing:drw_go)')).error).toContain('no picture');
    const written = await change('Two.', `Two.\n\n![A graph](${id})`);
    expect(written.error).toBeUndefined();
    const [addition] = db.listNoteAdditions(page.id);
    expect(addition!.markdown).toBe(`Two.\n\n![A graph](fairuz-drawing:${id})`);
  });
});
