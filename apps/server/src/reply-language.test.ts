import { AssessmentItemSchema, type ProviderId } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  describeLanguage,
  generationLanguageSection,
  appLanguagePointer,
  todayPointer,
} from './providers/learner-language.ts';
import type { ProviderAdapter, ProviderTurnRequest } from './providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';

const PROVIDER_IDS = [
  'antigravity_cli',
  'claude_code',
  'codex_cli',
  'opencode',
] as const satisfies readonly ProviderId[];

const isOneShot = (req: ProviderTurnRequest) => req.lane === 'textGeneration';

function recordingAdapter(id: ProviderId, requests: ProviderTurnRequest[]): ProviderAdapter {
  return {
    id,
    displayName: id,
    capabilities: {
      streaming: true,
      imageInput: false,
      resume: true,
      mcp: true,
      modelSelection: true,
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
    startTurn: (req, callbacks) => {
      requests.push(req);
      if (!isOneShot(req)) callbacks.onSessionId?.('sess_1');
      const finalText = isOneShot(req) ? '---\ntitle: Guide\n---\n\n# Guide' : 'Reply';
      return Promise.resolve({
        turnId: req.turnId,
        done: Promise.resolve({ finalText, stopReason: 'end_turn' }),
        cancel: () => Promise.resolve(),
      });
    },
  };
}

describe('Reply language', () => {
  const servers: RunningFairuzServer[] = [];
  afterEach(async () => {
    vi.useRealTimers();
    for (const server of servers.splice(0)) await server.close();
  });

  async function setup(systemLanguages?: string[]) {
    const requests: ProviderTurnRequest[] = [];
    const server = await createFairuzServer({
      dbPath: ':memory:',
      watchSkills: false,
      coalesceMs: 0,
      systemLanguages,
      adapterOverrides: Object.fromEntries(
        PROVIDER_IDS.map((id) => [id, recordingAdapter(id, requests)]),
      ),
    });
    servers.push(server);
    const project = server.db.createProject({ name: 'Languages' });
    const newThread = () =>
      server.db.createThread({
        projectId: project.id,
        scope: 'project',
        title: 'Chosen title',
        resourceId: null,
        pageNum: null,
        pinned: false,
      });
    const send = async (threadId: string, providerId: ProviderId, content = 'E = mc²?') => {
      const before = server.db.listMessages(threadId).length;
      await server.providers.sendMessage({ threadId, content, providerId, captureIds: [] });
      await expect.poll(() => server.db.listMessages(threadId).length).toBe(before + 2);
      return requests.findLast((r) => !isOneShot(r))!;
    };
    return { server, project, requests, newThread, send };
  }

  it('tells the day and the hour by the learner’s clock', () => {
    expect(todayPointer(new Date(2026, 11, 23, 23, 5))).toBe(
      '[Today: Wednesday 2026-12-23, 23:05 where the learner is.]',
    );
    expect(todayPointer(new Date(2026, 11, 24, 0, 5))).toContain('Thursday 2026-12-24, 00:05');
  });

  it('names any language without per-language prompt text', () => {
    expect(describeLanguage('fr')).toBe('French (fr)');
    expect(describeLanguage('pt-BR')).toBe('Brazilian Portuguese (pt-BR)');
    expect(describeLanguage('qzz')).toBe('qzz');
  });

  it.each(PROVIDER_IDS)('gives %s the same chat and generation instructions', async (id) => {
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 23, 59), toFake: ['Date'] });
    const t = await setup(['de-DE', 'fr-CA', 'en']);
    const chat = await t.send(t.newThread().id, id);
    expect(chat.prompt).toBe(`${appLanguagePointer('fr')} ${todayPointer(new Date())}\n\nE = mc²?`);
    expect(chat.prompt).toContain('French (fr)');
    expect(chat.systemPrompt).toContain('reply in the language the learner writes in');

    await t.server.providers.runTextGeneration({
      projectId: t.project.id,
      providerId: id,
      systemPrompt: 'You write notes.',
      prompt: 'Write a summary',
    });
    const generation = t.requests.at(-1)!;
    expect(isOneShot(generation)).toBe(true);
    expect(generation.systemPrompt.startsWith(generationLanguageSection('fr'))).toBe(true);
    expect(generation.systemPrompt).toContain('You write notes.');
  });

  it('marks written answers the way the learner asked to be helped', async () => {
    const { server, project, requests } = await setup();
    const { quizzes, profile, db } = server;
    const quiz = db.saveArtifact({
      projectId: project.id,
      primitive: 'assessment',
      title: 'Verbs',
      payload: {
        mode: 'practice',
        timeLimitSeconds: null,
        instructions: '',
        items: [AssessmentItemSchema.parse({ id: 'q1', kind: 'free_response', prompt: 'Why?' })],
      },
    });
    const mark = async () => {
      const before = requests.length;
      const { id: runId } = quizzes.start(project.id, quiz.id);
      const answer = { itemId: 'q1', response: 'Because', drawingId: null };
      quizzes.checkAnswer({ runId, ...answer, providerId: 'claude_code' });
      // Until it has asked for the last time: a reply that is no marking is asked for once more.
      await expect.poll(() => server.providers.isBusy()).toBe(false);
      return requests[before]!.systemPrompt;
    };
    const before = await mark();
    expect(before).not.toContain('How the learner wants you to work');
    expect(before).not.toContain('has this project for');

    profile.updateProfile('I am twelve.', profile.getProfile().version);
    db.updateProject(project.id, {
      purpose: 'Get ready for the test in March',
      tutorNote: 'Write short sentences with all the vowels.',
    });
    const prompt = await mark();
    expect(prompt).toContain('Get ready for the test in March');
    expect(prompt).toContain('I am twelve.');
    expect(prompt).toContain('Write short sentences with all the vowels.');
    // The format the reply is read by stays last.
    expect(prompt.endsWith('### Feedback\n<feedback>')).toBe(true);
  });

  it('falls back to English when no system language is known or supported', async () => {
    for (const languages of [undefined, ['de', 'ja']]) {
      const t = await setup(languages);
      const chat = await t.send(t.newThread().id, 'opencode');
      expect(chat.prompt).toContain('[App language: English (en).');
    }
  });

  it('applies a changed setting to the next reply of a resumed session', async () => {
    const t = await setup(['fr']);
    const thread = t.newThread();
    expect((await t.send(thread.id, 'antigravity_cli')).prompt).toContain('French (fr)');

    t.server.db.updateAppSettings({ locale: 'ar' });
    const resumed = await t.send(thread.id, 'antigravity_cli');
    expect(resumed.sessionId).toBe('sess_1');
    expect(resumed.prompt).toContain('Arabic (ar)');
    // The pointer is for the model only; the stored message stays what the learner wrote.
    expect(resumed.history[0]?.content).toBe('E = mc²?');
  });

  it('adds the recipe of a Skill to the message it was picked for, and only there', async () => {
    const t = await setup(['fr']);
    const thread = t.newThread();
    await t.server.providers.sendMessage({
      threadId: thread.id,
      content: 'Make me a study plan.',
      providerId: 'opencode',
      captureIds: [],
      skillId: 'study-plan/make',
    });
    await expect.poll(() => t.server.db.listMessages(thread.id).length).toBe(2);
    const { prompt } = t.requests.findLast((r) => !isOneShot(r))!;
    expect(prompt).toContain('study_plan_make');
    expect(prompt).toContain('unless the message asks for something else');
    expect(prompt.endsWith('Make me a study plan.')).toBe(true);
    expect(t.server.db.listMessages(thread.id)[0]?.content).toBe('Make me a study plan.');
    // Later turns see it where it was given, so the tutor can finish what it started.
    const next = await t.send(thread.id, 'opencode');
    expect(next.prompt).not.toContain('unless the message asks for something else');
    expect(next.prompt).toContain('still making this learner’s study plan');
    expect(next.history[0]?.content).toContain('study_plan_make');

    // Asking again keeps it too.
    const [first] = t.server.db.listMessages(thread.id);
    await t.server.providers.editMessage({
      threadId: thread.id,
      messageId: first!.id,
      content: 'Make me a study plan for chapter 2.',
      providerId: 'opencode',
    });
    await expect.poll(() => t.server.db.listMessages(thread.id).length).toBe(2);
    expect(t.requests.findLast((r) => !isOneShot(r))!.prompt).toContain('study_plan_make');
  });

  it('has the tutor make any study aid in the chat, from what the learner has open', async () => {
    const t = await setup(['fr']);
    const resource = t.server.db.insertResource({
      projectId: t.project.id,
      title: 'Groups',
      sha256: 'sha-groups',
      filePath: '/nowhere/groups.pdf',
      captureProfile: 'text_first',
      pageCount: 300,
      toc: [],
    });
    const thread = t.newThread();
    await t.server.providers.sendMessage({
      threadId: thread.id,
      content: 'Give me practice questions.',
      providerId: 'opencode',
      captureIds: [],
      skillId: 'practice-drill',
      activeView: { kind: 'pdf', resourceId: resource.id, pageNum: 27 },
    });
    await expect.poll(() => t.server.db.listMessages(thread.id).length).toBe(2);
    const request = t.requests.findLast((r) => !isOneShot(r))!;
    expect(request.prompt).toContain('`save_quiz` (mode practice, skillId practice-drill)');
    expect(request.prompt).toContain('every page it covers');
    // The open page alone does not settle what a quiz on a long book should cover.
    expect(request.prompt).toContain('a good guess and not an answer');
    expect(request.prompt).toContain('page 27');
    expect(request.mcpServer!.tools).toEqual(
      expect.arrayContaining(['ask_learner', 'read_pdf_page', 'read_with_helpers', 'save_quiz']),
    );
    expect(request.prompt.endsWith('Give me practice questions.')).toBe(true);
  });

  it('gives chat titles the same policy', async () => {
    const t = await setup(['ar']);
    const thread = t.newThread();
    t.server.db.updateThread(thread.id, { title: 'E = mc²?' });
    await t.send(thread.id, 'codex_cli');
    await expect.poll(() => t.requests.some(isOneShot)).toBe(true);
    const title = t.requests.find(isOneShot)!;
    expect(title.systemPrompt).toContain(generationLanguageSection('ar'));
    expect(title.systemPrompt).toContain('You name study chats.');
  });
});
