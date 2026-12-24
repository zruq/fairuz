import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ProviderEvent, REACTIONS, RpcEventEnvelopeSchema } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { FairuzMcpServer } from './mcp/mcp-server.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { ProviderManager } from './providers/manager.ts';
import type { ProviderAdapter } from './providers/types.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import {
  FAIRUZ_STUDY_TOOLS,
  FairuzToolExecutor,
  type TutorReaction,
} from './tools/tool-handlers.ts';
import { callStudyTool } from './testing/stand-in.ts';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function setup() {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'reaction-tools-'));
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  const reactions: TutorReaction[] = [];
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile: new ProfileService(paths.profilePath),
    onReacted: (reaction) => reactions.push(reaction),
  });
  const project = db.createProject({ name: 'Contract law' });
  const thread = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'Tomorrow',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  cleanups.push(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, paths, executor, reactions, project, thread };
}

describe('show_reaction', () => {
  it('plays once per reply, and only in a chat', async () => {
    const { executor, reactions, project, thread } = setup();
    const scope = { projectId: project.id, threadId: thread.id, turnId: 't1' };
    const react = (reaction: string, where = scope) =>
      executor.execute(where, 'show_reaction', { reaction });

    // A reaction there is none of does not use up the one.
    expect((await react('shrug')).isError).toBe(true);
    expect(await react('nervous')).toMatchObject({ isError: false, output: { shown: true } });
    expect(await react('hug')).toMatchObject({ isError: false, output: { shown: false } });
    expect(reactions).toEqual([{ ...scope, reaction: 'nervous' }]);
    const event = { kind: 'tutor.reacted', ...reactions[0] };
    expect(RpcEventEnvelopeSchema.parse({ type: 'event', event }).event).toEqual(event);

    executor.releaseTurnBudget('t1');
    expect(await react('hug')).toMatchObject({ output: { shown: true } });
    const outside = await executor.execute({ projectId: project.id }, 'show_reaction', {
      reaction: 'hug',
    });
    expect(outside.isError).toBe(true);
  });

  it('says of each reaction when it fits', () => {
    const tool = FAIRUZ_STUDY_TOOLS.find(({ name }) => name === 'show_reaction');
    const { reaction } = tool!.jsonSchema.properties as {
      reaction: { enum: string[]; description: string };
    };
    expect(reaction.enum).toEqual(REACTIONS);
    for (const id of REACTIONS) expect(reaction.description).toContain(`${id}: `);
  });

  it('is no step of the reply, on screen or saved', async () => {
    const { db, paths, executor, reactions, project, thread } = setup();
    const adapter: ProviderAdapter = {
      id: 'opencode',
      displayName: 'Scripted (test)',
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: true,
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
      startTurn: (request, { onEvent }) => {
        const base = { sessionId: 's', turnId: request.turnId, sequence: 0, timestamp: 'now' };
        const calls = [
          // As a CLI names it.
          ['mcp__fairuz__show_reaction', 'show_reaction', { reaction: 'nervous' }],
          ['get_project_context', 'get_project_context', {}],
        ] as const;
        const run = async () => {
          for (const [toolName, name, input] of calls) {
            // It says so before the call, which the server of the tools then tells.
            onEvent({ ...base, kind: 'tool.writing', toolName });
            await callStudyTool(request, name, input);
          }
          return { finalText: 'We leave most of it out.', stopReason: 'end_turn' };
        };
        return Promise.resolve({
          turnId: request.turnId,
          done: run(),
          cancel: () => Promise.resolve(),
        });
      },
    };
    const events: ProviderEvent[] = [];
    const mcpServer = new FairuzMcpServer(executor);
    await mcpServer.start();
    const manager = new ProviderManager({
      db,
      paths,
      coalesceMs: 0,
      toolExecutor: executor,
      mcpServer,
      adapterOverrides: { opencode: adapter },
      emitProviderEvent: (_threadId, event) => events.push(event),
      emitMessageSaved: () => {},
    });
    cleanups.unshift(async () => {
      await manager.shutdown();
      await mcpServer.close();
    });

    await manager.sendMessage({
      threadId: thread.id,
      content: 'My exam is tomorrow and I have read nothing.',
      providerId: 'opencode',
      captureIds: [],
    });
    await expect.poll(() => db.listMessages(thread.id).length).toBe(2);
    const reply = db.listMessages(thread.id).at(-1);
    expect(reactions).toEqual([
      { projectId: project.id, threadId: thread.id, turnId: reply?.turnId, reaction: 'nervous' },
    ]);
    expect(reply?.steps.map(({ toolName }) => toolName)).toEqual(['get_project_context']);
    const shown = events.filter(({ kind }) => kind === 'tool.call' || kind === 'tool.result');
    expect(shown.map((event) => ('toolName' in event ? event.toolName : event.kind))).toEqual([
      'get_project_context',
      'tool.result',
    ]);
  });
});
