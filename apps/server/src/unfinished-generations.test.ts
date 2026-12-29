import { join } from 'node:path';
import type { AssessmentPayload } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import type { ProviderAdapter } from './providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { createTestDir, removeTestDir, waitUntil } from './test-support.ts';
import { standInAdapter } from './testing/stand-in.ts';

/**
 * Grades are saved when the model's reply ends. A reply that ended early,
 * because the app was closing or the connection broke, must not be saved as if it was whole.
 */

const GRADE = '## Item q1\nscore: 0.5\n- [met] One\n### Feedback\nHalf of the feed';

const QUIZ: AssessmentPayload = {
  mode: 'practice',
  timeLimitSeconds: null,
  instructions: '',
  items: [
    {
      id: 'q1',
      kind: 'free_response',
      prompt: 'Explain guilds.',
      choices: [],
      hints: [],
      rubric: 'Names one; explains it.',
    },
  ],
};

let dir: string;
let server: RunningFairuzServer;

afterEach(async () => {
  await server.close();
  removeTestDir(dir);
});

/** A server whose model sends `text` and then hangs, until the test breaks the connection. */
async function startWithHalfReply(text: string) {
  dir = createTestDir('unfinished-');
  const dbPath = join(dir, 'fairuz.sqlite');
  let requests = 0;
  let breakConnection = () => {};
  const halfway: ProviderAdapter = {
    ...standInAdapter(() => ''),
    startTurn: ({ turnId }, { onEvent }) => {
      requests++;
      const base = { sessionId: 's', turnId, sequence: 0, timestamp: 'now' };
      const ended = (code: 'cancelled' | 'provider_error', message: string) => {
        onEvent({ kind: 'turn.error', ...base, code, message });
        return { finalText: text, stopReason: code };
      };
      const { promise: done, resolve } = Promise.withResolvers<ReturnType<typeof ended>>();
      onEvent({ kind: 'text.delta', ...base, delta: text });
      breakConnection = () => resolve(ended('provider_error', 'socket hang up'));
      const cancel = () => Promise.resolve(resolve(ended('cancelled', 'Stopped')));
      return Promise.resolve({ turnId, done, cancel });
    },
  };
  server = await createFairuzServer({
    dataDir: dir,
    dbPath,
    coalesceMs: 0,
    adapterOverrides: { opencode: halfway },
  });
  server.db.updateAppSettings({ preferredProviderId: 'opencode' });
  const project = server.db.createProject({ name: 'Guilds' });
  return {
    project,
    dbPath,
    /** Once the model has sent its half: ends it, by closing the app or by a lost connection. */
    end: async (how: 'app closes' | 'connection breaks') => {
      await waitUntil(() => requests === 1);
      if (how === 'app closes') await server.close();
      else breakConnection();
    },
  };
}

/** Reads the database again, as the next start of the app would. */
function reopen<Result>(dbPath: string, read: (db: FairuzDatabase) => Result): Result {
  const db = new FairuzDatabase(dbPath);
  try {
    return read(db);
  } finally {
    db.close();
  }
}

describe('a reply that ended early', () => {
  it.each([
    ['app closes', 'grading_interrupted'],
    ['connection breaks', 'turn_failed'],
  ] as const)('is not saved as a grade when the %s, and the answer says so', async (how, code) => {
    const { project, dbPath, end } = await startWithHalfReply(GRADE);
    const artifact = server.db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title: 'Guilds',
      pinned: false,
      payload: QUIZ,
    });
    const run = server.quizzes.start(project.id, artifact.id);
    const { attempts } = server.quizzes.submit({
      runId: run.id,
      answers: {
        q1: {
          response: 'They set prices.',
          unknown: false,
          drawingId: null,
          confidence: null,
          hintsUsed: 0,
          questionId: null,
          seconds: 0,
          checked: false,
          askedTutor: false,
          writtenCheck: null,
        },
      },
    });
    await end(how);
    await waitUntil(() => !server.activity().turn);
    await server.close();
    expect(reopen(dbPath, (db) => db.getAttempt(attempts[0]!.id))).toMatchObject({
      score: null,
      feedback: '',
      grading: { status: 'failed', error: { code } },
    });
  });

  it('is cancelled when the app closes while the provider is still starting', async () => {
    dir = createTestDir('unfinished-');
    let start = () => {};
    let cancelled = () => {};
    const starting = new Promise<void>((resolve) => (start = resolve));
    const done = new Promise<{ finalText: string; stopReason: string }>((resolve) => {
      cancelled = () => resolve({ finalText: 'Half', stopReason: 'cancelled' });
    });
    const slow = {
      id: 'opencode',
      displayName: 'Slow',
      capabilities: {},
      startTurn: async () => {
        await starting;
        return { turnId: 't', done, cancel: () => Promise.resolve(cancelled()) };
      },
    } as unknown as ProviderAdapter;
    server = await createFairuzServer({
      dataDir: dir,
      dbPath: join(dir, 'fairuz.sqlite'),
      adapterOverrides: { opencode: slow },
    });
    const project = server.db.createProject({ name: 'Guilds' });
    const outcome = server.providers.runTextGeneration({
      projectId: project.id,
      providerId: 'opencode',
      systemPrompt: '',
      prompt: 'Write a summary',
    });
    const closing = server.close();
    start();
    await expect(outcome).rejects.toThrow(/shutting down/);
    await closing;
  });
});
