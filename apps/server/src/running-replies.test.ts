import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ProviderEvent, RpcEventEnvelopeSchema } from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import { WebSocket } from 'ws';
import type { ProviderAdapter } from './providers/types.ts';
import { createFairuzServer } from './server.ts';

it('tells a window that comes in the middle of a reply what was said so far', async () => {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'running-replies-'));
  let say: (event: Partial<ProviderEvent> & Pick<ProviderEvent, 'kind'>) => void = () => {};
  const { promise: done, resolve: finish } = Promise.withResolvers<{
    finalText: string;
    stopReason: string;
  }>();
  const adapter: ProviderAdapter = {
    id: 'opencode',
    displayName: 'Slow',
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: false,
      mcp: false,
      modelSelection: true,
      permissionModes: ['default'],
    },
    probe: () =>
      Promise.resolve({
        providerId: 'opencode',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    startTurn: ({ turnId }, { onEvent }) => {
      let sequence = 0;
      say = (event) =>
        onEvent({
          sessionId: 's',
          turnId,
          sequence: sequence++,
          timestamp: new Date().toISOString(),
          ...event,
        } as ProviderEvent);
      return Promise.resolve({ turnId, done, cancel: () => Promise.resolve() });
    },
  };
  const server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
    coalesceMs: 0,
    adapterOverrides: { opencode: adapter },
  });
  /** What a new window hears of replies, from its first moment on. */
  const listen = async () => {
    const heard: ProviderEvent[] = [];
    const ws = new WebSocket(`${server.wsUrl}?token=${server.sessionToken}`, {
      origin: 'http://127.0.0.1:5173',
    });
    ws.on('message', (data: Buffer) => {
      const { data: envelope } = RpcEventEnvelopeSchema.safeParse(JSON.parse(data.toString()));
      if (envelope?.event.kind === 'provider.event') heard.push(envelope.event.event);
    });
    await new Promise((open) => ws.once('open', open));
    return {
      ws,
      heard,
      /** Until it has heard all that was sent so far, which comes before the answer to a call. */
      caughtUp: () =>
        new Promise<void>((done) => {
          ws.on('message', (data: Buffer) => {
            if ((JSON.parse(data.toString()) as { id?: string }).id === 'ping') done();
          });
          ws.send(JSON.stringify({ id: 'ping', method: 'health.ping', params: {} }));
        }),
      text: () => heard.map((e) => (e.kind === 'text.delta' ? e.delta : '')).join(''),
    };
  };
  try {
    const { db, providers } = server;
    const project = db.createProject({ name: 'Biology' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const sent = { threadId: thread.id, content: 'Hi', providerId: 'opencode' as const };
    await providers.sendMessage({ ...sent, captureIds: [] });
    say({ kind: 'turn.started' });
    for (const delta of ['A leaf ', 'is ']) say({ kind: 'text.delta', delta });
    say({ kind: 'tool.call', callId: 'c1', toolName: 'search_pages', input: {} });
    say({ kind: 'text.delta', delta: 'green' });

    const late = await listen();
    await expect.poll(() => late.text()).toBe('A leaf is green');
    // The text before the tool is one part, however it came.
    expect(late.heard.map(({ kind }) => kind)).toEqual([
      'turn.started',
      'text.delta',
      'tool.call',
      'text.delta',
    ]);
    say({ kind: 'text.delta', delta: '.' });
    await expect.poll(() => late.text()).toBe('A leaf is green.');

    finish({ finalText: 'A leaf is green.', stopReason: 'end_turn' });
    await expect.poll(() => providers.isBusy()).toBe(false);
    const after = await listen();
    await after.caughtUp();
    expect(after.heard).toEqual([]);
    late.ws.close();
    after.ws.close();
  } finally {
    finish({ finalText: '', stopReason: 'end_turn' });
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
