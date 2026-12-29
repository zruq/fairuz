import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProviderEvent, ProviderModelOption } from '@fairuz/contracts';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { FairuzMcpServer } from './mcp/mcp-server.ts';
import {
  HELPER_TOOLS,
  linkHelperPages,
  longestAnswer,
  pageRanges,
} from './providers/reading-helpers.ts';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { textPdf } from './test-pdf.ts';
import type { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { callStudyTool, type ListedStudyTool, listStudyTools } from './testing/stand-in.ts';

const MODELS: ProviderModelOption[] = [
  { id: 'big', label: 'Big 5', description: 'For hard work' },
  { id: 'small', label: 'Small 5', description: 'Fast and light' },
  { id: 'old', label: 'Old 4', isLegacy: true },
];
type Turn = (
  request: ProviderTurnRequest,
  cancelled: Promise<void>,
  tell: (event: ProviderEvent) => void,
) => Promise<string>;

/** A provider whose chat turns and helper turns do what a test says. */
function scriptedAdapter(chat: Turn, helper: Turn, requests: ProviderTurnRequest[]) {
  const adapter: ProviderAdapter = {
    id: 'opencode',
    displayName: 'Scripted',
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: false,
      mcp: true,
      modelSelection: true,
      permissionModes: ['app_tools_only'],
    },
    probe: () =>
      Promise.resolve({
        providerId: 'opencode',
        available: true,
        version: 'test',
        authStatus: 'ready',
        warnings: [],
      }),
    listModels: () =>
      Promise.resolve({
        providerId: 'opencode',
        models: MODELS,
        defaultModelId: 'big',
        supportsCustomModel: false,
      }),
    startTurn: (request, { onEvent }) => {
      requests.push(request);
      let cancel = () => {};
      const cancelled = new Promise<void>((resolve) => (cancel = resolve));
      const run = request.lane === 'helper' ? helper : chat;
      const done = run(request, cancelled, onEvent).then((finalText) => ({
        finalText,
        stopReason: 'end_turn',
      }));
      return Promise.resolve({
        turnId: request.turnId,
        done,
        cancel: () => {
          cancel();
          return Promise.resolve();
        },
      });
    },
  };
  return adapter;
}

interface HelpersOutput {
  error?: string;
  model?: string;
  pagesRead?: number;
  parts?: Array<{ answer?: string; note?: string; error?: string; pagesRead: number }>;
}

const dirs: string[] = [];
const servers: RunningFairuzServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function setup(
  chat: (request: ProviderTurnRequest) => Promise<string>,
  helper: Turn,
  more: Partial<ProviderAdapter> = {},
) {
  const base = join(process.cwd(), '.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'helpers-'));
  dirs.push(dir);
  const requests: ProviderTurnRequest[] = [];
  const server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
    coalesceMs: 0,
    adapterOverrides: { opencode: { ...scriptedAdapter(chat, helper, requests), ...more } },
  });
  servers.push(server);
  const { id: projectId } = server.db.createProject({ name: 'Course' });
  const addPdf = async (title: string, pages: number, blank: number[] = []) => {
    const sourcePath = join(dir, `${title}.pdf`);
    const lines = Array.from({ length: pages }, (_, i) =>
      Array.from({ length: blank.includes(i + 1) ? 0 : 30 }, (_line, l) =>
        `${title} page ${i + 1} line ${l}`.padEnd(70, 'x'),
      ),
    );
    writeFileSync(sourcePath, textPdf(lines));
    return server.library.importResource({ projectId, sourcePath, title });
  };
  const thread = server.db.createThread({
    projectId,
    scope: 'project',
    title: 'Chosen title',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });
  const send = () =>
    server.providers.sendMessage({
      threadId: thread.id,
      content: 'Make a revision sheet of everything.',
      providerId: 'opencode',
      model: 'big',
      captureIds: [],
    });
  const reply = async () => {
    await expect.poll(() => server.db.listMessages(thread.id).length, { timeout: 5000 }).toBe(2);
    return server.db.listMessages(thread.id)[1]!;
  };
  return { server, requests, addPdf, thread, send, reply };
}

/** Reads its whole part, then cites one page it read and one it did not. */
const readAll: Turn = async (request) => {
  const [, from, to, resourceId] = /PDF pages (\d+) to (\d+) .*resourceId (\w+)/.exec(
    request.prompt,
  )!;
  let next: number | undefined = Number(from);
  while (next !== undefined) {
    const { output } = await callStudyTool(request, 'read_pdf_page', {
      resourceId,
      pageNum: next,
      toPage: Number(to),
    });
    next = (output as { nextPage?: number }).nextPage;
  }
  return `Closure holds [p. ${from}]. Wrong page [p. 99].`;
};

describe('reading helpers', () => {
  it('reads more than the chat may, without filling the chat', async () => {
    let output: HelpersOutput = {};
    const parts: Array<{ resourceId: string; pageNum: number; toPage: number }> = [];
    const t = await setup(async (request) => {
      const result = await callStudyTool(request, 'read_with_helpers', {
        job: 'List every result.',
        parts,
        model: 'small',
      });
      output = result.output as HelpersOutput;
      return 'Here it is.';
    }, readAll);
    const pdfs = await Promise.all(['A', 'B', 'C'].map((title) => t.addPdf(title, 40)));
    parts.push(...pdfs.map((pdf) => ({ resourceId: pdf.id, pageNum: 1, toPage: 40 })));
    await t.send();
    const reply = await t.reply();

    expect(output).toMatchObject({ model: 'Small 5', pagesRead: 120 });
    expect(output.parts?.[0]?.answer).toBe(
      `Closure holds [p. 1](fairuz-resource:${pdfs[0]!.id}#page=1). Wrong page [p. 99, not confirmed].`,
    );
    expect(output.parts?.[0]?.note).toContain('not confirmed');
    // One line for the learner, with the model.
    expect(reply.steps).toHaveLength(1);
    expect(reply.steps[0]).toMatchObject({
      toolName: 'read_with_helpers',
      helpers: { pages: 120, model: 'Small 5' },
    });

    // Whole PDFs, and nothing of it counts for what the chat itself may still read.
    const { reading } = t.server.providers['toolExecutor' as never] as {
      reading: { left: (scope: object, pdf?: object) => { thisChat: { asText: number } } };
    };
    const scope = { projectId: t.thread.projectId, threadId: t.thread.id, earlierTurnIds: [] };
    expect(reading.left(scope).thisChat.asText).toBeGreaterThan(80);
    expect(reading.left(scope, pdfs[0]).thisChat.asText).toBeGreaterThan(80);
  });

  it('gives a helper only the tools that read, and nothing of the chat', async () => {
    const refused: unknown[] = [];
    const parts: object[] = [];
    let offered: ListedStudyTool | undefined;
    const t = await setup(
      async (request) => {
        offered = (await listStudyTools(request)).find(({ name }) => name === 'read_with_helpers');
        await callStudyTool(request, 'read_with_helpers', { job: 'List.', parts, model: 'same' });
        return 'Done.';
      },
      async (request) => {
        for (const tool of ['save_quiz', 'ask_learner', 'open_item', 'read_with_helpers']) {
          const { output, isError } = await callStudyTool(request, tool, {});
          refused.push([isError, (output as { error: string }).error]);
        }
        return 'Read it.';
      },
    );
    const pdf = await t.addPdf('A', 3);
    parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 3 });
    await t.send();
    await t.reply();

    const [, helper] = t.requests;
    expect(helper).toMatchObject({ lane: 'helper', sessionId: null, history: [], model: 'big' });
    expect(helper?.webSearch).toBeUndefined();
    expect(helper?.prompt).not.toContain('revision sheet');
    expect([...helper!.mcpServer!.tools].sort()).toEqual([...HELPER_TOOLS].sort());
    expect(refused).toEqual(
      ['save_quiz', 'ask_learner', 'open_item', 'read_with_helpers'].map((tool) => [
        true,
        `Tool not available here: ${tool}`,
      ]),
    );
    // The tutor chooses from today's list, without the old models.
    expect(offered?.description).toContain('small (Small 5): Fast and light');
    expect(offered?.description).toContain('This chat runs on big');
    expect(offered?.description).not.toContain('Old 4');
  });

  it('shows a search that a helper made all the same, since some apps do not ask', async () => {
    const parts: object[] = [];
    const t = await setup(
      async (request) => {
        await callStudyTool(request, 'read_with_helpers', { job: 'List.', parts, model: 'same' });
        return 'Done.';
      },
      (request, _cancelled, tell) => {
        const of = (callId: string) => ({
          sessionId: 'helper',
          turnId: request.turnId,
          sequence: 0,
          timestamp: new Date().toISOString(),
          callId,
        });
        const input = { query: 'moons of Vrill' };
        tell({ kind: 'tool.call', ...of('w1'), toolName: 'web_search', input });
        tell({ kind: 'tool.call', ...of('r1'), toolName: 'read_pdf_page', input: {} });
        tell({ kind: 'tool.result', ...of('w1'), output: { pages: [] }, isError: false });
        return Promise.resolve('Read it.');
      },
    );
    const pdf = await t.addPdf('A', 3);
    parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 3 });
    await t.send();
    const { steps } = await t.reply();
    expect(steps?.map(({ toolName }) => toolName).sort()).toEqual([
      'read_with_helpers',
      'web_search',
    ]);
    expect(steps).toContainEqual(
      expect.objectContaining({ toolName: 'web_search', input: { query: 'moons of Vrill' } }),
    );
  });

  it('gives pages to no other service than the one of the chat', async () => {
    let offered: string | undefined;
    let refused: string | undefined;
    const parts: object[] = [];
    const t = await setup(
      async (request) => {
        offered = (await listStudyTools(request)).find(
          (tool) => tool.name === 'read_with_helpers',
        )?.description;
        const job = { job: 'List.', parts, model: 'small' };
        const { output } = await callStudyTool(request, 'read_with_helpers', job);
        refused = (output as HelpersOutput).error;
        return 'Done.';
      },
      readAll,
      { serviceOf: (model) => (model === 'small' ? 'cloud' : 'here') },
    );
    const pdf = await t.addPdf('A', 3);
    parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 3 });
    await t.send();
    await t.reply();
    expect(offered).toContain('big (Big 5)');
    expect(offered).not.toContain('Small 5');
    expect(refused).toContain('No such model: small');
    expect(t.requests).toHaveLength(1);
  });

  it('refuses an unknown model, more helpers than allowed, and says when all of them failed', async () => {
    const errors: Array<string | undefined> = [];
    const parts: object[] = [];
    const t = await setup(
      async (request) => {
        const ask = async (input: object) => {
          const { output } = await callStudyTool(request, 'read_with_helpers', {
            job: 'List.',
            ...input,
          });
          errors.push((output as HelpersOutput).error);
        };
        await ask({ parts, model: 'huge' });
        for (const length of [20, 20, 15, 8]) {
          await ask({ parts: Array.from({ length }, () => parts[0]) });
        }
        return 'Done.';
      },
      () => Promise.reject(new Error('usage limit reached')),
    );
    const pdf = await t.addPdf('A', 3);
    parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 3 });
    await t.send();
    await t.reply();
    expect(errors[0]).toContain('Choose one of big, small, or "same"');
    expect(errors[1]).toContain('usage limit reached');
    expect(errors[4]).toContain('5 are left');
    expect(t.requests.filter((request) => request.lane === 'helper')).toHaveLength(55);
  });

  it('names the pages a helper left out, but not those with nothing on them', async () => {
    let output: HelpersOutput = {};
    const parts: object[] = [];
    const t = await setup(
      async (request) => {
        const job = { job: 'List.', parts };
        output = (await callStudyTool(request, 'read_with_helpers', job)).output as HelpersOutput;
        return 'Done.';
      },
      async (request) => {
        const [, from, resourceId] = /PDF pages (\d+) to .*resourceId (\w+)/.exec(request.prompt)!;
        const pages = { resourceId, pageNum: Number(from), toPage: Number(from) + 2 };
        await callStudyTool(request, 'read_pdf_page', pages);
        return 'Read it.';
      },
    );
    const pdf = await t.addPdf('A', 9, [2, 7]);
    parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 3 });
    parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 9 });
    await t.send();
    await t.reply();
    expect(output.parts?.[0]).toMatchObject({ answer: 'Read it.', pagesRead: 2 });
    expect(output.parts?.[0]?.note).toBeUndefined();
    expect(output.parts?.[1]?.note).toContain('It did not read PDF pages 4–6, 8–9;');
  });

  it('stops one that keeps failing in the same way, and says where', async () => {
    let output: HelpersOutput = {};
    let calls = 0;
    const parts: object[] = [];
    // A model takes seconds to try again, and only so does it count as another try.
    let clock = 0;
    onTestFinished(() => void vi.restoreAllMocks());
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 5_000));
    const t = await setup(
      async (request) => {
        const job = { job: 'List.', parts };
        output = (await callStudyTool(request, 'read_with_helpers', job)).output as HelpersOutput;
        return 'Done.';
      },
      async (request, cancelled) => {
        let isOver = false;
        void cancelled.then(() => (isOver = true));
        while (!isOver) {
          calls++;
          await callStudyTool(request, 'read_pdf_page', { resourceId: 'gone', pageNum: 1 });
        }
        return '';
      },
    );
    const pdf = await t.addPdf('A', 3);
    parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 3 });
    await t.send();
    await t.reply();
    expect(output.error).toContain('read_pdf_page kept failing');
    expect(calls).toBeLessThan(10);
  });

  it('hands back what is ready in time for an app that does not wait long', async () => {
    let output: HelpersOutput = {};
    let described = '';
    const parts: object[] = [];
    // The clock goes on only while the helpers read.
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    const t = await setup(
      async (request) => {
        const tool = (await listStudyTools(request)).find((one) => one.name.includes('helpers'))!;
        described = tool.description;
        const job = { job: 'List.', parts };
        output = (await callStudyTool(request, 'read_with_helpers', job)).output as HelpersOutput;
        return 'Done.';
      },
      async () => {
        const done = Date.now() + 400;
        // The four of them are at it at once.
        await new Promise((resolve) => setImmediate(resolve));
        vi.setSystemTime(done);
        return 'Read it.';
      },
      // Half a minute of it goes to sending the answers.
      { toolTimeoutMs: 30_600 },
    );
    const pdf = await t.addPdf('A', 3);
    for (let i = 0; i < 6; i++) parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 3 });
    await t.send();
    await t.reply();
    expect(described).toContain('at most 8 parts');
    const [first, , , , fifth, last] = output.parts!;
    expect(first?.answer).toBe('Read it.');
    // Four at once took too long for two more, which were not begun, so nobody pays for them.
    for (const part of [fifth, last]) {
      expect(part).toMatchObject({ error: expect.stringContaining('in another call') as string });
    }
    expect(t.requests.filter((request) => request.lane === 'helper')).toHaveLength(4);
  });

  it('stops with the reply', async () => {
    let started = 0;
    let stopped = 0;
    const parts: object[] = [];
    const t = await setup(
      async (request) => {
        await callStudyTool(request, 'read_with_helpers', { job: 'List.', parts });
        return 'Stopped.';
      },
      async (_request, cancelled) => {
        started++;
        await cancelled;
        stopped++;
        return '';
      },
    );
    const pdf = await t.addPdf('A', 3);
    for (let i = 0; i < 6; i++) parts.push({ resourceId: pdf.id, pageNum: 1, toPage: 3 });
    const { turnId } = await t.send();
    await expect.poll(() => started).toBe(4);
    await t.server.providers.cancelTurn(t.thread.id, turnId);
    await expect.poll(() => stopped).toBe(4);
    // The next message goes through, and the two that were waiting never start.
    await t.send();
    expect(started).toBe(4);
  });

  it('is not offered in a project without PDFs', async () => {
    const t = await setup(() => Promise.resolve('Hi.'), readAll);
    await t.send();
    await t.reply();
    expect(t.requests[0]!.mcpServer!.tools).not.toContain('read_with_helpers');
  });
});

describe('a tool that takes long', () => {
  async function call(accept: string, run: (signal?: AbortSignal) => Promise<unknown>) {
    const t = await setup(() => Promise.resolve('Hi.'), readAll);
    const executor = t.server.providers['toolExecutor' as never] as FairuzToolExecutor;
    const mcp = new FairuzMcpServer(executor, 20);
    const url = await mcp.start();
    const grant = mcp.registerSession({
      projectId: t.thread.projectId,
      helpers: {
        describeModels: () => Promise.resolve(null),
        run: (_input, signal) => run(signal),
      },
    });
    const leave = new AbortController();
    const response = fetch(url, {
      method: 'POST',
      signal: leave.signal,
      headers: {
        accept,
        authorization: `Bearer ${grant.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'read_with_helpers',
          arguments: {
            job: 'List.',
            parts: [{ resourceId: 'r', pageNum: 1, toPage: 2 }],
            model: 'same',
          },
        },
      }),
    });
    return { response, leave, close: () => mcp.close() };
  }
  const afterAWhile = () =>
    new Promise((resolve) => setTimeout(() => resolve({ word: 'banana' }), 90));

  it('shows a CLI that the answer is still coming, or waits when it cannot take that', async () => {
    const slow = await call('application/json, text/event-stream', afterAWhile);
    const response = await slow.response;
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const text = await response.text();
    expect(text).toMatch(/^: still working/);
    const data = /^data: (.*)$/m.exec(text)![1]!;
    expect(JSON.parse(data)).toMatchObject({ id: 1, result: { isError: false } });
    expect(data).toContain('banana');
    await slow.close();

    const plain = await call('application/json', afterAWhile);
    expect((await plain.response).headers.get('content-type')).toContain('application/json');
    await plain.close();
  });

  it('is told when the CLI has gone, so that helpers do not go on for nothing', async () => {
    let gone = false;
    const { response, leave, close } = await call(
      'application/json, text/event-stream',
      (signal) =>
        new Promise((resolve) => {
          signal?.addEventListener('abort', () => {
            gone = true;
            resolve({});
          });
        }),
    );
    await (await response).body?.cancel();
    leave.abort();
    await expect.poll(() => gone).toBe(true);
    await close();
  });
});

describe('page links of a helper', () => {
  it('links only pages it read, with the number printed on them', () => {
    const labels = ['i', 'ii', '1', '2', '3'];
    const link = (text: string) =>
      linkHelperPages(text, { id: 'res_1', labels }, new Set([1, 3, 4]));
    expect(link('A [p. 3]. B [pp. 3–4]. C [p. 1].')).toEqual({
      text: 'A [p. 1](fairuz-resource:res_1#page=3). B [p. 1](fairuz-resource:res_1#page=3)–[p. 2](fairuz-resource:res_1#page=4). C [p. i](fairuz-resource:res_1#page=1).',
      unconfirmed: 0,
    });
    // The tutor may have asked for its own way of writing them. A page the book itself names stays.
    expect(link('E — PDF p. 4, see p. 3 of the book').text).toBe(
      'E — [p. 2](fairuz-resource:res_1#page=4), see p. 3 of the book',
    );
    // The words it rests on go along, for the tutor to use in its own link.
    expect(link('F [p. 3 "A list is"]. G [pp. 3–4, “A set”]. H [p. 5 "no"].')).toEqual({
      text: 'F [p. 1](fairuz-resource:res_1#page=3 "A list is"). G [p. 1](fairuz-resource:res_1#page=3 "A set")–[p. 2](fairuz-resource:res_1#page=4). H [p. 5, not confirmed: “no”].',
      unconfirmed: 1,
    });
    expect(
      link('I [p. 3 “the [so-called] "a", b”, p. 4 «c»] and [p. 3 — "d", and p. 9 "e"].'),
    ).toEqual({
      text: 'I [p. 1](fairuz-resource:res_1#page=3 "the [so-called] \\"a\\", b"), [p. 2](fairuz-resource:res_1#page=4 "c") and [p. 1](fairuz-resource:res_1#page=3 "d"), and [p. 9, not confirmed: “e”].',
      unconfirmed: 1,
    });
    // Two lines, no comma between, or commas of another language.
    expect(link('J [p. 3 "A\nlist"], [p. 3 "a" p. 4 "b"], [p. 3 「核」、p. 9 「像」].')).toEqual({
      text: 'J [p. 1](fairuz-resource:res_1#page=3 "A list"), [p. 1](fairuz-resource:res_1#page=3 "a") [p. 2](fairuz-resource:res_1#page=4 "b"), [p. 1](fairuz-resource:res_1#page=3 "核")、[p. 9, not confirmed: “像”].',
      unconfirmed: 1,
    });
    expect(link('L [p. 3 "a" – p. 9 "b"].').unconfirmed).toBe(1);
    // What cannot be read has its page looked at all the same.
    expect(link('K [p. 9 "words".] and [p. 3 "words].')).toEqual({
      text: 'K [[p. 9, not confirmed] "words".] and [[p. 1](fairuz-resource:res_1#page=3) "words].',
      unconfirmed: 1,
    });
    expect(
      link('M [p. 3 "A list is]. A set has none [p. 9 "A set"]. N [p. 3 "w", cf. p. 9 "x"].'),
    ).toEqual({
      text: 'M [[p. 1](fairuz-resource:res_1#page=3) "A list is]. A set has none [p. 9, not confirmed: “A set”]. N [[p. 1](fairuz-resource:res_1#page=3) "w", cf. [p. 9, not confirmed] "x"].',
      unconfirmed: 2,
    });
    // However many there are, and however wrong, it takes no time.
    const started = performance.now();
    for (const more of ['", 1 "', ', 1', ' - 1', ' ', '[p. 1 "', '" and 1 "-"[p. 1 "'])
      link(`[p. 1 "${more.repeat(1000)}`);
    expect(performance.now() - started).toBeLessThan(1500);
    // A link of its own making is replaced, wherever it pointed.
    expect(link('D [p. 5](fairuz-resource:other#page=5).')).toEqual({
      text: 'D [p. 5, not confirmed].',
      unconfirmed: 1,
    });
  });
});

describe('pageRanges', () => {
  it('says runs of pages as ranges', () => {
    expect(pageRanges([3, 4, 5, 9, 11, 12])).toBe('3–5, 9, 11–12');
  });
});

describe('longestAnswer', () => {
  it('cuts nothing when all answers fit, however uneven they are', () => {
    const lengths = [70, 10, 10];
    expect(Math.max(...lengths)).toBeLessThanOrEqual(longestAnswer(lengths, 90));
  });

  it('cuts only the longest, to the room the others leave', () => {
    expect(longestAnswer([10, 80, 60, 20], 100)).toBe(35);
  });
});
