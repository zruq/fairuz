import { mkdirSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { ProviderManager } from './providers/manager.ts';
import type { ProviderAdapter } from './providers/types.ts';
import { closedAfterTest, removeTestDir } from './test-support.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

/** A PDF id to read, or a search with hits in these PDFs (`null`: the search failed). */
type Step = string | { hits: string[] | null };

/** A chat whose tutor takes the given steps, then replies. */
function setup() {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'cited-pdf-'));
  dirs.push(dir);
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = closedAfterTest(new FairuzDatabase(paths.dbPath));
  let steps: Step[] = [];
  const adapter: ProviderAdapter = {
    id: 'antigravity_cli',
    displayName: 'Scripted CLI (test)',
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
        providerId: 'antigravity_cli',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    startTurn: (req, callbacks) => {
      steps.forEach((step, i) => {
        const base = {
          sessionId: 's',
          turnId: req.turnId,
          sequence: i,
          timestamp: new Date().toISOString(),
          callId: `c${i}`,
        };
        const search = typeof step === 'string' ? null : step;
        callbacks.onEvent({
          kind: 'tool.call',
          ...base,
          toolName: `mcp__fairuz__${search ? 'search_pages' : 'read_pdf_page'}`,
          input: search ? { query: 'cosets' } : { resourceId: step, pageNum: 5 },
        });
        if (!search) return;
        callbacks.onEvent({
          kind: 'tool.result',
          ...base,
          output: search.hits
            ? { hits: search.hits.map((resourceId) => ({ resourceId, pageNum: 42 })) }
            : { error: 'failed' },
          isError: search.hits === null,
        });
      });
      return Promise.resolve({
        turnId: req.turnId,
        done: Promise.resolve({ finalText: 'See [p. 5].', stopReason: 'end_turn' }),
        cancel: () => Promise.resolve(),
      });
    },
  };
  const manager = new ProviderManager({
    db,
    paths,
    coalesceMs: 0,
    adapterOverrides: { antigravity_cli: adapter },
    emitProviderEvent: () => undefined,
    emitMessageSaved: () => undefined,
  });
  const project = db.createProject({ name: 'Algebra' });
  const addPdf = (title: string, projectId = project.id) =>
    db.insertResource({
      projectId,
      title,
      sha256: `sha-${title}`,
      filePath: `/nowhere/${title}.pdf`,
      captureProfile: 'text_first',
      pageCount: 300,
      toc: [],
    }).id;
  const newChat = (sideChat?: { parentThreadId: string; parentMessageId: string }) =>
    db.createThread({
      projectId: project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
      ...(sideChat ? { sideChat: { ...sideChat, quote: '' } } : {}),
    }).id;
  /** Asks with `open` on screen; returns the saved question and reply. */
  const ask = async (threadId: string, open: string | null, stepsNow: Step[] = []) => {
    steps = stepsNow;
    await manager.sendMessage({
      threadId,
      content: 'Where is it?',
      providerId: 'antigravity_cli',
      captureIds: [],
      ...(open ? { activeView: { kind: 'pdf', resourceId: open, pageNum: 1 } } : {}),
    });
    await expect.poll(() => db.listMessages(threadId).at(-1)?.role).toBe('assistant');
    const [question, reply] = db.listMessages(threadId).slice(-2);
    // Let the finished turn go, or the next question is refused.
    await new Promise((done) => setTimeout(done, 0));
    return { question: question?.citedResourceId, reply: reply?.citedResourceId, id: reply!.id };
  };
  return {
    db,
    addPdf,
    newChat,
    ask,
    createProject: () => db.createProject({ name: 'Other' }).id,
  };
}

it('saves which PDF a reply cites', async () => {
  const { addPdf, newChat, ask, createProject } = setup();
  const artin = addPdf('Artin');
  // With one PDF there is nothing else to mean.
  expect(await ask(newChat(), null)).toMatchObject({ question: artin, reply: artin });

  const lang = addPdf('Lang');
  const foreign = addPdf('Foreign', createProject());
  expect(await ask(newChat(), null)).toMatchObject({ question: null, reply: null });

  const chat = newChat();
  // What the tutor read counts more than what is on screen.
  const first = await ask(chat, lang, [artin, artin]);
  expect(first).toMatchObject({ question: lang, reply: artin });
  // A follow-up that reads nothing stays with that PDF, unless another one was opened since.
  expect(await ask(chat, artin)).toMatchObject({ question: artin, reply: artin });
  expect(await ask(chat, null)).toMatchObject({ reply: artin });
  expect(await ask(chat, lang)).toMatchObject({ question: null, reply: null });
  expect(await ask(newChat(), artin, [artin, lang])).toMatchObject({ reply: null });
  expect(await ask(newChat(), artin, [foreign])).toMatchObject({ reply: artin });

  // A side chat starts from the reply it is about.
  const side = newChat({ parentThreadId: chat, parentMessageId: first.id });
  expect(await ask(side, null)).toMatchObject({ question: artin, reply: artin });
});

it('goes by search hits when the tutor read nothing', async () => {
  const { db, addPdf, newChat, ask, createProject } = setup();
  const [artin, lang] = [addPdf('Artin'), addPdf('Lang')];
  const foreign = addPdf('Foreign', createProject());
  const cited = async (...steps: Step[]) => (await ask(newChat(), artin, steps)).reply;

  expect(await cited({ hits: [lang, lang] })).toBe(lang);
  expect(await cited({ hits: [lang, artin] })).toBeNull();
  expect(await cited({ hits: [lang] }, { hits: [artin] })).toBeNull();
  // Searches that found nothing say nothing; the one on screen is meant.
  expect(await cited({ hits: [] }, { hits: null })).toBe(artin);
  expect(await cited({ hits: [foreign] })).toBe(artin);
  // Reading a page settles it.
  expect(await cited({ hits: [lang, artin] }, lang)).toBe(lang);

  // A search step stays unclickable, and a follow-up to an unclear reply is unclear too.
  const chat = newChat();
  await ask(chat, artin, [{ hits: [lang, artin] }]);
  const [step] = db.listMessages(chat).at(-1)!.steps;
  expect(step).toMatchObject({ toolName: 'search_pages', foundIn: [lang, artin] });
  expect(step?.target).toBeUndefined();
  expect(step?.output).toBeUndefined();
  expect(await ask(chat, artin)).toMatchObject({ question: null, reply: null });
});
