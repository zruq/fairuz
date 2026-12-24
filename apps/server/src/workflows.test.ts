import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { notesWritten, type ThreadMessage } from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { FairuzMcpServer } from './mcp/mcp-server.ts';
import { resolveStoragePaths } from './paths.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { ProviderManager } from './providers/manager.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { createFairuzServer } from './server.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { callStudyTool, standInAdapter } from './testing/stand-in.ts';

function createSafeDir(prefix: string): string {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, prefix));
}

describe('saving from a chat, and old settings', () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it('tracks turn artifactIds on assistant ThreadMessage when a tool saves something', async () => {
    const dir = createSafeDir('chat-artids-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const library = new LibraryService(db, paths, new PdfiumService());
    const profile = new ProfileService(paths.profilePath);
    const tools = new FairuzToolExecutor({ db, paths, library, profile });
    const mcpServer = new FairuzMcpServer(tools);
    await mcpServer.start();

    const project = db.createProject({ name: 'ArtIds Test' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Tool Save Thread',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    let assistantMsg: ThreadMessage | null = null;
    let doneResolve: (() => void) | null = null;
    const donePromise = new Promise<void>((r) => {
      doneResolve = r;
    });

    const providers = new ProviderManager({
      db,
      paths,
      profileService: profile,
      toolExecutor: tools,
      coalesceMs: 0,
      mcpServer,
      adapterOverrides: {
        opencode: standInAdapter(async (request) => {
          if (request.lane !== 'textGeneration') {
            await callStudyTool(request, 'save_quiz', {
              title: 'Saved via Chat',
              items: [{ id: 'q1', kind: 'short_answer', prompt: 'What is a group?' }],
            });
          }
          return 'I saved your quiz.';
        }),
      },
      emitProviderEvent: () => undefined,
      emitMessageSaved: (_tid, msg) => {
        if (msg.role === 'assistant') {
          assistantMsg = msg;
          doneResolve?.();
        }
      },
    });
    try {
      await providers.sendMessage({
        threadId: thread.id,
        content: 'Make me a quiz',
        providerId: 'opencode',
        captureIds: [],
      });
      await donePromise;
      const savedList = db.listArtifacts({ projectId: project.id });
      expect(savedList).toHaveLength(1);
      expect(assistantMsg).not.toBeNull();
      expect(assistantMsg!.artifactIds).toEqual([savedList[0]!.id]);
    } finally {
      await providers.shutdown();
      await mcpServer.close();
      db.close();
    }
  });

  it.each([
    ['ended well', () => ''],
    [
      'broke off',
      () => {
        throw new Error('The model said nothing.');
      },
    ],
  ])(
    'keeps a reply that only wrote a note, with the note under it, when it %s',
    async (_how, end) => {
      const server = await createFairuzServer({
        dbPath: ':memory:',
        watchSkills: false,
        coalesceMs: 0,
        adapterOverrides: {
          opencode: standInAdapter(async (request) => {
            await callStudyTool(request, 'append_to_note', {
              noteTitle: 'Summary of chapter 3',
              markdown: 'Groups act on sets.',
            });
            return end();
          }),
        },
      });
      try {
        const { id: projectId } = server.db.createProject({ name: 'Algebra' });
        const { id: threadId } = server.db.createThread({
          projectId,
          scope: 'project',
          title: 'Chat',
          resourceId: null,
          pageNum: null,
          pinned: false,
        });
        await server.providers.sendMessage({
          threadId,
          content: 'Summarise this chapter',
          providerId: 'opencode',
          captureIds: [],
        });
        await expect.poll(() => server.db.listMessages(threadId).length).toBe(2);
        const [note] = server.db.listNotePages(projectId);
        expect(notesWritten(server.db.listMessages(threadId)[1]!.steps)).toEqual([note!.id]);
        await expect.poll(() => server.providers.isBusy()).toBe(false);
      } finally {
        await server.close();
      }
    },
  );

  it('requires a configured provider, and takes a stored one that it does not know for none', async () => {
    const dir = createSafeDir('legacy-replay-');
    dirs.push(dir);
    const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
    const db = new FairuzDatabase(paths.dbPath);
    const profile = new ProfileService(paths.profilePath);

    const project = db.createProject({ name: 'Gate Test' });
    const thread = db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Test',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });

    const providers = new ProviderManager({
      db,
      paths,
      profileService: profile,
      coalesceMs: 0,
      emitProviderEvent: () => undefined,
      emitMessageSaved: () => undefined,
    });

    try {
      expect(db.getAppSettings()).toEqual({
        preferredProviderId: null,
        preferredModels: {},
        preferredEfforts: {},
        favoriteModels: [],
        theme: 'system',
        locale: 'system',
        spelling: null,
        onboarding: 'new',
        plugins: {},
      });

      // With none named and none in Settings, it says so.
      await expect(
        providers.runTextGeneration({
          projectId: project.id,
          systemPrompt: '',
          prompt: 'Write a summary',
        }),
      ).rejects.toThrow(/No AI provider configured/i);

      // Rows that it does not know are none, and take no other settings along.
      db.db
        .prepare(
          "INSERT INTO app_settings (key, value) VALUES ('preferredProviderId', 'another_ai') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run();
      db.db
        .prepare(
          "INSERT INTO app_settings (key, value) VALUES ('another_setting', 'true') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run();
      db.db
        .prepare(
          `INSERT INTO app_settings (key, value) VALUES ('spelling', '["fr"]') ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        )
        .run();
      db.db
        .prepare(
          "INSERT INTO app_settings (key, value) VALUES ('theme', 'dark') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run();
      db.db
        .prepare(
          "INSERT INTO app_settings (key, value) VALUES ('locale', 'ar') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run();
      expect(db.getAppSettings()).toEqual({
        preferredProviderId: null,
        preferredModels: {},
        preferredEfforts: {},
        favoriteModels: [],
        theme: 'dark',
        locale: 'ar',
        spelling: ['fr'],
        onboarding: 'new',
        plugins: {},
      });

      // An unknown stored locale (e.g. a language whose catalog was removed) falls back to system.
      db.db
        .prepare(
          "INSERT INTO app_settings (key, value) VALUES ('locale', 'de') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run();
      expect(db.getAppSettings().locale).toBe('system');
      expect(db.getAppSettings().theme).toBe('dark');

      // The same for the one a chat goes on with.
      db.db.prepare("UPDATE threads SET provider_id = 'another_ai' WHERE id = ?").run(thread.id);
      expect(db.getThread(thread.id)?.providerId).toBeNull();
    } finally {
      await providers.shutdown();
      db.close();
    }
  });
});
