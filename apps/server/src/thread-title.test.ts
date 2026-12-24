import { mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chatTitleFromMessage } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { ProviderManager } from './providers/manager.ts';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { closedAfterTest, removeTestDir } from './test-support.ts';

function createSafeTestDir(prefix: string): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}

const FIRST_MESSAGE = 'Is [Groups](fairuz-ref:plugin_item/wb1) right about \\*kernels\\*?';

interface Options {
  title?: string;
  scope?: 'project' | 'anchor';
  /** What the model answers when it is asked for a title. */
  named?: string | (() => string);
}

function setup(dirs: string[], options: Options = {}) {
  const { named = 'Title: "Kernels and injectivity."\nExtra line' } = options;
  const dir = createSafeTestDir('thread-title-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const project = db.createProject({ name: 'Titles' });
  db.updateAppSettings({ preferredModels: { antigravity_cli: 'gemini-usual' } });
  const thread = db.createThread({
    projectId: project.id,
    scope: options.scope ?? 'project',
    title: options.title ?? chatTitleFromMessage(FIRST_MESSAGE),
    resourceId: null,
    pageNum: null,
    pinned: false,
    ai: { providerId: 'antigravity_cli', model: null, effort: null },
  });

  const requests: ProviderTurnRequest[] = [];
  const adapter: ProviderAdapter = {
    id: 'antigravity_cli',
    displayName: 'Scripted CLI (test)',
    capabilities: {
      streaming: true,
      imageInput: false,
      resume: true,
      mcp: false,
      modelSelection: true,
      permissionModes: ['default'],
    },
    probe: () =>
      Promise.resolve({
        providerId: 'antigravity_cli',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    startTurn: (req) => {
      requests.push(req);
      // One-off text generation runs without a thread of its own (`tg_` turn ids).
      const finalText = req.turnId.startsWith('tg_')
        ? typeof named === 'string'
          ? named
          : named()
        : 'A kernel is…';
      return Promise.resolve({
        turnId: req.turnId,
        done: Promise.resolve({ finalText, stopReason: 'end_turn' }),
        cancel: () => Promise.resolve(),
      });
    },
  };

  const waiters: Array<() => void> = [];
  const renamed: string[] = [];
  const topicsChanged: string[] = [];
  const manager = new ProviderManager({
    db,
    paths,
    coalesceMs: 0,
    adapterOverrides: { antigravity_cli: adapter },
    emitProviderEvent: () => undefined,
    emitMessageSaved: (_threadId, message) => {
      if (message.role === 'assistant') for (const wake of waiters.splice(0)) wake();
    },
    emitThreadUpdated: (threadId) => renamed.push(threadId),
    emitTopicsChanged: (projectId) => topicsChanged.push(projectId),
  });
  const send = async (content: string) => {
    const reply = new Promise<void>((wake) => waiters.push(wake));
    await manager.sendMessage({
      threadId: thread.id,
      content,
      providerId: 'antigravity_cli',
      captureIds: [],
    });
    await reply;
    // Let the title request after the reply settle.
    await new Promise((settle) => setTimeout(settle, 20));
  };
  /** Has the last reply written again. */
  const again = async () => {
    const reply = new Promise<void>((wake) => waiters.push(wake));
    const messageId = db.listMessages(thread.id).at(-1)!.id;
    await manager.regenerateReply({
      threadId: thread.id,
      messageId,
      providerId: 'antigravity_cli',
    });
    await reply;
    await new Promise((settle) => setTimeout(settle, 20));
  };
  /** Has the last message of the learner say something else. */
  const edit = async (content: string) => {
    const reply = new Promise<void>((wake) => waiters.push(wake));
    const messageId = db.listMessages(thread.id).findLast(({ role }) => role === 'user')!.id;
    await manager.editMessage({
      threadId: thread.id,
      messageId,
      content,
      providerId: 'antigravity_cli',
    });
    await reply;
    await new Promise((settle) => setTimeout(settle, 20));
  };
  return { db, thread, requests, renamed, topicsChanged, send, again, edit };
}

describe('Chat titles', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) removeTestDir(dir);
  });

  it('starts from the first message as plain text', () => {
    expect(chatTitleFromMessage(FIRST_MESSAGE)).toBe('Is Groups right about *kernels*?');
    expect(chatTitleFromMessage('')).toBe('New chat');
  });

  it('names a new chat after its first reply, once', async () => {
    const t = setup(dirs);
    await t.send(FIRST_MESSAGE);
    expect(t.db.getThread(t.thread.id)?.title).toBe('Kernels and injectivity');
    expect(t.renamed).toEqual([t.thread.id]);
    const titleRequest = t.requests.find((r) => r.turnId.startsWith('tg_'));
    expect(titleRequest?.prompt).toContain('Learner:');
    expect(titleRequest?.mcpServer).toBeUndefined();
    // The model of the chat, which is the provider's own here, whatever Settings have.
    expect(titleRequest?.model).toBeUndefined();

    await t.send('And the image?');
    expect(t.requests.filter((r) => r.turnId.startsWith('tg_'))).toHaveLength(1);
  });

  it('keeps a title the learner chose, and that of a chat about a highlight', async () => {
    const renamedByLearner = setup(dirs, { title: 'Exam prep' });
    await renamedByLearner.send(FIRST_MESSAGE);
    expect(renamedByLearner.db.getThread(renamedByLearner.thread.id)?.title).toBe('Exam prep');

    const anchored = setup(dirs, { scope: 'anchor' });
    await anchored.send(FIRST_MESSAGE);
    expect(anchored.db.getThread(anchored.thread.id)?.title).toBe(
      chatTitleFromMessage(FIRST_MESSAGE),
    );
  });
});

describe('What a chat is about', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) removeTestDir(dir);
  });
  const about = (t: ReturnType<typeof setup>, ...names: string[]) =>
    t.db.topics
      .records(t.thread.projectId, names)
      .map((record) => record?.chats.map(({ id }) => id === t.thread.id) ?? null);
  const asks = (t: ReturnType<typeof setup>) =>
    t.requests.filter(({ turnId }) => turnId.startsWith('tg_'));

  it('comes with its title, in the names that are known', async () => {
    const t = setup(dirs, { named: 'Kernels and injectivity\nTopics: kernels; Injective maps' });
    for (const name of ['Kernels', 'Cosets']) t.db.topics.idOf(t.thread.projectId, name);
    await t.send(FIRST_MESSAGE);
    expect(t.db.getThread(t.thread.id)?.title).toBe('Kernels and injectivity');
    expect(asks(t)[0]!.prompt).toContain('Known topics: Cosets; Kernels');
    expect(about(t, 'Kernels', 'Injective maps', 'Cosets')).toEqual([[true], [true], null]);
    expect(t.topicsChanged).toEqual([t.thread.projectId]);
    // By any name of the same idea.
    const id = (name: string) => t.db.topics.idOf(t.thread.projectId, name);
    t.db.topics.merge(t.thread.projectId, id('Null spaces'), id('Kernels'));
    expect(about(t, 'null spaces')).toEqual([[true]]);
  });

  it('is asked for a chat about a highlight, and not alone for one with a name of its own', async () => {
    const anchored = setup(dirs, { scope: 'anchor', named: 'Kernels\nTopics: Kernels' });
    await anchored.send(FIRST_MESSAGE);
    expect(about(anchored, 'Kernels')).toEqual([[true]]);

    const planned = setup(dirs, { title: 'Read 5A', named: 'Kernels\nTopics: Kernels' });
    await planned.send(FIRST_MESSAGE);
    expect(asks(planned)).toEqual([]);
  });

  it('is looked at again once the chat has grown, by what was said since', async () => {
    let topics = 'Kernels';
    const t = setup(dirs, {
      title: 'Question 1',
      named: () => `A title\nTopics: ${topics}`,
    });
    for (let i = 1; i <= 5; i++) await t.send(`Question ${i}`);
    expect(asks(t)).toHaveLength(1);
    topics = 'Cosets';
    await t.send('Question 6');
    await t.send('Question 7');
    const [, second, ...more] = asks(t);
    expect(more).toEqual([]);
    expect(second!.prompt).toContain('Question 2');
    expect(second!.prompt).toContain('Question 6');
    expect(second!.prompt).not.toContain('Question 1\n');
    // What it was about before, it is still about.
    expect(about(t, 'Kernels', 'Cosets')).toEqual([[true], [true]]);
    expect(t.db.getThread(t.thread.id)?.title).toBe('A title');
  });

  it('is asked for once, however many replies there are to one count of messages', async () => {
    const t = setup(dirs, { scope: 'anchor', named: 'Kernels\nTopics: Kernels' });
    await t.send(FIRST_MESSAGE);
    await t.again();
    await t.again();
    expect(asks(t)).toHaveLength(1);
  });

  it('is read again where a message was written anew', async () => {
    const t = setup(dirs, { scope: 'anchor', named: 'A title\nTopics: Kernels' });
    await t.send('Question 1');
    await t.edit('Something else');
    expect(asks(t)).toHaveLength(1);
    for (let i = 2; i <= 6; i++) await t.send(`Question ${i}`);
    expect(asks(t)).toHaveLength(2);
    expect(asks(t)[1]!.prompt).toContain('Something else');
  });

  it('is not taken from words that they changed meanwhile', async () => {
    const t = setup(dirs, {
      named: () => {
        // While the model writes the title.
        if (asks(t).length === 1) {
          const [first] = t.db.listMessages(t.thread.id);
          t.db.db.prepare("UPDATE messages SET content = 'Rings?' WHERE id = ?").run(first!.id);
        }
        return `Title ${asks(t).length}\nTopics: Kernels`;
      },
    });
    await t.send(FIRST_MESSAGE);
    expect(about(t, 'Kernels')).toEqual([null]);
    expect(t.db.getThread(t.thread.id)?.title).toBe(chatTitleFromMessage(FIRST_MESSAGE));
  });

  it('goes with a first message that is written anew before there is a title', async () => {
    let fails = true;
    const named = () => {
      if (fails) throw new Error('limit');
      return 'Rings\nTopics: Rings';
    };
    const t = setup(dirs, { named });
    await t.send(FIRST_MESSAGE);
    await t.edit('What is a ring?');
    expect(t.db.getThread(t.thread.id)?.title).toBe('What is a ring?');
    fails = false;
    await t.send('And a field?');
    expect(t.db.getThread(t.thread.id)?.title).toBe('Rings');
  });

  it('comes with the next reply when the first request failed, and the title too', async () => {
    let fails = true;
    const named = () => {
      if (fails) throw new Error('limit');
      return 'Kernels\nTopics: Kernels';
    };
    const t = setup(dirs, { named });
    await t.send(FIRST_MESSAGE);
    fails = false;
    await t.send('And the image?');
    await t.send('And a field?');
    expect(asks(t)).toHaveLength(2);
    expect(t.db.getThread(t.thread.id)?.title).toBe('Kernels');
    expect(about(t, 'Kernels')).toEqual([[true]]);
  });

  it('is asked for again when that failed, though not for ever', async () => {
    let fails = true;
    const named = () => {
      if (fails) throw new Error('limit');
      return 'Kernels\nTopics: Kernels';
    };
    const t = setup(dirs, { scope: 'anchor', named });
    await t.send('Question 1');
    expect(about(t, 'Kernels')).toEqual([null]);
    fails = false;
    await t.send('Question 2');
    expect(asks(t)).toHaveLength(2);
    // Nothing of what was said is left out.
    expect(asks(t)[1]!.prompt).toContain('Question 1');
    expect(about(t, 'Kernels')).toEqual([[true]]);

    const never = setup(dirs, {
      scope: 'anchor',
      named: () => {
        throw new Error('limit');
      },
    });
    for (let i = 1; i <= 5; i++) await never.send(`Question ${i}`);
    expect(asks(never)).toHaveLength(3);
  });

  it('is asked for later when the reply at that count never came', async () => {
    const t = setup(dirs, { title: 'Question 1', named: 'A title\nTopics: Kernels' });
    for (let i = 1; i <= 5; i++) await t.send(`Question ${i}`);
    // The sixth one failed.
    t.db.insertMessage({ threadId: t.thread.id, role: 'user', content: 'Question 6' });
    await t.send('Question 7');
    expect(asks(t)).toHaveLength(2);
    expect(asks(t)[1]!.prompt).toContain('Question 2');
    expect(asks(t)[1]!.prompt).toContain('Question 7');
    await t.send('Question 8');
    expect(asks(t)).toHaveLength(2);
  });

  it('is nothing where the model names nothing', async () => {
    const t = setup(dirs, { named: 'Planning the week\nTopics:' });
    await t.send(FIRST_MESSAGE);
    expect(t.db.getThread(t.thread.id)?.title).toBe('Planning the week');
    expect(t.db.topics.list(t.thread.projectId)).toEqual([]);
    expect(t.topicsChanged).toEqual([]);
  });

  it('goes with the chat', async () => {
    const t = setup(dirs, { named: 'Kernels\nTopics: Kernels' });
    await t.send(FIRST_MESSAGE);
    t.db.deleteThread(t.thread.id);
    expect(t.db.topics.records(t.thread.projectId, ['Kernels'])).toEqual([null]);
  });
});
