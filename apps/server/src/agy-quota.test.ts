import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProviderEvent } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { AgyAcpProviderAdapter } from './providers/agy-acp-adapter.ts';
import { ProviderManager } from './providers/manager.ts';
import { ReadingHelpers } from './providers/reading-helpers.ts';
import { createTestDir, removeTestDir } from './test-support.ts';

/** As `agy` 1.6.4 ended two chats on 2026-12-26: as a line of the reply, in a turn that ends well. */
const NOTICE =
  '\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 8m46s.\n';

/** Answers with the parts in `reply`, or in `title` when it is asked to name a chat. */
const FAKE_AGY = String.raw`
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const [, , planPath, logPath] = process.argv;
if (process.argv.includes('models')) process.exit(0);
const { reply, title, stopReason } = JSON.parse(readFileSync(planPath, 'utf8'));
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
let names = false;
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'session/resume') return send({ id, error: { code: -32002, message: 'gone' } });
  if (method === 'session/new') {
    names = JSON.stringify(params).includes('You name study chats');
    return send({ id, result: { sessionId: 'sess_1' } });
  }
  if (method !== 'session/prompt') return id !== undefined && send({ id, result: {} });
  appendFileSync(logPath, JSON.stringify({ names, prompt: params.prompt }) + '\n');
  for (const text of names ? title : reply) {
    send({ method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
  }
  send({ id, result: { stopReason: stopReason ?? 'end_turn' } });
});
`;

interface Plan {
  reply: string[];
  title?: string[];
}

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function setup() {
  const dir = createTestDir('agy-quota-');
  cleanups.push(() => removeTestDir(dir));
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  const [script, planPath, logPath] = ['agy.mjs', 'plan.json', 'log.jsonl'].map((name) =>
    join(dir, name),
  ) as [string, string, string];
  writeFileSync(script, FAKE_AGY);
  const agy = { binaryPath: process.execPath, spawnArgsPrefix: [script, planPath, logPath] };
  const events: ProviderEvent[] = [];
  const manager = new ProviderManager({
    db,
    paths,
    coalesceMs: 0,
    agyOptions: agy,
    emitProviderEvent: (_threadId, event) => events.push(event),
    emitMessageSaved: () => undefined,
  });
  cleanups.push(async () => {
    await manager.shutdown();
    db.close();
  });
  const project = db.createProject({ name: 'Algebra' });
  const thread = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'What is a kernel?',
    resourceId: null,
    pageNum: null,
    pinned: false,
    ai: { providerId: 'antigravity_cli', model: null, effort: null },
  });
  const plan = ({ reply, title = ['Kernels\nTopics: —'] }: Plan) =>
    writeFileSync(planPath, JSON.stringify({ reply, title }));
  /** Until it ended, with what was told of it. */
  const ends = async (run: () => Promise<unknown>) => {
    events.length = 0;
    await run();
    await expect.poll(() => manager.isBusy(), { timeout: 10_000 }).toBe(false);
    return [...events];
  };
  const send = (content: string, how: Plan) => {
    plan(how);
    const input = { threadId: thread.id, content, providerId: 'antigravity_cli' as const };
    return ends(() => manager.sendMessage({ ...input, captureIds: [] }));
  };
  const retry = (how: Plan) => {
    plan(how);
    return ends(() =>
      manager.retryTurn({ threadId: thread.id, providerId: 'antigravity_cli', model: null }),
    );
  };
  const asked = () =>
    existsSync(logPath)
      ? readFileSync(logPath, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as { names: boolean; prompt: unknown })
      : [];
  const said = () => db.listMessages(thread.id).map((m) => [m.role, m.content, m.stopReason]);
  const title = () => db.getThread(thread.id)!.title;
  return { dir, db, manager, agy, project, plan, send, retry, asked, said, title };
}

const written = (events: ProviderEvent[]) =>
  events.map((event) => (event.kind === 'text.delta' ? event.delta : '')).join('');

describe('a limit of Antigravity, which it tells as if the tutor said it', () => {
  it('is an error with the time, and no reply', async () => {
    const t = setup();
    const before = Date.now();
    const events = await t.send('What is a kernel?', { reply: [NOTICE] });

    const last = events.at(-1)!;
    expect(last).toMatchObject({
      kind: 'turn.error',
      code: 'quota_exceeded',
      notice: { code: 'turn_quota_exceeded', params: { provider: 'Gemini' } },
    });
    const resetsAt = last.kind === 'turn.error' && last.notice?.params['resetsAt'];
    const wait = Date.parse(String(resetsAt)) - before;
    expect(wait).toBeGreaterThanOrEqual(526_000);
    expect(wait).toBeLessThanOrEqual(526_000 + (Date.now() - before));
    expect(events.filter(({ kind }) => kind === 'turn.error')).toHaveLength(1);
    expect(events.some(({ kind }) => kind === 'turn.completed')).toBe(false);
    // Not for a moment either.
    expect(written(events)).toBe('');
    expect(t.said()).toEqual([['user', 'What is a kernel?', null]]);
    expect(t.title()).toBe('What is a kernel?');
    // Nor is a title asked for.
    expect(t.asked()).toHaveLength(1);
  });

  it('is in nothing that is sent later, and the message can be sent again', async () => {
    const t = setup();
    await t.send('What is a kernel?', { reply: [NOTICE] });
    await t.retry({ reply: ['What goes to zero.'] });
    await t.send('And an image?', { reply: NOTICE.split(/(?<= )/u) });
    await t.send('Hello?', { reply: ['Hello!'] });
    expect(t.said()).toEqual([
      ['user', 'What is a kernel?', null],
      ['assistant', 'What goes to zero.', 'end_turn'],
      ['user', 'And an image?', null],
      ['user', 'Hello?', null],
      ['assistant', 'Hello!', 'end_turn'],
    ]);
    const prompts = JSON.stringify(t.asked());
    // The history is given again each time here, since a session is always gone.
    expect(prompts).toContain('Tutor: What goes to zero.');
    expect(prompts).not.toMatch(/quota/iu);
    expect(t.title()).toBe('Kernels');
  });

  it('keeps what the tutor wrote before it', async () => {
    const t = setup();
    const events = await t.send('What is a kernel?', {
      reply: ['Let me read ', 'the chapter.', NOTICE],
    });
    expect(written(events)).toBe('Let me read the chapter.');
    expect(events.at(-1)).toMatchObject({ kind: 'turn.error', code: 'quota_exceeded' });
    expect(t.said()).toEqual([
      ['user', 'What is a kernel?', null],
      ['assistant', 'Let me read the chapter.', 'quota_exceeded'],
    ]);
  });

  it('is found when it comes in one piece with the reply, too', async () => {
    const t = setup();
    const events = await t.send('What is a kernel?', { reply: [`Let me read.${NOTICE}`] });
    expect(written(events)).toBe('Let me read.');
    expect(t.said().at(-1)).toEqual(['assistant', 'Let me read.', 'quota_exceeded']);
  });

  it('names no chat, and is an error to whoever asks for a text', async () => {
    const t = setup();
    await t.send('What is a kernel?', { reply: ['What goes to zero.'], title: [NOTICE] });
    await expect.poll(() => t.asked().filter(({ names }) => names).length).toBe(1);
    expect(t.title()).toBe('What is a kernel?');
    t.plan({ reply: [NOTICE] });
    await expect(
      t.manager.runTextGeneration({
        projectId: t.project.id,
        providerId: 'antigravity_cli',
        systemPrompt: 'Grade this.',
        prompt: 'An answer',
      }),
    ).rejects.toMatchObject({
      notice: { code: 'turn_quota_exceeded', params: { resetsAt: expect.any(String) } },
    });
  });

  it('is not what a helper found in the pages', async () => {
    const t = setup();
    const { id: resourceId } = t.db.insertResource({
      projectId: t.project.id,
      title: 'Algebra.pdf',
      sha256: 'sha_quota',
      filePath: join(t.dir, 'algebra.pdf'),
      captureProfile: 'vision_first',
      pageCount: 4,
      toc: [],
    });
    t.plan({ reply: ['The pages are about', NOTICE] });
    const helpers = new ReadingHelpers({
      db: t.db,
      adapter: new AgyAcpProviderAdapter(t.agy),
      toolExecutor: { releaseTurnBudget: () => undefined } as never,
      chat: { projectId: t.project.id, threadId: 'chat' },
      tokenFamily: () => 'gemini',
      workspaceDir: t.dir,
      protectedDataDir: t.dir,
    });
    await expect(
      helpers.run({ job: 'Sum it up.', parts: [{ resourceId, pageNum: 1, toPage: 4 }] }),
    ).rejects.toThrow(/did not finish: Individual quota reached/u);
  });

  it('is told apart from an answer that speaks of limits', async () => {
    const t = setup();
    const answer =
      'A **quota** is a limit on imports.\n\n⚠ Individual quota reached means that your own plan is used up, and HTTP 429 is a rate limit.';
    const words = answer.split(/(?<= )/u);
    const events = await t.send('What is a quota?', { reply: words });
    expect(events.at(-1)?.kind).toBe('turn.completed');
    expect(written(events)).toBe(answer);
    expect(t.said().at(-1)).toEqual(['assistant', answer, 'end_turn']);

    const limited = await t.send('Say that again.', { reply: [...words, NOTICE] });
    expect(written(limited)).toBe(answer);
    expect(t.said().at(-1)).toEqual(['assistant', answer, 'quota_exceeded']);
  });
});
