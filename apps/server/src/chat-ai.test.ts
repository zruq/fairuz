import type { AiChoice, ProviderId } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { callRpc } from './test-support.ts';

/** Says what it was asked to run on. */
function adapter(id: ProviderId, requests: ProviderTurnRequest[]): ProviderAdapter {
  return {
    id,
    displayName: id,
    capabilities: {
      streaming: true,
      imageInput: false,
      resume: true,
      mcp: false,
      modelSelection: true,
      permissionModes: ['default'],
    },
    probe: async () => ({
      providerId: id,
      available: true,
      version: 'test',
      authStatus: 'ready',
      warnings: [],
    }),
    startTurn: async (request) => {
      requests.push(request);
      return {
        turnId: request.turnId,
        done: Promise.resolve({ finalText: 'Reply', stopReason: 'end_turn' }),
        cancel: async () => undefined,
      };
    },
  };
}

const opus: AiChoice = { providerId: 'claude_code', model: 'opus', effort: 'high' };
const haiku: AiChoice = { providerId: 'claude_code', model: 'haiku', effort: null };

describe('the AI of a chat', () => {
  let server: RunningFairuzServer;
  let requests: ProviderTurnRequest[];
  let projectId: string;
  beforeEach(async () => {
    requests = [];
    server = await createFairuzServer({
      dbPath: ':memory:',
      watchSkills: false,
      coalesceMs: 0,
      adapterOverrides: {
        claude_code: adapter('claude_code', requests),
        codex_cli: adapter('codex_cli', requests),
      },
    });
    projectId = server.db.createProject({ name: 'Law' }).id;
    server.db.updateAppSettings({
      preferredProviderId: 'claude_code',
      preferredModels: { claude_code: 'opus' },
      preferredEfforts: { claude_code: 'high' },
    });
  });
  afterEach(() => server.close());

  const newChat = (ai?: AiChoice) =>
    server.db.createThread({
      projectId,
      scope: 'project',
      title: 'A title that stays',
      resourceId: null,
      pageNum: null,
      pinned: false,
      ai,
    }).id;
  const aiOf = (threadId: string) => server.db.getThread(threadId)?.ai;
  /** Sends a message and says what it ran on. */
  async function send(threadId: string, how: Partial<AiChoice> & { providerId: ProviderId }) {
    const before = server.db.listMessages(threadId).length;
    await callRpc(server, 'threads.sendMessage', { threadId, content: 'Why?', ...how });
    await expect.poll(() => server.db.listMessages(threadId).length).toBe(before + 2);
    const { model, effort } = requests.findLast((one) => one.threadId === threadId)!;
    return { model, effort };
  }

  it('stays what it began with, whatever Settings say later', async () => {
    const chat = newChat();
    expect(aiOf(chat)).toBeNull();
    expect(await send(chat, { providerId: 'claude_code' })).toEqual({
      model: 'opus',
      effort: 'high',
    });
    expect(aiOf(chat)).toEqual(opus);

    server.db.updateAppSettings({ preferredModels: { claude_code: 'haiku' } });
    expect(await send(chat, { providerId: 'claude_code' })).toEqual({
      model: 'opus',
      effort: 'high',
    });
    // One that begins now has the new one.
    expect(await send(newChat(), { providerId: 'claude_code' })).toEqual({ model: 'haiku' });
  });

  it('is kept with each reply, whatever the chat goes on with', async () => {
    const chat = newChat(opus);
    await send(chat, { providerId: 'claude_code' });
    await callRpc(server, 'threads.update', { threadId: chat, ai: haiku });
    await send(chat, { providerId: 'claude_code' });
    const kept = server.db.db
      .prepare('SELECT role, ai_json FROM messages WHERE thread_id = ? ORDER BY rowid')
      .all(chat)
      .map(({ role, ai_json: ai }) => [role, ai && JSON.parse(String(ai))]);
    expect(kept).toEqual([
      ['user', null],
      ['assistant', opus],
      ['user', null],
      ['assistant', haiku],
    ]);
  });

  it('changes for one chat alone, without moving it up in the list', async () => {
    const [one, other] = [newChat(opus), newChat(opus)];
    const { updatedAt } = server.db.getThread(one)!;
    await callRpc(server, 'threads.update', { threadId: one, ai: haiku });
    expect([aiOf(one), aiOf(other)]).toEqual([haiku, opus]);
    expect(server.db.getThread(one)!.updatedAt).toBe(updatedAt);
    expect(server.db.getAppSettings().preferredModels).toEqual({ claude_code: 'opus' });
    // Not the effort of Settings, which was chosen with another model.
    expect(await send(one, haiku)).toEqual({ model: 'haiku' });
  });

  it('can be what the provider uses by itself, although Settings name a model', async () => {
    const chat = newChat({ providerId: 'claude_code', model: null, effort: null });
    expect(await send(chat, { providerId: 'claude_code' })).toEqual({});
    expect(await send(newChat(opus), { ...opus, model: null, effort: null })).toEqual({});
  });

  it('is kept while another one stands in', async () => {
    const chat = newChat(opus);
    expect(await send(chat, { providerId: 'codex_cli' })).toEqual({});
    expect(aiOf(chat)).toEqual(opus);
  });

  it('goes along to a side chat', async () => {
    const parent = newChat(haiku);
    await send(parent, haiku);
    const reply = server.db.listMessages(parent).at(-1)!;
    const { thread } = (await callRpc(server, 'threads.create', {
      projectId,
      title: 'Side chat',
      sideChat: { parentThreadId: parent, parentMessageId: reply.id },
    })) as { thread: { ai: AiChoice } };
    expect(thread.ai).toEqual(haiku);
  });
});
