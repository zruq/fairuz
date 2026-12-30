import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type AssessmentPayload,
  attachmentLink,
  type Attempt,
  RunAnswerSchema,
  type ThreadMessage,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { ProviderManager } from './providers/manager.ts';
import type { ProviderTurnRequest } from './providers/types.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { waitUntil } from './test-support.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { QuizService, parseGradingReply } from './workflows/quiz-service.ts';
import { standInAdapter } from './testing/stand-in.ts';

function createSafeDir(prefix: string): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}

/** A blank answer as a client that knows nothing of `askedTutor` would send it. */
const EMPTY = RunAnswerSchema.parse({});

const QUIZ: AssessmentPayload = {
  mode: 'diagnostic',
  timeLimitSeconds: null,
  instructions: '',
  nextStep: 'Start with kernels or go back to groups',
  items: [
    {
      id: 'q1',
      kind: 'mcq',
      prompt: 'Which map is **not** a homomorphism?',
      choices: [
        { id: 'a', text: '$\\ln$', right: false, why: 'It turns products into sums.' },
        {
          id: 'b',
          text: '$x \\mapsto 2x + 1$',
          right: true,
          why: 'It does not send $0$ to $0$.',
        },
      ],
      hints: [],
      explanation: 'A homomorphism sends the identity to the identity.',
    },
    {
      id: 'q2',
      kind: 'free_response',
      prompt: 'Show that $\\alpha(e_G) = e_H$.',
      choices: [],
      hints: ['Start from $e_G e_G = e_G$.'],
      rubric: 'Applies alpha to e_G e_G; cancels in H.',
    },
    {
      id: 'q3',
      kind: 'short_answer',
      prompt: 'Order of the identity?',
      choices: [],
      hints: [],
      expectedAnswer: '1',
    },
  ],
};

describe('parseGradingReply', () => {
  it('reads scores, criteria, error types and Markdown feedback per item', () => {
    const grades = parseGradingReply(
      [
        '## Item q2',
        'score: 0.5',
        'errorType: execution_slip',
        '- [met] Applies alpha to e_G e_G :: "α(e)α(e) = α(e)"',
        '- [missed] Cancels in H',
        '',
        '### Feedback',
        'Good start: you wrote $\\alpha(e)^2 = \\alpha(e)$.',
        '```',
        '## Item q9',
        '```',
      ].join('\n'),
      ['q2'],
    );
    const q2 = grades.get('q2');
    expect(q2?.score).toBe(0.5);
    expect(q2?.errorType).toBe('execution_slip');
    expect(q2?.criteria).toEqual([
      { criterion: 'Applies alpha to e_G e_G', verdict: 'met', note: '"α(e)α(e) = α(e)"' },
      { criterion: 'Cancels in H', verdict: 'missed', note: '' },
    ]);
    // A heading inside a code fence stays part of the feedback.
    expect(q2?.feedback).toContain('## Item q9');
    expect(q2?.feedback).toContain('$\\alpha(e)^2 = \\alpha(e)$');
  });

  it('derives a score from criteria, accepts fractions, and skips unreadable items', () => {
    const grades = parseGradingReply(
      [
        '```markdown',
        '## Item a',
        '- [met] One',
        '- [partial] Two',
        '### Feedback',
        'Fine.',
        '## Item b',
        'score: 3/4',
        '### Feedback',
        'Close.',
        '## Item c',
        'nothing useful',
        '```',
      ].join('\n'),
      ['a', 'b', 'c'],
    );
    expect(grades.get('a')?.score).toBe(0.75);
    expect(grades.get('b')?.score).toBe(0.75);
    expect(grades.has('c')).toBe(false);
  });

  it.each(['', 'markdown', 'text', 'plaintext', 'Markdown'])(
    'reads a reply that is all in a block of code: “%s”',
    (word) => {
      const reply = `\`\`\`${word}\n## Item a\nscore: 1\n### Feedback\nFine.\n\`\`\``;
      expect(parseGradingReply(reply, ['a']).get('a')).toMatchObject({
        score: 1,
        feedback: 'Fine.',
      });
    },
  );
});

describe('QuizService', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function setup(reply: () => string | Promise<string>, payload: AssessmentPayload = QUIZ) {
    const dir = createSafeDir('quiz-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    db.updateAppSettings({ preferredProviderId: 'opencode' });
    const prompts: string[] = [];
    const providers = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: {
        opencode: standInAdapter(({ prompt }) => {
          prompts.push(prompt);
          return reply();
        }),
      },
      emitProviderEvent: () => undefined,
      emitMessageSaved: () => undefined,
    });
    const saved: Attempt[] = [];
    const quizzes = new QuizService({ db, providers, onAttemptSaved: (a) => saved.push(a) });
    const project = db.createProject({ name: 'Groups' });
    const artifact = db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title: 'Homomorphisms',
      pinned: false,
      payload,
    });
    return { db, paths, providers, quizzes, project, artifact, prompts, saved };
  }

  it('ends marking that was cut off when the app closed, and says so to the study plan', async () => {
    const ctx = setup(() => '## Item q2\nscore: 1\n### Feedback\nRight.');
    try {
      const { db, providers, quizzes, project, artifact, saved } = ctx;
      const run = quizzes.start(project.id, artifact.id);
      const written = RunAnswerSchema.parse({ response: 'α(e)α(e) = α(e)' });
      quizzes.submit({ runId: run.id, answers: { q2: written } });
      const answer = () =>
        db.listAttempts({ projectId: project.id, runId: run.id }).find((a) => a.itemId === 'q2');
      expect(answer()?.grading?.status).toBe('pending');
      // Marking goes on in this process.
      quizzes.settleInterrupted();
      expect(answer()?.grading?.status).toBe('pending');

      const told: Attempt[] = [];
      new QuizService({ db, providers, onAttemptSaved: (a) => told.push(a) }).settleInterrupted();
      expect(told.map((a) => [a.itemId, a.grading?.status, a.grading?.error?.code])).toEqual([
        ['q2', 'failed', 'grading_interrupted'],
      ]);
      await waitUntil(() => saved.some((a) => a.itemId === 'q2' && a.grading?.status === 'done'));
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }
  });

  it('autosaves answers, marks choices at submit, and has the tutor grade written answers', async () => {
    const ctx = setup(() =>
      [
        '## Item q2',
        'score: 0.5',
        'errorType: execution_slip',
        '- [met] Applies alpha :: ok',
        '- [missed] Cancels in H',
        '### Feedback',
        'You stopped one step short.',
      ].join('\n'),
    );
    try {
      const { quizzes, project, artifact, db } = ctx;
      expect(quizzes.current(project.id, artifact.id).run).toBeNull();

      const run = quizzes.start(project.id, artifact.id);
      quizzes.saveAnswers(
        run.id,
        {
          q1: {
            response: 'a',
            confidence: 'sure',
            hintsUsed: 0,
            questionId: null,
            seconds: 0,
            unknown: false,
            checked: false,
            askedTutor: false,
            writtenCheck: null,
          },
          unknown: {
            response: 'x',
            confidence: null,
            hintsUsed: 0,
            questionId: null,
            seconds: 0,
            unknown: false,
            checked: false,
            askedTutor: false,
            writtenCheck: null,
          },
        },
        42,
      );
      const resumed = quizzes.current(project.id, artifact.id);
      expect(resumed.run?.status).toBe('in_progress');
      expect(resumed.run?.answers.q1?.confidence).toBe('sure');
      expect(resumed.run?.answers.unknown).toBeUndefined();
      expect(resumed.run?.elapsedSeconds).toBe(42);

      const answers = {
        q1: {
          response: 'a',
          confidence: 'sure' as const,
          hintsUsed: 0,
          questionId: null,
          seconds: 0,
          unknown: false,
          checked: false,
          askedTutor: false,
          writtenCheck: null,
        },
        q2: {
          response: 'α(e)α(e) = α(e)',
          confidence: 'unsure' as const,
          hintsUsed: 1,
          questionId: null,
          seconds: 0,
          unknown: false,
          checked: false,
          askedTutor: false,
          writtenCheck: null,
        },
        q3: {
          response: ' 1 ',
          confidence: null,
          hintsUsed: 0,
          questionId: null,
          seconds: 0,
          unknown: false,
          checked: false,
          askedTutor: false,
          writtenCheck: null,
        },
      };
      const submitted = quizzes.submit({ runId: run.id, answers });
      expect(submitted.run?.status).toBe('submitted');
      const byItem = new Map(submitted.attempts.map((a) => [a.itemId, a]));
      expect(byItem.get('q1')).toMatchObject({
        isCorrect: false,
        confidence: 'sure',
        grading: { method: 'choice_match', status: 'done' },
      });
      expect(byItem.get('q3')).toMatchObject({
        isCorrect: true,
        grading: { method: 'choice_match' },
      });
      expect(byItem.get('q2')?.grading).toMatchObject({ method: 'tutor', status: 'pending' });
      expect(byItem.get('q2')?.hintsUsed).toBe(1);

      const q2Id = byItem.get('q2')!.id;
      await waitUntil(() => db.getAttempt(q2Id)?.grading?.status === 'done');
      expect(db.getAttempt(q2Id)).toMatchObject({
        isCorrect: false,
        score: 0.5,
        errorType: 'execution_slip',
        feedback: 'You stopped one step short.',
      });
      expect(ctx.prompts[0]).toContain('Applies alpha to e_G e_G');
      expect(ctx.prompts[0]).toContain('α(e)α(e) = α(e)');

      // Submitting twice changes nothing; a new start begins a fresh sitting.
      expect(quizzes.submit({ runId: run.id, answers }).attempts).toHaveLength(3);
      const retry = quizzes.start(project.id, artifact.id, ['q1', 'nope']);
      expect(retry.itemIds).toEqual(['q1']);
      const current = quizzes.current(project.id, artifact.id);
      expect(current.run?.id).toBe(retry.id);
      expect(current.history).toEqual([
        expect.objectContaining({ id: run.id, total: 3, correct: 1 }),
      ]);
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }
  });

  it('grades so many answers at a time that all of their pictures are seen', async () => {
    const items = Array.from({ length: 4 }, (_, i) => ({
      id: `q${i}`,
      kind: 'short_answer' as const,
      prompt: `Draw ${i}.`,
      choices: [],
      hints: [],
    }));
    const reply = items.map(({ id }) => `## Item ${id}\nscore: 1\n### Feedback\nRight.`).join('\n');
    let hold = async () => {};
    const ctx = setup(() => hold().then(() => reply), { ...QUIZ, items });
    try {
      const { db, paths, quizzes, project, artifact } = ctx;
      const library = new LibraryService(db, paths, new PdfiumService());
      const picture = (name: string) => {
        const { id } = library.saveDrawing({
          projectId: project.id,
          kind: 'ink',
          mimeType: 'image/png',
          fileBase64: Buffer.from(name).toString('base64'),
        });
        return `![sketch](fairuz-drawing:${id})`;
      };
      const run = quizzes.start(project.id, artifact.id);
      const answers = Object.fromEntries(
        items.map(({ id }) => {
          const response = [1, 2, 3].map((n) => picture(`${id} ${n}`)).join('\n\n');
          return [id, RunAnswerSchema.parse({ response })];
        }),
      );
      const { attempts } = quizzes.submit({ runId: run.id, answers });
      await waitUntil(() =>
        attempts.every(({ id }) => db.getAttempt(id)?.grading?.status === 'done'),
      );
      expect(ctx.prompts).toHaveLength(2);
      expect(ctx.prompts.join()).not.toContain('cannot see');
      expect(ctx.prompts[1]).toContain('[a sketch of theirs: image 6]');

      // One that is graded again while a later lot is still under way is only graded once more.
      const again = quizzes.start(project.id, artifact.id);
      const before = ctx.prompts.length;
      const held: Array<() => void> = [];
      hold = () => new Promise((go) => held.push(go));
      const later = quizzes.submit({ runId: again.id, answers }).attempts;
      const idOf = (itemId: string) => later.find((one) => one.itemId === itemId)!.id;
      const statusOf = (itemId: string) => db.getAttempt(idOf(itemId))?.grading?.status;
      await waitUntil(() => held.length === 1);
      held[0]!();
      await waitUntil(() => statusOf('q0') === 'done');
      quizzes.regrade({ attemptId: idOf('q0') });
      await waitUntil(() => held.length === 3);
      // The second lot comes to its end, and the first answer is still being graded.
      held[1]!();
      await waitUntil(() => statusOf('q3') === 'done');
      quizzes.regrade({ attemptId: idOf('q0') });
      expect(statusOf('q0')).toBe('pending');
      held[2]!();
      await waitUntil(() => statusOf('q0') === 'done');
      expect(ctx.prompts.length - before).toBe(3);
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }
  });

  it('keeps what is drawn as an answer until the quiz is handed in', async () => {
    const ctx = setup(() => '## Item q2\nscore: 1\n### Feedback\nRight.');
    try {
      const { db, paths, quizzes, project, artifact } = ctx;
      const run = quizzes.start(project.id, artifact.id);
      const sketch = (n: number) => ({
        pluginId: 'whiteboards',
        kind: 'board',
        data: JSON.stringify({ elements: [{ id: `line-${n}` }] }),
        dataVersion: 1,
      });
      const sketches = () => quizzes.current(project.id, artifact.id).sketches;
      const at = (itemId: string, sketchId = 'sk_1') => ({ runId: run.id, itemId, sketchId });
      quizzes.saveSketch(at('q2'), sketch(1));
      quizzes.saveSketch(at('q2', 'sk_2'), sketch(5));
      quizzes.saveSketch(at('q3'), sketch(1));
      quizzes.saveSketch(at('q3', 'sk_9'), sketch(1));
      quizzes.sketchPictured(at('q2'), 'drw_1');
      expect(sketches()).toEqual({
        q2: { sk_1: { drawingId: 'drw_1' }, sk_2: { drawingId: null } },
        q3: { sk_1: { drawingId: null }, sk_9: { drawingId: null } },
      });
      // They went on with it, so that picture is not of it any more.
      quizzes.saveSketch(at('q2'), sketch(2));
      expect(sketches().q2!.sk_1).toEqual({ drawingId: null });
      expect(quizzes.getSketch(at('q2'))).toEqual(sketch(2));
      expect(quizzes.getSketch(at('q2', 'sk_2'))).toEqual(sketch(5));
      expect(() => quizzes.saveSketch(at('q9'), sketch(1))).toThrow('not in the quiz');

      const library = new LibraryService(db, paths, new PdfiumService());
      const drawingOf = (words: string) =>
        library.saveDrawing({
          projectId: project.id,
          kind: 'ink',
          mimeType: 'image/png',
          fileBase64: Buffer.from(words).toString('base64'),
        }).id;
      const [first, second] = [drawingOf('a line'), drawingOf('a circle')];
      quizzes.sketchPictured(at('q2'), first);
      quizzes.sketchPictured(at('q2', 'sk_2'), second);
      const response = `Two: ![sketch](fairuz-drawing:${first}#sk_1)\n\nand\n\n![sketch](fairuz-drawing:${second}#sk_2)\n\nas shown.`;
      const { attempts } = quizzes.submit({
        runId: run.id,
        answers: {
          q2: RunAnswerSchema.parse({ response }),
          q3: RunAnswerSchema.parse({ response: '![sketch](fairuz-drawing:#sk_1)' }),
        },
      });
      expect(sketches()).toEqual({});
      // The answers have their pictures, and there is none of this one. What was taken out is gone.
      expect(db.sketches.of(run.id)).toEqual({ q3: { sk_1: { drawingId: null } } });
      const answerTo = (id: string) => attempts.find(({ itemId }) => itemId === id)!.responseText;
      expect(answerTo('q2')).toBe(
        `Two: ![sketch](fairuz-drawing:${first})\n\nand\n\n![sketch](fairuz-drawing:${second})\n\nas shown.`,
      );
      expect(answerTo('q3')).toBe('');
      // The grader is told where each of them stands.
      await waitUntil(() => ctx.prompts.length > 0);
      expect(ctx.prompts[0]).toContain(
        'Two: [a sketch of theirs: image 1]\n\nand\n\n[a sketch of theirs: image 2]\n\nas shown.',
      );
      expect(ctx.prompts[0]).not.toContain('fairuz-drawing');
      // The last save of a window that was still open.
      quizzes.saveSketch(at('q2'), sketch(3));
      expect(quizzes.getSketch(at('q2'))).toBeNull();

      const retake = quizzes.start(project.id, artifact.id);
      const again = { runId: retake.id, itemId: 'q2', sketchId: 'sk_1' };
      quizzes.saveSketch(again, sketch(1));
      quizzes.saveSketch(again, null);
      expect(sketches()).toEqual({});
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }
  });

  it('checks a written answer while practising, keeps it through autosaves, and reuses it on submit', async () => {
    const ctx = setup(
      () =>
        '## Item q2\nscore: 0.9\n- [met] Applies alpha\n- [met] Cancels\n### Feedback\nClean proof.',
      { ...QUIZ, mode: 'practice' },
    );
    try {
      const { quizzes, project, artifact, db, prompts } = ctx;
      const run = quizzes.start(project.id, artifact.id);
      const proof = 'α(e)α(e) = α(ee) = α(e), then cancel α(e) in H.';

      // Choices are checked in the renderer, and an empty answer has nothing to check.
      expect(() => quizzes.checkAnswer({ runId: run.id, itemId: 'q1', response: 'b' })).toThrow(
        /without the tutor/,
      );
      expect(() => quizzes.checkAnswer({ runId: run.id, itemId: 'q2', response: '  ' })).toThrow(
        /Write an answer/,
      );

      const pending = quizzes.checkAnswer({
        runId: run.id,
        itemId: 'q2',
        response: proof,
      });
      expect(pending.answers.q2).toMatchObject({
        response: proof,
        checked: true,
        writtenCheck: { status: 'pending' },
      });

      // An autosave that knows nothing of the check cannot change the answer the tutor saw.
      const saved = quizzes.saveAnswers(run.id, { q2: { ...EMPTY, response: 'changed' } });
      expect(saved.answers.q2).toMatchObject({ response: proof, checked: true });

      await waitUntil(
        () => db.getAssessmentRun(run.id)?.answers.q2?.writtenCheck?.status === 'done',
      );
      expect(db.getAssessmentRun(run.id)?.answers.q2?.writtenCheck).toMatchObject({
        score: 0.9,
        feedback: 'Clean proof.',
        criteria: [
          { criterion: 'Applies alpha', verdict: 'met' },
          { criterion: 'Cancels', verdict: 'met' },
        ],
      });
      // Checking again once done changes nothing.
      quizzes.checkAnswer({ runId: run.id, itemId: 'q2', response: 'other' });
      expect(prompts).toHaveLength(1);

      const submitted = quizzes.submit({
        runId: run.id,
        answers: { q2: { ...EMPTY, response: 'changed again' } },
      });
      const q2 = submitted.attempts.find((a) => a.itemId === 'q2');
      expect(q2).toMatchObject({
        responseText: proof,
        isCorrect: true,
        score: 0.9,
        feedback: 'Clean proof.',
        grading: { method: 'tutor', status: 'done' },
      });
      // The submitted answer is not graded a second time.
      expect(ctx.providers.isBusy()).toBe(false);
      expect(prompts).toHaveLength(1);
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }
  });

  it('unlocks a written answer whose check failed, and checks only in practice quizzes', async () => {
    const ctx = setup(
      () => {
        throw new Error('boom');
      },
      { ...QUIZ, mode: 'practice' },
    );
    try {
      const { quizzes, project, artifact, db } = ctx;
      const run = quizzes.start(project.id, artifact.id);
      quizzes.checkAnswer({ runId: run.id, itemId: 'q2', response: 'proof' });
      await waitUntil(
        () => db.getAssessmentRun(run.id)?.answers.q2?.writtenCheck?.status === 'failed',
      );
      expect(db.getAssessmentRun(run.id)?.answers.q2).toMatchObject({
        checked: false,
        writtenCheck: { status: 'failed', error: { code: 'turn_failed' } },
      });
      const saved = quizzes.saveAnswers(run.id, { q2: { ...EMPTY, response: 'better proof' } });
      expect(saved.answers.q2?.response).toBe('better proof');
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }

    const diagnostic = setup(() => '');
    try {
      const { quizzes, project, artifact } = diagnostic;
      const run = quizzes.start(project.id, artifact.id);
      expect(() => quizzes.checkAnswer({ runId: run.id, itemId: 'q2', response: 'proof' })).toThrow(
        /practice/,
      );
    } finally {
      await diagnostic.providers.shutdown();
      diagnostic.db.close();
    }
  });

  it('marks grading failed when the provider errors, and regrades on request', async () => {
    let fail = true;
    const ctx = setup(() => {
      if (fail) throw new Error('boom');
      return '## Item q2\nscore: 1\n- [met] All\n### Feedback\nCorrect.';
    });
    try {
      const { quizzes, project, artifact, db } = ctx;
      const run = quizzes.start(project.id, artifact.id);
      const result = quizzes.submit({
        runId: run.id,
        answers: {
          q2: {
            response: 'proof',
            confidence: null,
            hintsUsed: 0,
            questionId: null,
            seconds: 0,
            unknown: false,
            checked: false,
            askedTutor: false,
            writtenCheck: null,
          },
        },
      });
      const q2 = result.attempts.find((a) => a.itemId === 'q2')!;
      expect(result.attempts.find((a) => a.itemId === 'q1')).toMatchObject({
        isCorrect: false,
        grading: { method: 'none' },
      });
      await waitUntil(() => db.getAttempt(q2.id)?.grading?.status === 'failed');
      expect(db.getAttempt(q2.id)?.grading?.error).toBeTruthy();

      fail = false;
      expect(quizzes.regrade({ attemptId: q2.id }).grading?.status).toBe('pending');
      await waitUntil(() => db.getAttempt(q2.id)?.grading?.status === 'done');
      expect(db.getAttempt(q2.id)).toMatchObject({ isCorrect: true, score: 1 });
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }
  });

  it('shows the tutor answers with choice text, confidence and marks via get_quiz_results', async () => {
    const ctx = setup(() => '## Item q2\nscore: 0\n### Feedback\nNo.');
    try {
      const { db, paths, quizzes, project, artifact } = ctx;
      const tools = new FairuzToolExecutor({
        db,
        paths,
        library: new LibraryService(db, paths, new PdfiumService()),
        profile: new ProfileService(paths.profilePath),
      });
      const call = async (name: string, input: unknown) =>
        (await tools.execute({ projectId: project.id }, name, input)).output;
      const before = (await call('get_quiz_results', {
        artifactId: artifact.id,
      })) as { results: null; note: string };
      expect(before.note).toMatch(/not taken/);

      const run = quizzes.start(project.id, artifact.id);
      const during = (await call('get_quiz_results', {
        artifactId: artifact.id,
      })) as { note: string };
      expect(during.note).toMatch(/do not give away/i);

      quizzes.submit({
        runId: run.id,
        answers: {
          q1: {
            response: 'b',
            confidence: 'guess',
            hintsUsed: 0,
            questionId: null,
            seconds: 0,
            unknown: false,
            checked: false,
            askedTutor: false,
            writtenCheck: null,
          },
        },
      });
      const results = (await call('get_quiz_results', {
        artifactId: artifact.id,
      })) as {
        run: { correct: number; total: number };
        questions: Array<{ learner: Record<string, unknown>; result: { outcome: string } }>;
      };
      expect(results.run).toMatchObject({ correct: 1, total: 3 });
      expect(results.questions[0]).toMatchObject({
        choices: [
          { text: '$\\ln$', right: false },
          { text: '$x \\mapsto 2x + 1$', right: true, picked: true },
        ],
        learner: { confidence: 'guess' },
      });
      expect(results.questions[0]?.result.outcome).toBe('correct');
      expect(results.questions[1]?.result.outcome).toBe('unanswered');

      const viaArtifact = (await call('get_artifact', {
        artifactId: artifact.id,
      })) as { latestRun: { correct: number } | null };
      expect(viaArtifact.latestRun?.correct).toBe(1);
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }
  });
  it('points the tutor at the exact run and question a message is about, also in follow-ups', async () => {
    const asked: ProviderTurnRequest[] = [];
    const ctx = setup(() => '## Item q2\nscore: 0\n### Feedback\nNo.');
    const { db, paths, quizzes, project, artifact } = ctx;
    let done: (() => void) | null = null;
    const providers = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: {
        opencode: standInAdapter((request) => {
          asked.push(request);
          return 'Sure, let us look.';
        }),
      },
      emitProviderEvent: () => undefined,
      emitMessageSaved: (_tid, msg: ThreadMessage) => {
        if (msg.role === 'assistant') done?.();
      },
    });
    const send = async (input: Parameters<ProviderManager['sendMessage']>[0]) => {
      const finished = new Promise<void>((r) => {
        done = r;
      });
      const sent = await providers.sendMessage(input);
      await finished;
      return sent.userMessage;
    };
    try {
      const thread = db.createThread({
        projectId: project.id,
        scope: 'project',
        title: 'Quiz talk',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      const first = quizzes.start(project.id, artifact.id);
      quizzes.submit({ runId: first.id, answers: {} });
      const question = (itemId: string, label: string) =>
        attachmentLink({ kind: 'quiz', id: artifact.id, itemId }, label);
      // A retake is in progress: the quiz tab alone would say "do not give away answers".
      const retake = quizzes.start(project.id, artifact.id, ['q1']);

      const message = await send({
        threadId: thread.id,
        content: `Can we go over ${question('q2', 'the second')}, not ${question('q1', 'the first')}?`,
        providerId: 'opencode',
        captureIds: [],
        activeView: { kind: 'artifact', artifactId: artifact.id },
        quizRef: { artifactId: artifact.id, runId: first.id, itemId: 'q2' },
      });
      expect(message.quizRef).toEqual({ artifactId: artifact.id, runId: first.id, itemId: 'q2' });
      const { prompt } = asked.at(-1)!;
      expect(prompt).toContain(`question 2 (itemId=q2)`);
      expect(prompt).toContain(`runId=${first.id}`);
      // The quiz tab's own pointer is dropped in favour of the explicit reference.
      expect(prompt).not.toContain('[Active View: Quiz');
      expect(prompt).toContain(`retaking the quiz now (runId=${retake.id})`);
      // The message is about one question: a link to another one is only words.
      expect(prompt).toContain('go over [this quiz question (itemId=q2)], not the first?');
      expect(prompt).not.toContain('You made this quiz to decide');

      await send({
        threadId: thread.id,
        content: 'And why is that?',
        providerId: 'opencode',
        captureIds: [],
      });
      expect(JSON.stringify(asked.at(-1)!.history)).toContain(`runId=${first.id}`);

      // The whole of a quiz that was made to decide something: the tutor goes on with that.
      await send({
        threadId: thread.id,
        // Nothing is said in the learner's name.
        content: '',
        providerId: 'opencode',
        captureIds: [],
        quizRef: { artifactId: artifact.id, runId: first.id },
      });
      expect(asked.at(-1)!.prompt).toContain('You made this quiz to decide');
      expect(asked.at(-1)!.prompt).toContain('Start with kernels or go back to groups');
      expect(asked.at(-1)!.prompt).toContain('The learner has written nothing: Fairuz tells you');
      expect(asked.at(-1)!.prompt).not.toContain('without writing a question');

      // A run in progress can only be asked about one question at a time; this is ignored.
      const ignored = await send({
        threadId: thread.id,
        content: 'What about this one?',
        providerId: 'opencode',
        captureIds: [],
        quizRef: { artifactId: artifact.id, runId: retake.id },
      });
      expect(ignored.quizRef).toBeNull();
      expect(asked.at(-1)!.prompt).not.toContain('[About');
      expect(JSON.stringify(asked.at(-1)!.history)).toContain(
        'Fairuz told you that they had finished this',
      );
      expect(asked.at(-1)!.prompt).not.toContain(
        'The learner has written nothing: Fairuz tells you',
      );
    } finally {
      await providers.shutdown();
      await ctx.providers.shutdown();
      db.close();
    }
  });

  it('lets the learner ask about one question before submitting, and records that they did', async () => {
    const asked: ProviderTurnRequest[] = [];
    const ctx = setup(() => '## Item q2\nscore: 0\n### Feedback\nNo.', {
      ...QUIZ,
      mode: 'practice',
    });
    const { db, paths, quizzes, project, artifact } = ctx;
    let done: (() => void) | null = null;
    const providers = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: {
        opencode: standInAdapter((request) => {
          asked.push(request);
          return 'Here is what it asks.';
        }),
      },
      emitProviderEvent: () => undefined,
      emitMessageSaved: (_tid, msg: ThreadMessage) => {
        if (msg.role === 'assistant') done?.();
      },
    });
    const send = async (input: Parameters<ProviderManager['sendMessage']>[0]) => {
      const finished = new Promise<void>((r) => {
        done = r;
      });
      const sent = await providers.sendMessage(input);
      await finished;
      return sent.userMessage;
    };
    try {
      const thread = db.createThread({
        projectId: project.id,
        scope: 'project',
        title: 'Quiz help',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      const run = quizzes.start(project.id, artifact.id);
      const message = await send({
        threadId: thread.id,
        content: `What does this question in [the quiz](fairuz-ref:artifact/${artifact.id}) mean?`,
        providerId: 'opencode',
        captureIds: [],
        quizRef: { artifactId: artifact.id, runId: run.id, itemId: 'q1' },
      });
      expect(message.quizRef).toEqual({ artifactId: artifact.id, runId: run.id, itemId: 'q1' });
      const { prompt } = asked.at(-1)!;
      expect(prompt).toContain('question 1 (itemId=q1)');
      expect(prompt).toContain('has not submitted');
      expect(prompt).toContain('do not give its answer');
      expect(prompt).toMatch(/\[Mentioned: Saved assessment [^\]]*do not give away answers/);
      expect(db.getAssessmentRun(run.id)?.answers.q1?.askedTutor).toBe(true);

      // Autosave from a client that never heard of the question keeps the record.
      quizzes.saveAnswers(run.id, {
        q1: { ...EMPTY, response: 'b' },
        q3: { ...EMPTY, response: '1' },
      });
      expect(db.getAssessmentRun(run.id)?.answers.q1).toMatchObject({
        response: 'b',
        askedTutor: true,
      });
      quizzes.submit({ runId: run.id, answers: { q1: { ...EMPTY, response: 'b' } } });
      const attempts = db.listAttempts({ projectId: project.id, runId: run.id });
      expect(attempts.find((a) => a.itemId === 'q1')?.askedTutor).toBe(true);
      expect(attempts.find((a) => a.itemId === 'q3')?.askedTutor).toBe(false);
    } finally {
      await providers.shutdown();
      await ctx.providers.shutdown();
      db.close();
    }
  });

  it('says what a question means in a quiz without help, which is no help in the result', async () => {
    const asked: ProviderTurnRequest[] = [];
    const ctx = setup(() => '## Item q2\nscore: 0\n### Feedback\nNo.');
    const { db, paths, quizzes, project } = ctx;
    let done: (() => void) | null = null;
    const providers = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      adapterOverrides: {
        opencode: standInAdapter((request) => {
          asked.push(request);
          return 'It asks which one is none.';
        }),
      },
      emitProviderEvent: () => undefined,
      emitMessageSaved: (_tid, msg: ThreadMessage) => {
        if (msg.role === 'assistant') done?.();
      },
    });
    const tools = new FairuzToolExecutor({
      db,
      paths,
      library: new LibraryService(db, paths, new PdfiumService()),
      profile: new ProfileService(paths.profilePath),
    });
    const [one] = QUIZ.items;
    const choices = one!.choices.map((choice) => ({ ...choice, right: true }));
    const several = { ...one!, id: 'q4', prompt: 'Which are maps?', choices };
    try {
      for (const mode of ['timed', 'diagnostic'] as const) {
        const alone = db.saveArtifact({
          projectId: project.id,
          primitive: 'assessment',
          title: 'Without help',
          payload: { ...QUIZ, mode, items: [...QUIZ.items, several] },
        });
        const run = quizzes.start(project.id, alone.id);
        const quizRef = { artifactId: alone.id, runId: run.id, itemId: 'q1' };
        const { id: threadId } = db.createThread({
          projectId: project.id,
          scope: 'project',
          title: 'Unclear',
          resourceId: null,
          pageNum: null,
          pinned: false,
        });
        const ask = async (content: string, about?: typeof quizRef) => {
          const finished = new Promise<void>((r) => (done = r));
          const sent = await providers.sendMessage({
            threadId,
            content,
            providerId: 'opencode',
            captureIds: [],
            quizRef: about,
          });
          await finished;
          return { ...sent.userMessage, prompt: asked.at(-1)!.prompt };
        };

        const first = await ask('What does this mean?', quizRef);
        expect(first.quizRef).toEqual(quizRef);
        expect(first.prompt).toContain('question 1 (itemId=q1)');
        expect(first.prompt).toContain('nothing about how to get to the answer');
        expect(first.prompt).not.toContain('the ideas it rests on');
        // What they read, and not where the answers are.
        expect(first.prompt).toContain('Which map is **not** a homomorphism?');
        expect(first.prompt).not.toContain('get_artifact');
        expect(first.prompt).not.toContain('It does not send');
        expect(first.prompt).not.toContain('Choose all that apply');
        const second = await ask('And this?', { ...quizRef, itemId: 'q4' });
        expect(second.prompt).toContain('"note":"Choose all that apply."');
        expect(second.prompt).not.toContain('"right"');
        // All of it at once is for afterwards.
        expect((await ask('And the rest?', { ...quizRef, itemId: undefined! })).quizRef).toBeNull();

        const answer = { ...EMPTY, response: 'b' };
        quizzes.saveAnswers(run.id, { q1: answer });
        quizzes.submit({ runId: run.id, answers: { q1: answer } });
        const [q1] = db.listAttempts({ projectId: project.id, runId: run.id, itemId: 'q1' });
        expect(q1).toMatchObject({ isCorrect: true, askedTutor: false });
        // Now it is Ask, which changes nothing about what was asked before.
        const after = await ask('Why?', { ...quizRef, itemId: 'q3' });
        expect(after.prompt).toContain('discuss answers freely');
        const { output } = await tools.execute({ projectId: project.id }, 'get_quiz_results', {
          artifactId: alone.id,
        });
        const { questions } = output as { questions: Array<{ learner: object }> };
        expect(questions.map(({ learner }) => 'askedWhatItMeans' in learner)).toEqual([
          true,
          false,
          false,
          true,
        ]);
        expect(JSON.stringify(output)).not.toContain('askedTutorBeforeSubmitting');
      }
    } finally {
      await providers.shutdown();
      await ctx.providers.shutdown();
      db.close();
    }
  });

  it('returns a single question from get_quiz_results when asked', async () => {
    const ctx = setup(() => '## Item q2\nscore: 0\n### Feedback\nNo.');
    try {
      const { db, paths, quizzes, project, artifact } = ctx;
      const tools = new FairuzToolExecutor({
        db,
        paths,
        library: new LibraryService(db, paths, new PdfiumService()),
        profile: new ProfileService(paths.profilePath),
      });
      const run = quizzes.start(project.id, artifact.id);
      quizzes.submit({ runId: run.id, answers: {} });
      const one = await tools.execute({ projectId: project.id }, 'get_quiz_results', {
        artifactId: artifact.id,
        runId: run.id,
        itemId: 'q3',
      });
      expect(
        (one.output as { questions: Array<{ itemId: string; number: number }> }).questions,
      ).toEqual([expect.objectContaining({ itemId: 'q3', number: 3 })]);
      const missing = await tools.execute({ projectId: project.id }, 'get_quiz_results', {
        artifactId: artifact.id,
        itemId: 'nope',
      });
      expect(missing.isError).toBe(true);
    } finally {
      await ctx.providers.shutdown();
      ctx.db.close();
    }
  });
});
