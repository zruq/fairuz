import type { AiChoice } from '@fairuz/contracts';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vite-plus/test';
import { PlanSchema } from '../../../plugins/study-plan/plan.ts';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { ProviderManager } from './providers/manager.ts';
import type { ProviderTurnRequest } from './providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { createTestDir, removeTestDir, waitUntil } from './test-support.ts';
import { planContent } from './testing/plan-work.ts';
import { standInAdapter } from './testing/stand-in.ts';

let server: RunningFairuzServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

/** An AI that begins with the model of whichever session was last, as OpenCode does. */
async function setUp() {
  const asked: ProviderTurnRequest[] = [];
  const last = { model: 'ollama/qwen3' };
  /** Holds back what to begin with. */
  const look = { gate: Promise.resolve(), started: false };
  const { db, providers } = (server = await createFairuzServer({
    dbPath: ':memory:',
    watchSkills: false,
    coalesceMs: 0,
    adapterOverrides: {
      opencode: {
        ...standInAdapter((request) => {
          asked.push(request);
          last.model = request.model ?? last.model;
          return 'So it is.';
        }),
        firstModel: async () => {
          look.started = true;
          await look.gate;
          return last.model;
        },
        serviceOf: (model) => model.split('/')[0]!,
      },
    },
  }));
  const projectId = db.createProject({ name: 'Physics' }).id;
  const open = (model: string | null): AiChoice => ({
    providerId: 'opencode',
    model,
    effort: null,
  });
  const chat = (ai?: AiChoice) =>
    db.createThread({
      projectId,
      scope: 'project',
      // Named, so that no title is asked for.
      title: 'Forces',
      resourceId: null,
      pageNum: null,
      pinned: false,
      ai,
    }).id;
  const idle = () => waitUntil(() => !providers.isBusy());
  const send = async (threadId: string, ai: Partial<AiChoice> = {}) => {
    const turn = { threadId, content: 'Why?', captureIds: [] };
    await providers.sendMessage({ providerId: 'opencode', ...ai, ...turn });
    await idle();
  };
  const models = () => asked.map(({ model }) => model);
  return { server, db, providers, projectId, chat, open, send, idle, models, look };
}

it('keeps a chat on the model it began with, whatever ran since', async () => {
  const { db, providers, chat, open, send, idle, models } = await setUp();
  // As the window makes it before it knows of any model.
  const first = chat(open(null));
  await send(first, open(null));
  expect(db.getThread(first)?.ai).toEqual(open('ollama/qwen3'));
  expect(db.getAppSettings().preferredModels.opencode).toBe('ollama/qwen3');

  await send(chat(open('openrouter/opus')), open('openrouter/opus'));
  db.updateAppSettings({ preferredModels: { opencode: 'openrouter/opus' } });
  const reply = db.listMessages(first).at(-1)!;
  const again = { threadId: first, messageId: reply.id, ...open(null) };
  await providers.regenerateReply({ ...again, model: undefined, effort: undefined });
  await idle();
  await providers.regenerateReply({ ...again, messageId: db.listMessages(first).at(-1)!.id });
  await idle();
  expect(models()).toEqual(['ollama/qwen3', 'openrouter/opus', 'ollama/qwen3', 'ollama/qwen3']);
});

it('writes a text with the model of Settings, not the last one', async () => {
  const { providers, projectId, chat, open, send, models } = await setUp();
  const text = { projectId, providerId: 'opencode' as const, systemPrompt: 'Mark.', prompt: 'So.' };
  await providers.runTextGeneration(text);
  await send(chat(open('openrouter/opus')), open('openrouter/opus'));
  await providers.runTextGeneration({ ...text, model: null, effort: null });
  expect(models()).toEqual(['ollama/qwen3', 'openrouter/opus', 'ollama/qwen3']);
  expect(providers.readerOfText(text)).toBe('opencode ollama');
  expect(providers.readerOf(open(null))).toBeNull();
});

it('has a model by name however a reply starts, also when the tutor speaks first', async () => {
  const starts: Record<string, (t: Awaited<ReturnType<typeof setUp>>) => Promise<unknown>> = {
    setup: ({ providers, projectId, open }) =>
      providers.startProjectSetup({ projectId, filesToCome: [], ...open(null) }),
    retry: ({ db, providers, chat, open }) => {
      const threadId = chat(open(null));
      db.insertMessage({ threadId, role: 'user', content: 'Why?' });
      return providers.retryTurn({ threadId, ...open(null) });
    },
    edit: ({ db, providers, chat, open }) => {
      const threadId = chat(open(null));
      const messageId = db.insertMessage({ threadId, role: 'user', content: 'Why?' }).id;
      return providers.editMessage({ threadId, messageId, content: 'How?', ...open(null) });
    },
    plan: (t) => t.providers.greetWork({ ...planItem(t), ...t.open(null) }),
  };
  for (const [name, start] of Object.entries(starts)) {
    const t = await setUp();
    await start(t);
    await t.idle();
    expect([name, t.models()[0]]).toEqual([name, 'ollama/qwen3']);
    expect(t.db.getAppSettings().preferredModels.opencode).toBe('ollama/qwen3');
    await t.server.close();
  }
});

it('looks for the first model before a reply that turns out not to be due, too', async () => {
  const starts: Record<string, (t: Awaited<ReturnType<typeof setUp>>) => Promise<unknown>> = {
    review: ({ providers, chat, open }) => {
      const threadId = chat(open(null));
      return providers.reviewProjectSetup({ threadId, replyId: '-', changes: null, ...open(null) });
    },
    guided: ({ providers, chat, open }) =>
      providers.greetGuidedReading({ threadId: chat(open(null)), ...open(null) }),
  };
  for (const [name, start] of Object.entries(starts)) {
    const t = await setUp();
    await start(t);
    expect([name, t.db.getAppSettings().preferredModels.opencode]).toEqual([name, 'ollama/qwen3']);
    await t.server.close();
  }
});

it('does not wait long for the first model, and never lets the AI choose', async () => {
  const dir = createTestDir('first-model-');
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  const asked: ProviderTurnRequest[] = [];
  const providers = new ProviderManager({
    db,
    paths,
    coalesceMs: 0,
    firstModelWaitMs: 50,
    adapterOverrides: {
      opencode: {
        ...standInAdapter((request) => {
          asked.push(request);
          return 'So it is.';
        }),
        firstModel: () => new Promise<never>(() => {}),
      },
    },
    emitProviderEvent: () => undefined,
    emitMessageSaved: () => undefined,
  });
  const projectId = db.createProject({ name: 'Physics' }).id;
  // The adapter of OpenCode refuses that, and asks the learner to choose one.
  const text = { projectId, providerId: 'opencode' as const, systemPrompt: 'Mark.', prompt: 'So.' };
  await providers.runTextGeneration({ ...text, model: null });
  expect(asked[0]!.model).toBeUndefined();
  expect(db.getAppSettings().preferredModels).toEqual({});
  await providers.shutdown();
  db.close();
  removeTestDir(dir);
});

it('leaves what was chosen while it looked for the first model', async () => {
  const t = await setUp();
  const { threadId } = planItem(t);
  let found = () => {};
  t.look.gate = new Promise((done) => (found = done));
  const greeting = t.providers.greetWork({ threadId, ...t.open(null) });
  await waitUntil(() => t.look.started);
  t.db.setThreadAi(threadId, t.open('openrouter/opus'));
  found();
  await greeting;
  await t.idle();
  expect(t.models()).toEqual(['openrouter/opus']);
  expect(t.db.getThread(threadId)?.ai).toEqual(t.open('openrouter/opus'));
});

it('says that Fairuz is closing when it does so meanwhile', async () => {
  const t = await setUp();
  let found = () => {};
  t.look.gate = new Promise((done) => (found = done));
  const threadId = t.chat(t.open(null));
  const sending = t.send(threadId, t.open(null)).catch((err: unknown) => err);
  await waitUntil(() => t.look.started);
  const closing = t.server.close();
  found();
  expect(await sending).toMatchObject({ notice: { code: 'server_shutting_down' } });
  await closing;
  expect(t.models()).toEqual([]);
});

it('asks an AI without models once, and ends what it does when Fairuz closes', async () => {
  const did: string[] = [];
  const { providers, close } = await createFairuzServer({
    dbPath: ':memory:',
    watchSkills: false,
    adapterOverrides: {
      opencode: {
        ...standInAdapter(() => 'So it is.'),
        listModels: () => {
          did.push('list');
          return Promise.resolve({
            providerId: 'opencode',
            models: [],
            defaultModelId: null,
            supportsCustomModel: false,
          });
        },
        firstModel: () => {
          did.push('first');
          return Promise.resolve(null);
        },
        close: () => {
          did.push('close');
          return Promise.resolve();
        },
      },
    },
  });
  await providers.listProviderModels('opencode');
  await close();
  expect(did).toEqual(['list', 'close']);
});

/** A part of a plan with a chat of its own, which has no model yet. */
function planItem({ server, db, projectId, open }: Awaited<ReturnType<typeof setUp>>) {
  const plan = PlanSchema.parse({
    items: [
      {
        id: 'one',
        kind: 'practice',
        title: 'Forces',
        steps: [{ id: '0', kind: 'talk', text: 'Say it' }],
      },
    ],
  });
  const type = { pluginId: 'study-plan', kind: 'plan' };
  const { id } = db.items.create({
    ...type,
    projectId,
    title: 'Physics',
    content: planContent(plan),
  });
  const { thread } = server.work.open({ source: { kind: 'plugin_item', id }, partId: 'one' });
  db.setThreadAi(thread.id, open(null));
  return { threadId: thread.id };
}
