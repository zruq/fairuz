import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PluginManifest, QuizRef, SkillDefinition, ThreadMessage } from '@fairuz/contracts';
import { afterEach, expect } from 'vite-plus/test';
import { FairuzDatabase } from '../db.ts';
import { FairuzMcpServer } from '../mcp/mcp-server.ts';
import { resolveStoragePaths } from '../paths.ts';
import { PdfiumService } from '../pdf/pdfium-service.ts';
import { ProviderManager } from '../providers/manager.ts';
import type { ProviderAdapter, ProviderTurnRequest } from '../providers/types.ts';
import { readOurAids, readOurManifests } from '../plugins/plugin-aids.ts';
import { LibraryService } from '../resources/library-service.ts';
import { ProfileService } from '../resources/profile-service.ts';
import { SkillLoader } from '../skills/skill-loader.ts';
import { skillRecipe } from '../skills/skill-recipe.ts';
import { FairuzToolExecutor } from '../tools/tool-handlers.ts';
import { callStudyTool } from './stand-in.ts';

/** What the tutor asks, makes and plans in tests of a chat with a script. */

export const QUESTIONS = [
  { question: 'When is the exam?', kind: 'date' },
  { question: 'How long can you study?', options: ['30 min', '1 hour'] },
];
export const PLAN_QUESTIONS = [
  { question: 'What for?', dateOption: 'An exam or a test', options: ['My own interest'] },
  { question: 'Studied before?', options: ['No', 'Some of it'] },
  { question: 'When can you study?', kind: 'study_time' },
];
export const QUIZ_OFFER = {
  question: 'Take a starting quiz first?',
  options: ['Yes, make the quiz', 'No, make the plan now'],
};
export const PLAN = {
  title: 'Groups',
  minutesPerDay: 45,
  topics: [{ id: 'g', title: 'Subgroups' }],
  parts: [{ topicId: 'g', kind: 'practice', title: 'Subgroup test', minutes: 30 }],
};
export const choice = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  kind: 'mcq',
  prompt: `Question ${id}?`,
  choices: [
    { text: 'Yes', right: true },
    { text: 'No', right: false },
  ],
  hints: ['Think about it.'],
  ...more,
});
export const quiz = (mode: string, items: unknown[] = [choice('q1'), choice('q2')]) => ({
  title: 'Where you are',
  mode,
  items,
});

/** The Skills that come with the app. */
const bundled = new SkillLoader({
  skillsDir: resolve(import.meta.dirname, '../../../../skills'),
  watch: false,
});

/** The plugin of study plans, as the server has it. */
const KIT = resolve(import.meta.dirname, '../../../../plugins');
const plansPlugin = {
  manifest: readOurManifests(KIT).find(({ id }) => id === 'study-plan')!,
  aids: readOurAids(KIT).filter(({ plugin }) => plugin?.id === 'study-plan'),
};

/** Stands in for the window, where the code of that plugin runs: a plan is what was sent for it. */
function servePlans(db: FairuzDatabase, executor: FairuzToolExecutor): void {
  const { pluginCalls } = executor;
  pluginCalls.serve({
    send: (event) => {
      if (event.kind !== 'pluginTool.called') return;
      const { callId, toolName, projectId } = event.call;
      const input = event.call.input as { itemId?: string; title?: string };
      const plans = db.items.list(projectId).filter(({ pluginId }) => pluginId === 'study-plan');
      const isNew = toolName === 'study_plan_make' && !input.itemId;
      const id = input.itemId ?? plans.at(-1)?.id ?? '';
      const before = isNew ? {} : (JSON.parse(db.items.saved(id).data ?? '{}') as object);
      const content = {
        data: JSON.stringify({ ...before, ...input }),
        dataVersion: 1,
        markdown: null,
      };
      const target = isNew
        ? ({ to: 'new_item', kind: 'plan', title: input.title ?? '', numbered: false } as const)
        : ({ to: 'item', kind: 'plan', itemId: id } as const);
      setImmediate(() => {
        pluginCalls.save(callId, { target, content });
        pluginCalls.finish(callId, {
          ok: true,
          text: 'Saved.',
          isCut: false,
          imageDrawingId: null,
        });
      });
    },
  });
}

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

interface Options {
  hasSkills?: boolean;
  /** With the plugin of study plans. */
  hasPlans?: boolean;
  /** In place of ours. */
  plugins?: readonly { manifest: PluginManifest; aids: SkillDefinition[] }[];
  /** Parts of the AI that a test has itself. */
  adapter?: Partial<ProviderAdapter>;
}

/** A chat whose tutor calls `ask_learner` when the script says so, through the real executor. */
export async function setup({
  hasSkills = false,
  hasPlans = false,
  plugins = hasPlans ? [plansPlugin] : undefined,
  adapter: ofTest,
}: Options = {}) {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.vitest-tmp');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'question-tools-'));
  const paths = resolveStoragePaths({ dataDir: dir, dbPath: join(dir, 'fairuz.sqlite') });
  const db = new FairuzDatabase(paths.dbPath);
  const profile = new ProfileService(paths.profilePath);
  const executor = new FairuzToolExecutor({
    db,
    paths,
    library: new LibraryService(db, paths, new PdfiumService()),
    profile,
    ...(hasSkills ? { skills: bundled } : {}),
    ...(plugins ? { plugins: plugins.map(({ manifest }) => manifest) } : {}),
  });
  executor.plugins.setAdded(
    [],
    plugins?.flatMap(({ aids }) => aids),
  );
  if (hasPlans) servePlans(db, executor);
  const project = db.createProject({ name: 'Algebra' });
  const thread = db.createThread({
    projectId: project.id,
    scope: 'project',
    title: 'Plan',
    resourceId: null,
    pageNum: null,
    pinned: false,
  });

  const requests: ProviderTurnRequest[] = [];
  /** What the tools of the script answered. */
  const answers: { toolName: string; output: unknown }[] = [];
  const script: Array<{
    ask?: unknown;
    /** A function is something that happens meanwhile. */
    calls?: Array<[tool: string, input: unknown] | (() => void)>;
    text: string;
    stopReason?: string;
  }> = [];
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
    startTurn: (request) => {
      // Not what names a chat and says what it is about, after a reply.
      if (request.lane !== 'textGeneration') requests.push(request);
      const step = script.shift() ?? { text: 'Done.' };
      const run = async () => {
        const asked = step.ask ? [['ask_learner', { questions: step.ask }] as const] : [];
        for (const call of [...asked, ...(step.calls ?? [])]) {
          if (typeof call === 'function') {
            call();
            continue;
          }
          const [toolName, input] = call;
          const { output } = await callStudyTool(request, toolName, input);
          answers.push({ toolName, output });
        }
        return { finalText: step.text, stopReason: step.stopReason ?? 'end_turn' };
      };
      return Promise.resolve({
        turnId: request.turnId,
        done: run(),
        cancel: () => Promise.resolve(),
      });
    },
  };
  const waiters: Array<() => void> = [];
  const wake = () => {
    for (const waiter of waiters.splice(0)) waiter();
  };
  const mcpServer = new FairuzMcpServer(executor);
  await mcpServer.start();
  const manager = new ProviderManager({
    db,
    paths,
    coalesceMs: 0,
    toolExecutor: executor,
    mcpServer,
    skillRecipe: (id) => {
      const skill = executor.recipes().find(({ frontmatter }) => frontmatter.id === id);
      return skill ? skillRecipe(skill) : null;
    },
    adapterOverrides: { opencode: { ...adapter, ...ofTest } },
    emitProviderEvent: (_threadId, event) => {
      if (event.kind === 'turn.error') wake();
    },
    emitMessageSaved: (_threadId, message) => {
      if (message.role === 'assistant') wake();
    },
  });
  cleanups.push(async () => {
    await manager.shutdown();
    await mcpServer.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  /** Runs a turn and waits until its reply (or error) is out. */
  const turn = async <T>(start: () => Promise<T>): Promise<T> => {
    const settled = new Promise<void>((done) => waiters.push(done));
    const result = await start();
    await settled;
    // The reply is out a moment before the chat takes the next message.
    await expect.poll(() => manager.isBusy()).toBe(false);
    return result;
  };
  const send = (
    content: string,
    answerRef?: ThreadMessage['answerRef'],
    more: { skillId?: string; quizRef?: QuizRef } = {},
  ) =>
    turn(() =>
      manager.sendMessage({
        threadId: thread.id,
        content,
        providerId: 'opencode',
        captureIds: [],
        ...(answerRef ? { answerRef } : {}),
        ...more,
      }),
    );
  const messages = () => db.listMessages(thread.id);
  return {
    db,
    executor,
    project,
    thread,
    manager,
    requests,
    answers,
    script,
    send,
    turn,
    messages,
  };
}
