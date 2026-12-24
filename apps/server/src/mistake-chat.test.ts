import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { MistakeService } from './mistakes/mistake-service.ts';
import { OwnWords } from './mistakes/own-words.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { ProviderManager } from './providers/manager.ts';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { LibraryService } from './resources/library-service.ts';
import { closedAfterTest, createTestDir, removeTestDir, waitUntil } from './test-support.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

const AI = { providerId: 'antigravity_cli' as const, model: null, effort: null };

/** A page of a mistake, and an AI whose readings are given and whose replies wait to be let go. */
function setUp(readings: string[]) {
  const dir = createTestDir('mistake-chat-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const project = db.createProject({ name: 'Algebra' });
  const turns: ProviderTurnRequest[] = [];
  const letGo: Array<() => void> = [];
  const adapter: ProviderAdapter = {
    id: AI.providerId,
    displayName: 'Scripted CLI (test)',
    capabilities: {
      streaming: true,
      imageInput: false,
      resume: true,
      mcp: false,
      modelSelection: true,
      permissionModes: ['default'],
    },
    probe: () => Promise.reject(new Error('not asked')),
    startTurn: (req, { onSessionId }) => {
      const isReading = req.lane === 'textGeneration';
      if (!isReading) {
        turns.push(req);
        onSessionId?.(`session-${turns.length}`);
      }
      const finalText = isReading ? readings.shift()! : `Reply ${turns.length}`;
      const done = isReading
        ? Promise.resolve()
        : new Promise<void>((resolve) => letGo.push(resolve));
      return Promise.resolve({
        turnId: req.turnId,
        done: done.then(() => ({ finalText, stopReason: 'end_turn' })),
        cancel: () => {
          for (const go of letGo) go();
          return Promise.resolve();
        },
      });
    },
  };
  const heard: string[] = [];
  const providers = new ProviderManager({
    db,
    paths,
    coalesceMs: 0,
    adapterOverrides: { [AI.providerId]: adapter },
    emitProviderEvent: () => undefined,
    emitMessageSaved: (_threadId, { content }) => heard.push(content),
    emitThreadUpdated: () => undefined,
  });
  const library = new LibraryService(db, paths, new PdfiumService());
  const mistakes = new MistakeService({ db, library });
  const ownWords = new OwnWords({ db, mistakes, providers });
  const { mistake } = db.createMistake({
    projectId: project.id,
    errorType: 'conceptual_confusion',
    topic: 'What makes a number an eigenvalue',
    contents: {
      points: [
        {
          id: 'p1',
          said: [{ words: 'a nonzero scalar', at: '2026-12-26T10:00:00.000Z' }],
          right: '0 can be one too.',
          addedAt: '2026-12-26T10:00:00.000Z',
          clearedAt: null,
          recall: null,
          tries: [],
        },
      ],
      toDo: [],
    },
  });
  const page = () => mistakes.get(mistake.id).payload;
  const check = async (words: string) => {
    ownWords.check({ mistakeId: mistake.id, words, ai: AI });
    await waitUntil(() => page().check?.status === 'done');
    return db.getThread(page().chatId!)!;
  };
  const send = (threadId: string, content: string) =>
    providers.sendMessage({ threadId, content, providerId: AI.providerId, captureIds: [] });
  const said = (threadId: string) => db.listMessages(threadId).map(({ content }) => content);
  return { db, mistake, providers, check, send, said, turns, letGo, heard, page };
}

describe('the chat that goes on from the page of a mistake', () => {
  it('begins with what was said there, and knows the page', async () => {
    const t = setUp(['right: none\nwrong: 1\nWhat are the eigenvalues of 0?']);
    const chat = await t.check('A nonzero scalar.');
    expect(t.heard).toEqual(['A nonzero scalar.', 'What are the eigenvalues of 0?']);

    await t.send(chat.id, 'It has none.');
    const [turn] = t.turns;
    expect(turn).toMatchObject({ sessionId: null });
    expect(turn!.history.map(({ role, content }) => [role, content])).toEqual([
      ['user', 'A nonzero scalar.'],
      ['assistant', 'What are the eigenvalues of 0?'],
    ]);
    expect(turn!.prompt).toContain('This chat goes on from a page of the learner’s');
    expect(turn!.prompt).toContain(`mistakeId=${t.mistake.id}`);
    expect(turn!.prompt).toContain('0 can be one too.');
    t.letGo[0]!();
    await waitUntil(() => t.said(chat.id).length === 4);
    // It has the name of the mistake.
    expect(t.db.getThread(chat.id)?.title).toBe('What makes a number an eigenvalue');
  });

  it('is gone on with after a reply that is still being written, and the AI hears of it', async () => {
    const t = setUp([
      'right: none\nwrong: 1\nWhat are the eigenvalues of 0?',
      'right: 1\nwrong: none\nIt counts now.',
    ]);
    const chat = await t.check('A nonzero scalar.');
    await t.send(chat.id, 'It has none.');
    expect(t.db.getThread(chat.id)?.providerSessionId).toBe('session-1');

    // The page says at once what came of it.
    await t.check('Any scalar.');
    expect(t.page().check).toMatchObject({ isUnderstood: true, reply: 'It counts now.' });
    expect(t.said(chat.id)).toHaveLength(3);
    t.letGo[0]!();
    await waitUntil(() => t.said(chat.id).length === 6);
    expect(t.said(chat.id).slice(2)).toEqual([
      'It has none.',
      'Reply 1',
      'Any scalar.',
      'It counts now.',
    ]);

    // Its session knows nothing of that, so it starts from the messages.
    await t.send(chat.id, 'Thanks');
    expect(t.turns[1]).toMatchObject({ sessionId: null });
    expect(t.turns[1]!.history.at(-1)?.content).toBe('It counts now.');
    t.letGo[1]!();
    await waitUntil(() => t.said(chat.id).length === 8);
  });

  it('has what was said on the page when the app closes before a reply ends', async () => {
    const t = setUp([
      'right: none\nwrong: 1\nWhat are the eigenvalues of 0?',
      'right: 1\nwrong: none\nIt counts now.',
    ]);
    const chat = await t.check('A nonzero scalar.');
    await t.send(chat.id, 'It has none.');
    await t.check('Any scalar.');
    await t.providers.shutdown();
    expect(t.said(chat.id).slice(-2)).toEqual(['Any scalar.', 'It counts now.']);
    // Once, also when the reply ends after all.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(t.said(chat.id).filter((words) => words === 'Any scalar.')).toHaveLength(1);
  });
});
