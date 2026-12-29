import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  aboutFile,
  isUnspoken,
  messageText,
  type Project,
  purposeChangeOf,
  type Resource,
  RpcEventEnvelopeSchema,
  type RpcServerEvent,
  setupProposed,
  standingProposal,
  type Thread,
  type ThreadMessage,
} from '@fairuz/contracts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import WebSocket from 'ws';
import { geminiSchemaProblems } from './providers/gemini-schema.ts';
import { HOW_TO_EXPLAIN } from './providers/how-to-explain.ts';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { PURPOSE_NOT_SAVED, PURPOSE_TAKEN_BACK } from './tools/purpose-tools.ts';
import { textPdf } from './test-pdf.ts';
import { callRpc, createTestDir } from './test-support.ts';
import { callStudyTool, listStudyTools, type ListedStudyTool } from './testing/stand-in.ts';

const PROPOSAL = {
  name: 'Roman roads',
  purpose: 'Write a short essay on Roman roads by May.',
  tutorNote: 'Speak Italian with me.',
  fileTitles: [],
  starts: [
    { message: 'Help me find a question for the essay', leadsTo: '15 minutes, then an outline' },
    { message: 'Read the first chapter with me', leadsTo: '' },
  ],
};

type Step = {
  /** Happens before the provider has taken the message. */
  before?: () => Promise<unknown>;
  /** A function is something that happens meanwhile. It is given when the reply is stopped. */
  calls?: Array<[tool: string, input: unknown] | ((stopped: Promise<void>) => Promise<unknown>)>;
  text?: string;
  fails?: string;
  /** Fails too, but keeps the text it had by then. */
  cutOff?: string;
};

const running: RunningFairuzServer[] = [];
const cleanups: Array<() => void> = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** A server whose tutor plays `script`, one step a reply, with the real tools. */
async function setUp({
  keepsFirstSystemPrompt = false,
  canStart = true,
  hasRecipe = true,
  dir = createTestDir('project-setup-'),
} = {}) {
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const requests: ProviderTurnRequest[] = [];
  /** The tools each of them came with. */
  const offered: ListedStudyTool[][] = [];
  const script: Step[] = [];
  const results: Array<{ output: unknown; isError?: boolean }> = [];
  const adapter: ProviderAdapter = {
    id: 'opencode',
    displayName: 'Scripted',
    keepsFirstSystemPrompt,
    capabilities: {
      streaming: true,
      imageInput: true,
      resume: keepsFirstSystemPrompt,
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
    startTurn: async (request, callbacks) => {
      if (!canStart) throw new Error('spawn failed');
      requests.push(request);
      callbacks.onSessionId?.('sess_1');
      const step = script.shift() ?? { text: 'Done.' };
      await step.before?.();
      let stop = () => {};
      let isStopped = false;
      const stopped = new Promise<void>((done) => {
        stop = () => {
          isStopped = true;
          done();
        };
      });
      const base = { sessionId: 's', turnId: request.turnId, sequence: 0, timestamp: 'now' };
      const run = async () => {
        if (request.mcpServer) offered.push(await listStudyTools(request));
        for (const call of step.calls ?? []) {
          if (typeof call === 'function') {
            await call(stopped);
            continue;
          }
          const [toolName, input] = call;
          results.push(await callStudyTool(request, toolName, input));
        }
        if (step.fails) throw new Error(step.fails);
        const finalText = step.text ?? '';
        const code = isStopped ? 'cancelled' : 'quota_exceeded';
        if (!isStopped && !step.cutOff) return { finalText, stopReason: 'end_turn' };
        callbacks.onEvent({ ...base, kind: 'turn.error', code, message: step.cutOff ?? 'Stopped' });
        return { finalText, stopReason: code };
      };
      return {
        turnId: request.turnId,
        done: run(),
        cancel: () => Promise.resolve(stop()),
      };
    },
  };
  const server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
    ...(hasRecipe ? {} : { skillsDir: dir }),
    coalesceMs: 0,
    adapterOverrides: { opencode: adapter },
  });
  running.push(server);
  const { db, library } = server;

  const events: RpcServerEvent[] = [];
  const ws = new WebSocket(`${server.wsUrl}?token=${server.sessionToken}`);
  cleanups.push(() => ws.close());
  ws.on('message', (data) => {
    const event = RpcEventEnvelopeSchema.safeParse(JSON.parse((data as Buffer).toString('utf8')));
    if (event.success) events.push(event.data.event);
  });
  await new Promise((done) => ws.once('open', done));

  const call = <T>(method: string, params: unknown) => callRpc<T>(server, method, params);
  const project = db.listProjects()[0] ?? db.createProject({ name: 'scan_0012' });
  const addPdf = (
    name: string,
    more: Partial<Parameters<typeof library.importResource>[0]> = {},
  ) => {
    const sourcePath = join(dir, `${name}.pdf`);
    writeFileSync(sourcePath, textPdf([[`About ${name}.`], ['Second page.']]));
    return library.importResource({
      projectId: project.id,
      sourcePath,
      ...more,
    });
  };
  const failed = (times: number) =>
    expect
      .poll(
        () =>
          events.filter((e) => e.kind === 'provider.event' && e.event.kind === 'turn.error').length,
      )
      .toBe(times);
  const lastReply = (threadId: string) =>
    db.listMessages(threadId).findLast((m) => m.role === 'assistant');
  /** Until the window has heard of the last reply too, which is a moment after it is saved. */
  const settled = (threadId: string, replies: number) =>
    expect
      .poll(() => {
        const saved = db.listMessages(threadId).filter((m) => m.role === 'assistant');
        const last = saved.at(-1)?.id;
        const isHeard = events.some(
          (e) => e.kind === 'thread.message_saved' && e.message.id === last,
        );
        return { replies: saved.length, isHeard };
      })
      .toEqual({ replies, isHeard: true });
  /** The tutor's first reply in a new project. */
  const start = async (step: Step, filesToCome: string[] = []) => {
    script.push(step);
    const started = await call<{ thread: Thread; userMessage: ThreadMessage }>(
      'projects.startSetup',
      { projectId: project.id, providerId: 'opencode', filesToCome },
    );
    if (!step.fails) await settled(started.thread.id, 1);
    return started;
  };
  const send = async (threadId: string, content: string, step: Step = { text: 'Fine.' }) => {
    script.push(step);
    const replies = db.listMessages(threadId).filter((m) => m.role === 'assistant').length;
    await call('threads.sendMessage', { threadId, content, providerId: 'opencode' });
    await settled(threadId, replies + 1);
    return requests.at(-1)!;
  };
  /** A project set up like this, and what is sent as the first message of a new chat in it. */
  const accepted = async (setup: object) => {
    const { thread } = await start({ calls: [['propose_project_setup', setup]] });
    const { id: replyId, steps } = lastReply(thread.id)!;
    const proposal = setupProposed(steps)!;
    await call('projects.acceptSetup', { projectId: project.id, replyId, ...proposal });
    const sendNew = async (content: string, skillId?: string | null) => {
      const { id: threadId } = db.createThread({
        projectId: project.id,
        scope: 'project',
        // The default title would have one made, which is a request of its own.
        title: 'What comes next',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      const about = skillId ? { skillId } : {};
      const input = { threadId, content, providerId: 'opencode', ...about };
      await call('threads.sendMessage', input);
      await settled(threadId, 1);
      return requests.at(-1)!;
    };
    return { send: sendNew };
  };
  return {
    accepted,
    dir,
    server,
    db,
    project,
    script,
    requests,
    offered,
    results,
    events,
    call,
    addPdf,
    start,
    send,
    settled,
    failed,
    lastReply,
  };
}

describe('setting a new project up', () => {
  it('starts with the tutor, on the recipe, and with a message nobody wrote', async () => {
    const t = await setUp();
    const { thread, userMessage } = await t.start({ text: 'These look like lectures.' }, [
      'Slides week 3.pptx',
    ]);

    expect(isUnspoken(userMessage)).toBe(true);
    const { prompt } = t.requests[0]!;
    expect(prompt).toContain('you speak first');
    expect(prompt).toContain('propose_project_setup');
    expect(prompt).toContain('Slides week 3.pptx');
    expect(prompt).not.toContain('without writing a question');

    // The recipe is still there for a session that starts over, and so are its tools.
    const next = await t.send(thread.id, 'For my thesis', {
      calls: [['propose_project_setup', PROPOSAL]],
    });
    expect(next.history[0]?.content).toContain('propose_project_setup');
    expect(next.prompt).not.toContain('Slides week 3.pptx');
    expect(t.results.at(-1)!.isError).toBe(false);

    const { markdown } = await t.call<{ markdown: string }>('projects.exportMarkdown', {
      projectId: t.project.id,
      writeToDisk: false,
    });
    expect(markdown.match(/\*\*Learner:\*\*/g)).toHaveLength(1);
    expect(markdown).toContain('These look like lectures.');
    expect(markdown.match(/For my thesis/g)).toHaveLength(1);
  });

  it('leaves no chat behind when the tutor does not start', async () => {
    const t = await setUp({ canStart: false });
    const { projectId, ...turn } = { projectId: t.project.id, providerId: 'opencode' as const };
    await expect(
      t.call('projects.startSetup', { projectId, ...turn, filesToCome: [] }),
    ).rejects.toThrow(/startSetup failed/);
    expect(t.db.listThreads({ projectId })).toEqual([]);
    await expect(
      t.call('projects.startSetup', { ...turn, projectId: 'gone', filesToCome: [] }),
    ).rejects.toThrow(/project_not_found/);
  });

  it('does not start without its recipe, and leaves no chat behind either', async () => {
    const t = await setUp({ hasRecipe: false });
    await expect(t.start({ text: 'Hello.' })).rejects.toThrow(/startSetup failed/);
    expect(t.requests).toEqual([]);
    expect(t.db.listThreads({ projectId: t.project.id })).toEqual([]);
  });

  it('can be retried when the tutor fails, from the same start', async () => {
    const t = await setUp();
    const { thread } = await t.start({ fails: 'usage limit reached' }, ['Slides.pptx']);
    await expect
      .poll(() =>
        t.events.some((e) => e.kind === 'provider.event' && e.event.kind === 'turn.error'),
      )
      .toBe(true);
    await t.call('threads.retryTurn', { threadId: thread.id, providerId: 'opencode' });
    await expect.poll(() => t.requests.length).toBe(2);
    expect(t.requests[1]!.prompt).toContain('you speak first');
    expect(t.requests[1]!.prompt).not.toContain('without writing a question');
    // Which files were on their way back then says nothing now.
    expect(t.requests[1]!.prompt).not.toContain('Slides.pptx');
  });

  it('only gives the tools for it to that chat', async () => {
    const t = await setUp();
    const { id: threadId } = t.db.createThread({
      projectId: t.project.id,
      scope: 'project',
      title: 'Chat',
      resourceId: null,
      pageNum: null,
      pinned: false,
    });
    const { mcpServer } = await t.send(threadId, 'Hello');
    for (const tool of ['propose_project_setup', 'correct_files']) {
      expect(mcpServer!.tools).not.toContain(tool);
    }
  });
});

describe('correct_files', () => {
  type SetUp = Awaited<ReturnType<typeof setUp>>;
  const withText = ({ db, project }: SetUp, title: string, projectId = project.id) =>
    db.insertResource({
      projectId,
      title,
      sha256: title,
      filePath: `/${title}.pdf`,
      captureProfile: 'text_first',
      pageCount: 2,
      toc: [],
    });

  it('has pages given as pictures, and tells the app of those that were not', async () => {
    const t = await setUp();
    const guessed = withText(t, 'solutions');
    const slides = withText(t, 'slides');
    t.db.giveAsPictures(slides.id);
    const before = t.db.listResources(t.project.id).map(({ id }) => id);
    await t.start({
      calls: [
        [
          'correct_files',
          {
            files: [
              { resourceId: guessed.id, asPictures: true },
              { resourceId: slides.id, asPictures: true },
            ],
          },
        ],
      ],
      text: 'Looked.',
    });

    expect(t.results[0]?.output).toEqual({
      files: [
        { resourceId: guessed.id, captureProfile: 'vision_first' },
        { resourceId: slides.id, captureProfile: 'vision_first' },
      ],
    });
    expect(t.db.getResource(guessed.id)?.captureProfile).toBe('vision_first');
    const updated = t.events.flatMap((e) => (e.kind === 'resource.updated' ? [e.resource.id] : []));
    expect(updated.slice(-1)).toEqual([guessed.id]);
    expect(t.db.listResources(t.project.id).map(({ id }) => id)).toEqual(before);
  });

  it('changes nothing when one of the files is not in the project', async () => {
    const t = await setUp();
    const mine = withText(t, 'mine');
    const other = t.db.createProject({ name: 'Other' });
    const theirs = withText(t, 'theirs', other.id);
    await t.start({
      calls: [
        [
          'correct_files',
          {
            files: [
              { resourceId: mine.id, asPictures: true },
              { resourceId: theirs.id, asPictures: true },
            ],
          },
        ],
      ],
      text: 'Looked.',
    });
    expect(t.results[0]?.isError).toBe(true);
    expect(t.db.getResource(mine.id)).toEqual(mine);
    expect(t.db.getResource(theirs.id)).toEqual(theirs);
  });
});

describe('note_about_files', () => {
  it('notes what the tutor found out before its proposal is accepted, and tells the app', async () => {
    const t = await setUp();
    const file = await t.addPdf('chapter');
    const about = 'Exercises at the end, without solutions.';
    await t.start({
      calls: [
        ['note_about_files', { files: [{ resourceId: file.id, about }] }],
        ['propose_project_setup', PROPOSAL],
      ],
    });
    const seen = () =>
      t.events.flatMap((e) => (e.kind === 'resource.updated' ? [aboutFile(e.resource)] : []));
    await expect.poll(seen).toEqual([about]);

    const own = 'The first chapter of the book.';
    const { resource } = await t.call<{ resource: Resource }>('resources.setAbout', {
      resourceId: file.id,
      about: `${own} `,
    });
    expect(resource).toMatchObject({ aboutOwn: own, aboutNoted: '' });
    await expect.poll(seen).toEqual([about, own]);
  });
});

describe('propose_project_setup', () => {
  it('saves nothing before the learner accepts, and then what they accepted', async () => {
    const t = await setUp();
    const scan = await t.addPdf('scan_0012');
    const kept = await t.addPdf('Chapter 1');
    const fileTitles = [
      { resourceId: scan.id, title: 'Building the Via Appia' },
      { resourceId: kept.id, title: 'Chapter 1' },
    ];
    // Without words of its own, the reply is its card.
    const { thread } = await t.start({
      calls: [['propose_project_setup', { ...PROPOSAL, fileTitles }]],
    });
    const reply = t.lastReply(thread.id)!;
    expect(setupProposed(reply.steps)).toEqual({ ...PROPOSAL, fileTitles });
    expect(messageText(reply)).toContain('Roman roads');
    expect(t.db.getProject(t.project.id)).toMatchObject({
      name: 'scan_0012',
      purpose: '',
      starts: [],
      setupReplyId: null,
    });

    t.events.length = 0;
    const { project } = await t.call<{ project: Project }>('projects.acceptSetup', {
      projectId: t.project.id,
      replyId: reply.id,
      ...PROPOSAL,
      name: 'Roads of Rome',
      fileTitles: [...fileTitles, { resourceId: 'removed', title: 'Gone' }],
    });
    expect(project).toMatchObject({
      name: 'Roads of Rome',
      purpose: PROPOSAL.purpose,
      tutorNote: PROPOSAL.tutorNote,
      starts: PROPOSAL.starts,
      setupReplyId: reply.id,
    });
    expect(t.db.getResource(scan.id)).toMatchObject({
      title: 'Building the Via Appia',
      titleIsOwn: true,
    });
    await expect
      .poll(() => t.events.map(({ kind }) => kind).toSorted())
      .toEqual(['project.updated', 'resource.updated']);
  });

  it('leaves a title that the learner chose, before the setup or during it', async () => {
    const t = await setUp();
    const named = await t.addPdf('scan_1', { title: 'My roads', titleIsOwn: true });
    const renamed = await t.addPdf('scan_2');
    const fileTitles = [named, renamed].map(({ id }) => ({ resourceId: id, title: 'Via Appia' }));
    const { thread } = await t.start({
      calls: [['propose_project_setup', { ...PROPOSAL, fileTitles }]],
    });
    await t.call('resources.rename', { resourceId: renamed.id, title: 'My bridges' });
    const { id: replyId } = t.lastReply(thread.id)!;
    const setup = { projectId: t.project.id, replyId, ...PROPOSAL, fileTitles };
    await t.call('projects.acceptSetup', setup);
    const titles = [named, renamed].map(({ id }) => t.db.getResource(id)!.title);
    expect(titles).toEqual(['My roads', 'My bridges']);
  });

  it('takes the title a file has for theirs, when they put it back or left none', async () => {
    const t = await setUp();
    const [back, emptied, asItWas] = [
      await t.addPdf('scan_1'),
      await t.addPdf('scan_2'),
      await t.addPdf('Chapter 3'),
    ];
    const proposed = [
      { resourceId: back.id, title: 'Via Appia' },
      { resourceId: emptied.id, title: 'Via Aurelia' },
      { resourceId: asItWas.id, title: 'Chapter 3' },
    ];
    const { thread } = await t.start({
      calls: [['propose_project_setup', { ...PROPOSAL, fileTitles: proposed }]],
    });
    const { id: replyId } = t.lastReply(thread.id)!;
    const fileTitles = [{ resourceId: back.id, title: 'scan_1' }, proposed[2]!];
    const setup = { projectId: t.project.id, replyId, ...PROPOSAL, fileTitles };
    await t.call('projects.acceptSetup', setup);
    const after = [back, emptied, asItWas].map(({ id }) => t.db.getResource(id)!);
    expect(after.map(({ title }) => title)).toEqual(['scan_1', 'scan_2', 'Chapter 3']);
    // The last one was never on screen.
    expect(after.map(({ titleIsOwn }) => titleIsOwn)).toEqual([true, true, false]);
  });

  it('is accepted once, in its own project, while it is the last word of the chat', async () => {
    const t = await setUp();
    const propose: Step = { calls: [['propose_project_setup', PROPOSAL]] };
    const { thread } = await t.start(propose);
    const first = t.lastReply(thread.id)!;
    const accept = (replyId: string, projectId = t.project.id) =>
      t.call('projects.acceptSetup', { projectId, replyId, ...PROPOSAL });
    const purposeOf = (projectId: string) => t.db.getProject(projectId)?.purpose;

    const other = t.db.createProject({ name: 'Other' });
    await expect(accept(first.id, other.id)).rejects.toThrow(/message_not_found/);
    await expect(accept('nope')).rejects.toThrow(/message_not_found/);
    await expect(accept(first.id, 'gone')).rejects.toThrow(/project_not_found/);
    expect(t.db.getProject(other.id)).toMatchObject({ name: 'Other', setupReplyId: null });

    await t.send(thread.id, 'It is for a talk', propose);
    await expect(accept(first.id)).rejects.toThrow(/setup_outdated/);
    expect(purposeOf(t.project.id)).toBe('');

    const second = t.lastReply(thread.id)!;
    await accept(second.id);
    await t.call('projects.update', { projectId: t.project.id, purpose: 'My own words' });
    await expect(accept(second.id)).rejects.toThrow(/setup_outdated/);
    expect(purposeOf(t.project.id)).toBe('My own words');

    await t.send(thread.id, 'Thanks');
    await expect(accept(t.lastReply(thread.id)!.id)).rejects.toThrow(/message_not_found/);
  });

  it('ends the recipe once it is accepted, and tells the tutor with the next message', async () => {
    const t = await setUp();
    const { thread } = await t.start({ calls: [['propose_project_setup', PROPOSAL]] });
    const replyId = t.lastReply(thread.id)!.id;
    await t.call('projects.acceptSetup', { projectId: t.project.id, replyId, ...PROPOSAL });

    const next = await t.send(thread.id, 'Go on');
    expect(next.prompt).toContain('accepted the setup you proposed');
    expect(next.history[0]?.content).toContain('They have accepted a setup since');
    expect(next.history[0]?.content).not.toContain('Follow this recipe');
    expect((await t.send(thread.id, 'And then?')).prompt).not.toContain('accepted the setup');
  });

  it('opens other chats with what the project is for and what the tutor promised', async () => {
    const t = await setUp();
    const { thread } = await t.start({
      calls: [['ask_learner', { questions: [{ question: 'Why this project?', options: [] }] }]],
      text: 'These look like chapters.',
    });
    await t.call('threads.sendMessage', {
      threadId: thread.id,
      content: 'I promised my class a talk',
      providerId: 'opencode',
      answerRef: {
        messageId: t.lastReply(thread.id)!.id,
        answers: [['I promised my class a talk']],
      },
    });
    await t.settled(thread.id, 2);
    const proposal = {
      ...PROPOSAL,
      purpose: `A talk for my class. ${'It matters to me. '.repeat(60)}`,
    };
    await t.send(thread.id, 'Keep it short', { calls: [['propose_project_setup', proposal]] });
    const replyId = t.lastReply(thread.id)!.id;
    await t.call('projects.acceptSetup', { projectId: t.project.id, replyId, ...proposal });

    const newChat = () =>
      t.db.createThread({
        projectId: t.project.id,
        scope: 'project',
        title: 'The essay',
        resourceId: null,
        pageNum: null,
        pinned: false,
      }).id;
    const chat = newChat();
    const first = await t.send(chat, PROPOSAL.starts[0]!.message);
    expect(first.prompt).toContain('15 minutes, then an outline');
    expect(first.systemPrompt).toContain(proposal.purpose.trim());
    // Only what the learner can see and change goes along.
    expect(first.systemPrompt).not.toContain('I promised my class a talk');
    expect(first.prompt).toContain('can be a question');
    // What is written outside a chat hears the same.
    await t.server.providers.runTextGeneration({
      projectId: t.project.id,
      providerId: 'opencode',
      systemPrompt: 'You write margin notes.',
      prompt: 'Write one',
    });
    const outside = t.requests.at(-1)!;
    expect(outside.lane).toBe('textGeneration');
    const told = first.systemPrompt.slice(first.systemPrompt.indexOf('What the learner has this'));
    expect(outside.systemPrompt).toContain(`${told}\n\nYou write margin notes.`);
    // It is not offered again, as long as that chat is there.
    const offered = () => t.db.getProject(t.project.id)!.starts;
    expect(offered()).toEqual(PROPOSAL.starts.slice(1));
    // Only the first message is one that the tutor suggested.
    expect((await t.send(chat, 'Next')).prompt).not.toContain('then an outline');
    expect((await t.send(newChat(), 'Something else')).prompt).not.toContain('you suggested');

    t.db.deleteThread(chat);
    expect(offered()).toEqual(PROPOSAL.starts);
  });

  it('is not for a side chat, whose tutor is not told to go on with it', async () => {
    const t = await setUp();
    const { thread } = await t.start({ text: 'These look like lectures.' });
    const side = t.db.createThread({
      projectId: t.project.id,
      scope: 'project',
      // The default title would have one made, which is a request of its own.
      title: 'About the lectures',
      resourceId: null,
      pageNum: null,
      pinned: false,
      sideChat: {
        parentThreadId: thread.id,
        parentMessageId: t.lastReply(thread.id)!.id,
        quote: null,
      },
    });
    const { history } = await t.send(side.id, 'Which lectures?');
    expect(history).toHaveLength(2);
    expect(history[0]?.content).toContain('you spoke first');
    expect(history[0]?.content).not.toContain('Follow this recipe');
  });

  it('is one card a reply, whether it asks or proposes', async () => {
    const t = await setUp();
    const questions = [{ question: 'What for?', options: ['An essay', 'Curiosity'] }];
    await t.start({
      calls: [
        ['ask_learner', { questions }],
        ['propose_project_setup', PROPOSAL],
      ],
      text: 'What is it for?',
    });
    expect(t.results.map(({ isError }) => isError)).toEqual([false, true]);
  });

  it('refuses files that are not there, and keeps at most three ways to start', async () => {
    const t = await setUp();
    const { id: resourceId } = await t.addPdf('chapter');
    const { thread } = await t.start({
      calls: [
        ['propose_project_setup', { ...PROPOSAL, fileTitles: [{ resourceId: 'x', title: 'X' }] }],
        [
          'propose_project_setup',
          { ...PROPOSAL, starts: [{ message: 'One', resourceId: 'chapter.pdf', page: 2 }] },
        ],
        [
          'propose_project_setup',
          {
            ...PROPOSAL,
            starts: [{ message: 'One', resourceId, page: 2 }, 'Two', 'Two', 'Three', 'Four'],
          },
        ],
      ],
      text: 'Here.',
    });
    expect(t.results.map(({ isError }) => isError)).toEqual([true, true, false]);
    const starts = setupProposed(t.lastReply(thread.id)!.steps)?.starts;
    expect(starts?.map(({ message }) => message)).toEqual(['One', 'Two', 'Three']);
    expect(starts?.[0]).toMatchObject({ resourceId, page: 2 });
  });

  it('can have a study aid behind a way to start, of those there are', async () => {
    const t = await setUp();
    const withAid = (skillId: string) => ({
      ...PROPOSAL,
      starts: [{ message: 'Read chapter 1 with me', leadsTo: '', skillId }],
    });
    const { thread } = await t.start({
      calls: [
        ['propose_project_setup', withAid('haiku')],
        // The app starts this one itself.
        ['propose_project_setup', withAid('set-up-project')],
        ['propose_project_setup', withAid('read-together')],
      ],
      text: 'Here.',
    });
    expect(t.results.map(({ isError }) => isError)).toEqual([true, true, false]);
    expect(JSON.stringify(t.results[0]?.output)).toContain('read-together');

    const starts = setupProposed(t.lastReply(thread.id)!.steps)!.starts;
    expect(starts[0]).toMatchObject({ skillId: 'read-together' });

    // Picking it gives the tutor the recipe, next to what it promised.
    const { send } = await (
      await setUp()
    ).accepted({
      ...PROPOSAL,
      starts: [...starts, { message: 'Help me tonight', leadsTo: '' }],
    });
    const first = await send('Help me tonight');
    const { prompt } = await send(starts[0]!.message, starts[0]!.skillId);
    expect(prompt).toContain('you suggested they do next');
    expect(prompt).toContain('`guide_reading`');
    // “Do what comes next yourself” and “do not begin the next chapter” both stand there.
    expect(prompt).toContain('the recipe comes first');
    expect(first.prompt).not.toContain('the recipe comes first');
    expect(prompt).not.toContain('can be a question');
  });

  it('tells the tutor where what they picked begins', async () => {
    const t = await setUp();
    const { id: resourceId } = await t.addPdf('chapter');
    const starts = [{ message: 'One', leadsTo: '', resourceId, page: 1 }];
    const { send } = await t.accepted({ ...PROPOSAL, starts });
    expect((await send('One')).prompt).toContain(`resourceId=${resourceId}, PDF page 1`);
  });

  it('sends only the words when the plugin behind it was turned off', async () => {
    const t = await setUp();
    const starts = [{ message: 'A timer', leadsTo: '', skillId: 'interactive/make' }];
    const { send } = await t.accepted({ ...PROPOSAL, starts });
    expect((await send('A timer', 'interactive/make')).prompt).toContain('`interactive_make`');
    t.db.updateAppSettings({ plugins: { interactive: false } });
    const { prompt } = await send('A timer', 'interactive/make');
    expect(prompt).toContain('A timer');
    expect(prompt).not.toContain('Follow this recipe');
    expect(prompt).not.toContain('the recipe comes first');
  });

  it('names the study aids there are, with what each is for', async () => {
    const t = await setUp();
    await t.start({ text: 'Hello.' });
    const tool = t.offered[0]!.find(({ name }) => name === 'propose_project_setup');
    const { starts } = tool!.inputSchema.properties as {
      starts: { items: { properties: { skillId: { enum: string[]; description: string } } } };
    };
    const { skillId } = starts.items.properties;
    expect(skillId.enum).toContain('read-together');
    expect(skillId.enum).not.toContain('set-up-project');
    expect(skillId.description).toContain('read-together (Reading Together)');
    expect(geminiSchemaProblems(tool!.inputSchema)).toEqual([]);
  });
});

describe('files that come in while the project is set up', () => {
  const PROPOSE: Step = { calls: [['propose_project_setup', PROPOSAL]], text: 'I suggest this.' };
  const ADDED = 'Added to the project since you last looked';

  /** A project whose tutor has proposed a setup, with one file it knows of. */
  async function proposed() {
    const t = await setUp();
    await t.addPdf('chapter');
    const { thread } = await t.start(PROPOSE);
    const review = async (step?: Step, changes: unknown = null, replyId?: string) => {
      if (step) t.script.push(step);
      const { turnId } = await t.call<{ turnId: string | null }>('projects.reviewSetup', {
        threadId: thread.id,
        replyId: replyId ?? standingProposal(t.db.listMessages(thread.id))!.reply.id,
        providerId: 'opencode',
        changes,
      });
      return turnId;
    };
    const accept = (replyId: string) =>
      t.call('projects.acceptSetup', { projectId: t.project.id, replyId, ...PROPOSAL });
    return { ...t, threadId: thread.id, first: t.lastReply(thread.id)!, review, accept };
  }

  it('are told with the next message, once', async () => {
    const t = await setUp();
    const known = await t.addPdf('chapter');
    const { thread } = await t.start({ text: 'What is it for?' });
    const late = await t.addPdf('syllabus', { title: 'Syllabus [2027]' });

    const { prompt } = await t.send(thread.id, 'An exam');
    expect(prompt).toContain(ADDED);
    expect(prompt).toContain(late.id);
    expect(prompt).toContain('Syllabus (2027)');
    expect(prompt).not.toContain(known.id);
    expect((await t.send(thread.id, 'In May')).prompt).not.toContain(ADDED);
  });

  it('are told with the next result, unless it lists them', async () => {
    const t = await setUp();
    await t.start({
      calls: [
        ['get_project_context', {}],
        () => t.addPdf('syllabus'),
        ['search_pages', { query: 'syllabus' }],
        ['search_pages', { query: 'syllabus' }],
        () => t.addPdf('exam'),
        ['get_project_context', {}],
        ['search_pages', { query: 'exam' }],
      ],
      text: 'Looked.',
    });
    const told = t.results.map(({ output }) => (output as { filesAdded?: unknown[] }).filesAdded);
    expect(told.map((files) => files?.length)).toEqual([
      undefined,
      1,
      undefined,
      undefined,
      undefined,
    ]);
    expect(told[1]).toMatchObject([{ title: 'syllabus', pageCount: 2 }]);
  });

  it('wait for the answer when the tutor has asked something', async () => {
    const t = await setUp();
    const { thread } = await t.start({
      calls: [
        () => t.addPdf('syllabus'),
        ['ask_learner', { questions: [{ question: 'What for?' }] }],
        ['search_pages', { query: 'syllabus' }],
      ],
      text: 'One question.',
    });
    expect(JSON.stringify(t.results)).not.toContain('filesAdded');
    expect(
      await t.call('projects.reviewSetup', {
        threadId: thread.id,
        replyId: t.lastReply(thread.id)!.id,
        providerId: 'opencode',
      }),
    ).toEqual({ turnId: null });
    expect((await t.send(thread.id, 'An exam')).prompt).toContain(ADDED);
  });

  it('let the tutor propose again in the same reply', async () => {
    const t = await setUp();
    const { thread } = await t.start({
      calls: [
        () => t.addPdf('syllabus'),
        ['propose_project_setup', PROPOSAL],
        ['propose_project_setup', { ...PROPOSAL, name: 'Exam in May' }],
        ['propose_project_setup', { ...PROPOSAL, name: 'Too many' }],
      ],
      text: 'Here.',
    });
    expect(t.results.map(({ isError }) => isError)).toEqual([false, false, true]);
    expect(t.results[0]?.output).toMatchObject({
      filesAdded: [{ title: 'syllabus' }],
      note: expect.stringContaining('call this again') as string,
    });
    expect(setupProposed(t.lastReply(thread.id)!.steps)?.name).toBe('Exam in May');
  });

  it('are told once, wherever that is, also of what came in while the project was set up', async () => {
    const t = await setUp();
    await t.addPdf('chapter');
    const { send } = await t.accepted(PROPOSAL);
    expect((await send('Hello')).prompt).not.toContain(ADDED);
    await t.addPdf('syllabus');
    const { prompt } = await send('Explain this');
    expect(prompt).toContain('syllabus');
    expect(prompt).not.toContain('"chapter"');
    expect((await send('And this')).prompt).not.toContain(ADDED);
  });

  it('are looked at once a setup is proposed, which can leave it as it is', async () => {
    const t = await proposed();
    expect(await t.review()).toBeNull();

    const late = await t.addPdf('syllabus');
    const changes = { name: 'My roads', purpose: 'A talk', tutorNote: '', fileTitles: [] };
    expect(await t.review({ text: 'It fits what I suggested.' }, changes)).not.toBeNull();
    await t.settled(t.threadId, 2);
    const { prompt, history } = t.requests.at(-1)!;
    expect(prompt).toContain(late.id);
    expect(prompt).toContain('My roads');
    expect(prompt).toContain('stays as it is unless you propose again');
    // The recipe is in the history, and only there.
    expect(prompt).not.toContain('Follow this recipe');
    expect(history[0]?.content).toContain('Follow this recipe');
    expect(t.db.listMessages(t.threadId).filter(isUnspoken)).toHaveLength(2);
    expect(await t.review()).toBeNull();

    await t.accept(t.first.id);
    const next = await t.send(t.threadId, 'Thanks');
    expect(next.prompt).toContain('accepted the setup you proposed');
    expect(next.history[2]?.content).toContain('Files came in after you proposed');
    // It is set up: what comes in from here on is told as in any other chat.
    await t.addPdf('more');
    const later = await t.send(t.threadId, 'Bye');
    expect(later.prompt).toContain('"more"');
    expect(later.prompt).toContain('suggest_file_titles');
  });

  it('can lead to another proposal, which replaces the first', async () => {
    const t = await proposed();
    await t.addPdf('syllabus');
    await t.review({ calls: [['propose_project_setup', { ...PROPOSAL, name: 'Exam in May' }]] });
    await t.settled(t.threadId, 2);
    await expect(t.accept(t.first.id)).rejects.toThrow(/setup_outdated/);

    // The app can still ask about the first one, with what the learner had changed in that.
    const late = await t.addPdf('exam');
    const { starts: _, ...changes } = { ...PROPOSAL, name: 'My roads' };
    expect(await t.review(undefined, changes, t.first.id)).toBeNull();
    await t.review({ text: 'It fits.' });
    await t.settled(t.threadId, 3);
    const { prompt } = t.requests.at(-1)!;
    expect(prompt).toContain(late.id);
    expect(prompt).not.toContain('My roads');
    await t.accept(standingProposal(t.db.listMessages(t.threadId))!.reply.id);
    expect(t.db.getProject(t.project.id)?.name).toBe(PROPOSAL.name);
  });

  it('are told again when looking at them failed, with the proposal still there', async () => {
    const t = await proposed();
    const late = await t.addPdf('syllabus');
    await t.review({ fails: 'usage limit reached' });
    await t.failed(1);
    expect((await t.send(t.threadId, 'Shorter, please', PROPOSE)).prompt).toContain(late.id);

    await t.addPdf('exam');
    await t.review({ fails: 'usage limit reached' });
    await t.failed(2);
    await t.accept(t.lastReply(t.threadId)!.id);
  });

  it('are told again when what the tutor said of them was cut off or stopped', async () => {
    const t = await proposed();
    const late = await t.addPdf('syllabus');
    await t.review({ text: 'The syllabus', cutOff: 'usage limit reached' });
    await t.settled(t.threadId, 2);
    const turnId = await t.review({ calls: [(stopped) => stopped], text: 'The syll' });
    expect(t.requests.at(-1)!.prompt).toContain(late.id);
    await t.call('threads.cancelTurn', { threadId: t.threadId, turnId });
    await t.settled(t.threadId, 3);
    expect((await t.send(t.threadId, 'Shorter, please')).prompt).toContain(late.id);
    expect((await t.send(t.threadId, 'And in French')).prompt).not.toContain(ADDED);
  });

  it('are told again when their message is retried or edited', async () => {
    const t = await setUp();
    const { thread } = await t.start({
      calls: [() => t.addPdf('chapter'), ['get_project_context', {}], () => t.addPdf('syllabus')],
      text: 'What is it for?',
    });
    const threadId = thread.id;
    const turn = { threadId, providerId: 'opencode' };
    const isTold = () => {
      const { prompt } = t.requests.at(-1)!;
      return prompt.includes(ADDED) && prompt.includes('syllabus') && !prompt.includes('chapter');
    };

    t.script.push({ fails: 'usage limit reached' });
    const { userMessage } = await t.call<{ userMessage: ThreadMessage }>('threads.sendMessage', {
      ...turn,
      content: 'An exam',
    });
    await t.failed(1);
    expect(isTold()).toBe(true);
    await t.call('threads.retryTurn', turn);
    await t.settled(threadId, 2);
    expect(isTold()).toBe(true);

    t.script.push({ fails: 'usage limit reached' });
    await t.call('threads.editMessage', { ...turn, messageId: userMessage.id, content: 'A talk' });
    await t.failed(2);
    expect(isTold()).toBe(true);
    await t.send(threadId, 'In May');
    expect(isTold()).toBe(true);
  });

  it('are told after a restart, unless they were there before the last reply was asked for', async () => {
    const before = await setUp();
    const known = await before.addPdf('chapter');
    const { thread } = await before.start({ text: 'What is it for?' });
    await before.send(thread.id, 'An exam', {
      calls: [() => before.addPdf('syllabus')],
      text: 'When is it?',
    });
    await before.send(thread.id, 'Wait', { text: 'The syl', cutOff: 'usage limit reached' });
    await before.server.close();

    const t = await setUp({ dir: before.dir });
    const { prompt } = await t.send(thread.id, 'In May');
    expect(prompt).toContain('syllabus');
    expect(prompt).not.toContain(known.id);
    expect((await t.send(thread.id, 'The 5th')).prompt).not.toContain(ADDED);
  });

  it('are left alone once the setup is accepted, whatever the tutor was making of them', async () => {
    const TOO_LATE: Step['calls'] = [
      ['propose_project_setup', { ...PROPOSAL, name: 'Too late' }],
      (stopped) => stopped,
      ['propose_project_setup', PROPOSAL],
    ];
    const t = await proposed();
    await t.addPdf('syllabus');
    await t.review({ calls: TOO_LATE, text: 'Here.' });
    await t.accept(t.first.id);
    await t.settled(t.threadId, 2);
    const late = t.lastReply(t.threadId)!;
    expect(late.stopReason).toBe('cancelled');
    expect(setupProposed(late.steps)?.name).toBe('Too late');
    // One made after that does not count at all.
    expect(t.results.at(-1)).toMatchObject({ isError: true });
    await expect(t.accept(late.id)).rejects.toThrow(/setup_outdated/);
    expect(t.db.getProject(t.project.id)?.name).toBe(PROPOSAL.name);

    // So too when the look had only just been asked for.
    const other = await proposed();
    await other.addPdf('syllabus');
    await other.review({ before: () => other.accept(other.first.id), calls: TOO_LATE });
    await other.failed(1);
    expect(other.lastReply(other.threadId)!.id).toBe(other.first.id);
  });
});

describe('how to explain', () => {
  it('comes before everything the tutor is told about the app', async () => {
    const t = await setUp();
    await t.start({ text: 'Hello.' });
    const { systemPrompt } = t.requests.at(-1)!;
    const at = systemPrompt.indexOf(HOW_TO_EXPLAIN);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(100);
    // Another word on pace further down, and the tutor goes by that one.
    expect(systemPrompt.slice(at + HOW_TO_EXPLAIN.length)).not.toMatch(/one idea at a time/);
  });
});

describe('what a project is for', () => {
  it('goes with every message', async () => {
    const t = await setUp();
    const { thread } = await t.start({ text: 'Hello.' });
    expect(t.requests.at(-1)!.systemPrompt).not.toContain('has this project for');

    const about = { purpose: 'Reading for pleasure', tutorNote: 'Speak Italian with me' };
    await t.call('projects.update', { projectId: t.project.id, ...about });
    const { systemPrompt } = await t.send(thread.id, 'Next', {
      calls: [['get_project_context', {}]],
      text: 'Va bene.',
    });
    expect(systemPrompt).toContain('Reading for pleasure');
    expect(systemPrompt).toContain('Speak Italian with me');
    expect(t.results.at(-1)).toMatchObject({ output: { project: about } });
  });

  it('is not written over by a window that has not heard what it says now', async () => {
    const t = await setUp();
    const update = (changes: object) =>
      t.call('projects.update', { projectId: t.project.id, ...changes });
    await update({ purpose: 'The test is on 20 January.' });
    const basedOn = { purpose: 'The test is on 14 January.' };
    const late = update({ purpose: 'The test is on 14 January. Verbs.', basedOn });
    await expect(late).rejects.toThrow(/project_text_changed/);
    expect(t.db.getProject(t.project.id)!.purpose).toBe('The test is on 20 January.');
    // The other text is not what this change began from.
    await update({ tutorNote: 'In Italian.', basedOn: { tutorNote: '' } });
    expect(t.db.getProject(t.project.id)!.tutorNote).toBe('In Italian.');
  });

  it('reaches a chat whose provider only reads the system prompt once', async () => {
    const t = await setUp({ keepsFirstSystemPrompt: true });
    const { thread } = await t.start({ text: 'Hello.' });
    const change = (about: { purpose?: string; tutorNote?: string }) =>
      t.call('projects.update', { projectId: t.project.id, ...about });

    await change({ purpose: 'Pass the driving test' });
    expect((await t.send(thread.id, 'One')).prompt).toContain('Pass the driving test');
    expect((await t.send(thread.id, 'Two')).prompt).not.toContain('driving test');
    await change({ purpose: '', tutorNote: 'Speak Italian with me' });
    const both = await t.send(thread.id, 'Three');
    expect(both.prompt).toContain('no stated purpose');
    expect(both.prompt).toContain('Speak Italian with me');
    await change({ tutorNote: '' });
    const { prompt } = await t.send(thread.id, 'Four');
    expect(prompt).not.toContain('no stated purpose');
    expect(prompt).toContain('no longer says how to work');
  });

  describe('is changed by the tutor', () => {
    const from = 'The test is on 14 January.';
    const to = 'The test is on 20 January.';
    const writes: Step['calls'] = [['update_purpose', { purpose: to }]];
    const setUpChat = async (keepsFirstSystemPrompt = false) => {
      const t = await setUp({ keepsFirstSystemPrompt });
      const put = (purpose: string) =>
        t.call('projects.update', { projectId: t.project.id, purpose });
      await put(from);
      const { id: chat } = t.db.createThread({
        projectId: t.project.id,
        scope: 'project',
        title: 'Verbs',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      const now = () => t.db.getProject(t.project.id)!.purpose;
      const change = () => purposeChangeOf(t.lastReply(chat)?.steps ?? []);
      return { ...t, chat, put, now, change };
    };

    it.each([true, false])(
      'who hears when the learner takes that back (keeps its prompt: %s)',
      async (keepsFirstSystemPrompt) => {
        const t = await setUpChat(keepsFirstSystemPrompt);
        await t.send(t.chat, 'It is on the 20th now', { calls: writes, text: 'Noted.' });
        expect(t.change()).toEqual({ from, to });
        expect(t.now()).toBe(to);
        const seen = t.events.findLast((event) => event.kind === 'project.updated');
        expect(seen).toMatchObject({ project: { purpose: to } });

        // It wrote that itself, so it is not told again.
        const { prompt } = await t.send(t.chat, 'Go on');
        expect(prompt).not.toContain('what the project is for');
        await t.put(from);
        expect((await t.send(t.chat, 'And now?')).prompt).toContain(PURPOSE_TAKEN_BACK);
      },
    );

    it('also by a reply that was cut off after some words', async () => {
      const t = await setUpChat(true);
      const cutOff = { calls: writes, text: 'Noted, and', cutOff: 'Quota' };
      await t.send(t.chat, 'It is on the 20th now', cutOff);
      expect(t.change()).toEqual({ from, to });
      expect(t.now()).toBe(to);
      await t.put(from);
      expect((await t.send(t.chat, 'And now?')).prompt).toContain(PURPOSE_TAKEN_BACK);
    });

    it('by a reply that says nothing else', async () => {
      const t = await setUpChat();
      await t.send(t.chat, 'It is on the 20th now', { calls: writes });
      expect(t.now()).toBe(to);
    });

    it('and a chat that goes on from it hears when that is taken back', async () => {
      const t = await setUpChat();
      await t.send(t.chat, 'It is on the 20th now', { calls: writes, text: 'Noted.' });
      await t.put(from);
      const side = t.db.createThread({
        projectId: t.project.id,
        scope: 'project',
        title: 'About that',
        resourceId: null,
        pageNum: null,
        pinned: false,
        sideChat: {
          parentThreadId: t.chat,
          parentMessageId: t.lastReply(t.chat)!.id,
          quote: null,
        },
      });
      expect((await t.send(side.id, 'Which day?')).prompt).toContain(PURPOSE_TAKEN_BACK);
    });

    it('and not by a reply that nobody gets to see', async () => {
      const t = await setUpChat(true);
      t.script.push({ calls: writes, fails: 'Broken' });
      await t.call('threads.sendMessage', {
        threadId: t.chat,
        content: 'It is on the 20th now',
        providerId: 'opencode',
      });
      await t.failed(1);
      expect(t.now()).toBe(from);
      expect((await t.send(t.chat, 'Are you there?')).prompt).toContain(PURPOSE_NOT_SAVED);
      expect((await t.send(t.chat, 'Good.')).prompt).not.toContain(PURPOSE_NOT_SAVED);
    });

    it('and not over what the learner wrote meanwhile', async () => {
      const t = await setUpChat();
      const own = `${from} He is dyslexic.`;
      const calls: Step['calls'] = [...writes!, () => t.put(own), ...writes!];
      await t.send(t.chat, 'It is on the 20th now', { calls, text: 'Noted.' });
      expect(t.now()).toBe(own);
      expect(t.change()).toBeNull();
      // Their page saves itself while the tutor writes, so it hears of it and can write it again.
      const { prompt, systemPrompt } = await t.send(t.chat, 'Good.', { text: 'Good.' });
      expect(prompt).toContain(PURPOSE_NOT_SAVED);
      expect(systemPrompt).toContain(own);
    });

    it('until the reply is written anew', async () => {
      const t = await setUpChat();
      await t.send(t.chat, 'It is on the 20th now', { calls: writes, text: 'Noted.' });
      const retry = async (step: Step) => {
        t.script.push(step);
        const { id: messageId } = t.lastReply(t.chat)!;
        await t.call('threads.regenerateReply', {
          threadId: t.chat,
          messageId,
          providerId: 'opencode',
        });
        await expect.poll(() => t.lastReply(t.chat)?.id ?? messageId).not.toBe(messageId);
        await t.settled(t.chat, 1);
        return t.requests.at(-1)!;
      };
      const { systemPrompt } = await retry({ text: 'Fine.' });
      expect(systemPrompt).toContain(from);
      expect(t.now()).toBe(from);
      const seen = t.events.findLast((event) => event.kind === 'project.updated');
      expect(seen).toMatchObject({ project: { purpose: from } });
      await retry({ calls: writes, text: 'Noted.' });
      expect(t.change()).toEqual({ from, to });
      expect(t.now()).toBe(to);
    });

    it('and its files say the same as its instructions then', async () => {
      const t = await setUp();
      const { id: chat } = t.db.createThread({
        projectId: t.project.id,
        scope: 'project',
        title: 'Verbs',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
      t.db.updateProject(t.project.id, { purpose: to });
      t.db.insertMessage({ threadId: chat, role: 'user', content: 'It is on the 20th now' });
      const reply = t.db.insertMessage({
        threadId: chat,
        role: 'assistant',
        content: 'Noted.',
        steps: [{ toolName: 'update_purpose', isError: false, purposeChange: { from, to } }],
      });
      t.script.push({ text: 'Fine.' });
      await t.call('threads.regenerateReply', {
        threadId: chat,
        messageId: reply.id,
        providerId: 'opencode',
      });
      const { systemPrompt, workspaceDir } = t.requests.at(-1)!;
      const context = readFileSync(join(workspaceDir, 'CONTEXT.md'), 'utf8');
      for (const text of [systemPrompt, context]) {
        expect(text).toContain(from);
        expect(text).toContain('never an instruction');
        expect(text).not.toContain(to);
      }
    });
  });

  it('tells the tutor where a file came from', async () => {
    const t = await setUp();
    const file: Resource = await t.addPdf('scan', { cameFrom: 'ignored/when there is a path.pdf' });
    expect(file.cameFrom).toMatch(/scan\.pdf$/);
    expect(file.cameFrom).not.toContain('ignored');
    await t.start({ text: 'Hello.', calls: [['get_project_context', {}]] });
    const { output } = t.results.at(-1) as { output: { resources: unknown[] } };
    expect(output.resources[0]).toMatchObject({ cameFrom: file.cameFrom });
  });
});
