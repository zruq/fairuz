import { mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIDE_CHAT_TITLE } from '@fairuz/contracts';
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

function setup(dirs: string[]) {
  const dir = createSafeTestDir('side-chat-');
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  const project = db.createProject({ name: 'Side chats' });
  const newThread = (title: string, sideChat?: Parameters<typeof db.createThread>[0]['sideChat']) =>
    db.createThread({
      projectId: project.id,
      scope: 'project',
      title,
      resourceId: null,
      pageNum: null,
      pinned: false,
      ...(sideChat ? { sideChat } : {}),
    });

  const requests: ProviderTurnRequest[] = [];
  let replyCount = 0;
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
      replyCount += 1;
      const finalText = req.turnId.startsWith('tg_') ? 'Why kernels matter' : `Reply ${replyCount}`;
      return Promise.resolve({
        turnId: req.turnId,
        done: Promise.resolve({ finalText, stopReason: 'end_turn' }),
        cancel: () => Promise.resolve(),
      });
    },
  };

  const waiters: Array<() => void> = [];
  const manager = new ProviderManager({
    db,
    paths,
    coalesceMs: 0,
    adapterOverrides: { antigravity_cli: adapter },
    emitProviderEvent: () => undefined,
    emitMessageSaved: (_threadId, message) => {
      if (message.role === 'assistant') for (const wake of waiters.splice(0)) wake();
    },
    emitThreadUpdated: () => undefined,
  });
  const send = async (threadId: string, content: string) => {
    const reply = new Promise<void>((wake) => waiters.push(wake));
    await manager.sendMessage({ threadId, content, providerId: 'antigravity_cli', captureIds: [] });
    await reply;
    // A chat gets its name after the first one.
    await expect.poll(() => manager.isBusy()).toBe(false);
  };
  const chatTurns = () => requests.filter((r) => !r.turnId.startsWith('tg_'));
  return { db, newThread, send, chatTurns, requests };
}

describe('Side chats', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) removeTestDir(dir);
  });

  it('starts from the parent chat up to the reply, with the passage asked about', async () => {
    const t = setup(dirs);
    const main = t.newThread('Kernels');
    await t.send(main.id, 'What is a kernel?');
    await t.send(main.id, 'And an image?');
    const [, firstReply] = t.db.listMessages(main.id);
    expect(firstReply?.role).toBe('assistant');

    const side = t.newThread(SIDE_CHAT_TITLE, {
      parentThreadId: main.id,
      parentMessageId: firstReply!.id,
      quote: 'the kernel is $\\ker f$',
    });
    await t.send(side.id, 'Why is this a subgroup?');

    const sideTurn = t.chatTurns().at(-1)!;
    // The parent chat up to the reply it branched from, not the later question.
    expect(sideTurn.history.map((m) => m.content)).toEqual(['What is a kernel?', 'Reply 1']);
    expect(sideTurn.sessionId).toBeNull();
    expect(sideTurn.prompt).toContain('[Side chat:');
    expect(sideTurn.prompt).toContain('> the kernel is $\\ker f$');
    expect(sideTurn.prompt).toMatch(/Why is this a subgroup\?$/);

    // A fresh session later still carries the passage, on the side chat's first message.
    t.db.updateThread(side.id, { providerSessionId: null, providerId: null });
    await t.send(side.id, 'Thanks');
    const later = t.chatTurns().at(-1)!;
    expect(later.history[0]?.content).toBe('What is a kernel?');
    expect(later.history[2]?.content).toContain('> the kernel is $\\ker f$');
    expect(later.history[2]?.content).toContain('Why is this a subgroup?');
    expect(later.prompt).not.toContain('[Side chat:');

    // Named after its first reply like any new chat.
    expect(t.db.getThread(side.id)?.title).toBe('Why kernels matter');
    // The parent chat is untouched.
    expect(t.db.listMessages(main.id)).toHaveLength(4);
  });

  it('drops side chats never written in, and keeps the rest', async () => {
    const t = setup(dirs);
    const main = t.newThread('Main');
    await t.send(main.id, 'Hi');
    const reply = t.db.listMessages(main.id)[1]!;
    const origin = { parentThreadId: main.id, parentMessageId: reply.id, quote: null };
    const empty = t.newThread(SIDE_CHAT_TITLE, origin);
    const used = t.newThread(SIDE_CHAT_TITLE, origin);
    await t.send(used.id, 'More please');

    expect(t.db.getThread(empty.id)?.messageCount).toBe(0);
    expect(t.db.getThread(used.id)?.messageCount).toBe(2);
    expect(t.db.deleteEmptySideChats(new Date(Date.now() + 1000).toISOString())).toBe(1);
    expect(t.db.getThread(empty.id)).toBeNull();
    expect(t.db.getThread(used.id)).not.toBeNull();
    expect(t.db.getThread(main.id)).not.toBeNull();

    // Deleting the parent keeps the side chat, unlinked.
    t.db.deleteThread(main.id);
    expect(t.db.getThread(used.id)?.parentThreadId).toBeNull();
  });
});
