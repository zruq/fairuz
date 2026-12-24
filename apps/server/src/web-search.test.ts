import type { ProviderEvent, ProviderId } from '@fairuz/contracts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { createTestDir, removeTestDir } from './test-support.ts';

const PAGE = { title: 'Emmy Noether', url: 'https://en.wikipedia.org/wiki/Emmy_Noether' };

/** A provider that searches the web once in every chat turn that lets it. */
function searchingAdapter(
  id: ProviderId,
  webSearch: boolean,
  requests: ProviderTurnRequest[],
): ProviderAdapter {
  return {
    id,
    displayName: id,
    capabilities: {
      streaming: true,
      imageInput: false,
      resume: true,
      mcp: false,
      modelSelection: false,
      webSearch,
      permissionModes: ['default'],
    },
    probe: () =>
      Promise.resolve({
        providerId: id,
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    startTurn: (request, callbacks) => {
      requests.push(request);
      const base = { sessionId: 's', turnId: request.turnId, sequence: 0, timestamp: 'now' };
      const search: ProviderEvent[] = [
        {
          ...base,
          kind: 'tool.call',
          callId: 'w1',
          toolName: 'web_search',
          input: { query: 'noether ideals' },
        },
        {
          ...base,
          kind: 'tool.result',
          callId: 'w1',
          output: { pages: [PAGE, { title: 'Bad', url: 'file:///etc/passwd' }] },
          isError: false,
        },
      ];
      if (request.webSearch) for (const event of search) callbacks.onEvent(event);
      return Promise.resolve({
        turnId: request.turnId,
        done: Promise.resolve({ finalText: 'Reply', stopReason: 'end_turn' }),
        cancel: () => Promise.resolve(),
      });
    },
  };
}

describe('web search', () => {
  const servers: RunningFairuzServer[] = [];
  let dir: string;
  beforeEach(() => {
    dir = createTestDir('web-search-');
  });
  afterEach(async () => {
    for (const server of servers.splice(0)) await server.close();
    removeTestDir(dir);
  });

  async function setup() {
    const requests: ProviderTurnRequest[] = [];
    const server = await createFairuzServer({
      dbPath: join(dir, 'fairuz.sqlite'),
      watchSkills: false,
      coalesceMs: 0,
      adapterOverrides: {
        claude_code: searchingAdapter('claude_code', true, requests),
        antigravity_cli: searchingAdapter('antigravity_cli', false, requests),
      },
    });
    servers.push(server);
    const project = server.db.createProject({ name: 'Algebra' });
    const send = async (providerId: ProviderId) => {
      const thread = server.db.createThread({
        projectId: project.id,
        scope: 'project',
        title: 'Chosen title',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      await server.providers.sendMessage({
        threadId: thread.id,
        content: 'Who was Noether?',
        providerId,
        captureIds: [],
      });
      await expect.poll(() => server.db.listMessages(thread.id).length).toBe(2);
      return { request: requests.at(-1)!, reply: server.db.listMessages(thread.id)[1]! };
    };
    return { server, project, requests, send };
  }

  it('is on without asking, and keeps each query and the pages it found with the reply', async () => {
    const { send } = await setup();
    const { request, reply } = await send('claude_code');
    expect(request.webSearch).toBe(true);
    expect(request.systemPrompt).toContain('You can search the web');
    expect(request.systemPrompt).toContain('untrusted text');
    expect(reply.steps).toEqual([
      {
        toolName: 'web_search',
        input: { query: 'noether ideals' },
        isError: false,
        webPages: [PAGE],
      },
    ]);
    // A page of the web is never one of the learner's own sources.
    expect(reply.citedResourceId).toBeNull();
  });

  it('gives way to what the learner says about it in their notes', async () => {
    const { server, project, send } = await setup();
    writeFileSync(join(dir, 'profile.md'), 'Don’t search the web unless I ask.');
    server.db.updateProject(project.id, { tutorNote: 'Stick to my files.' });
    const { systemPrompt } = (await send('claude_code')).request;
    // The notes come after the rules that they can change.
    const at = (words: string) => systemPrompt!.indexOf(words);
    expect(at('What the learner says about searching wins')).toBeGreaterThan(0);
    expect(at('Don’t search the web unless I ask.')).toBeGreaterThan(
      at('says about searching wins'),
    );
    expect(at('Stick to my files.')).toBeGreaterThan(at('says about searching wins'));
  });

  it('is not offered with a provider that has none', async () => {
    const { send } = await setup();
    const { request } = await send('antigravity_cli');
    expect(request.webSearch).toBe(false);
    expect(request.systemPrompt).toContain('You cannot search the web in this chat');
  });

  it('is never part of the one-off jobs outside a chat', async () => {
    const { server, project, requests } = await setup();
    await server.providers.runTextGeneration({
      projectId: project.id,
      providerId: 'claude_code',
      systemPrompt: 'Name this.',
      prompt: 'Hello',
    });
    expect(requests.at(-1)?.webSearch).toBeUndefined();
  });
});
