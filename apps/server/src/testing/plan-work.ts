import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  dayOf,
  type GreetResult,
  type PartWork,
  type PluginItemContent,
  type PluginManifest,
  type WorkOpenResult,
} from '@fairuz/contracts';
import { afterEach, expect } from 'vite-plus/test';
import { editPlan } from '../../../../plugins/study-plan/edit-plan.ts';
import {
  partOfItem,
  type Plan,
  type PlanEdit,
  type PlanItem,
  PlanSchema,
} from '../../../../plugins/study-plan/plan.ts';
import { schedulePlan } from '../../../../plugins/study-plan/schedule.ts';
import { partFrom } from '../../../web/src/plugins/items/work-parts.ts';
import type { ProviderAdapter, ProviderTurnRequest } from '../providers/types.ts';
import { createFairuzServer, type RunningFairuzServer } from '../server.ts';
import { textPdf } from '../test-pdf.ts';
import { callRpc, createTestDir, removeTestDir } from '../test-support.ts';
import { callStudyTool } from './stand-in.ts';

/**
 * For tests of working on something with the tutor: a study plan, as its plugin saves it.
 * No window is there to run the plugin, so `change` does what the learner and the tutor do to the plan.
 */

const running: RunningFairuzServer[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) removeTestDir(dir);
});

type Call = [tool: string, input: unknown];
export interface Reply {
  /** What the learner does while it is being written. */
  meanwhile?: () => Promise<unknown>;
  calls?: Call[];
  fails?: boolean;
  /** It does not even begin, and the message is not kept. */
  refuses?: boolean;
}

export const NUMBERS = {
  kind: 'practice',
  title: 'Write numbers up to 99',
  minutes: 25,
  why: 'You mixed up 70 and 90.',
  steps: [
    { kind: 'read', text: 'See how 70 is built', pageFrom: 1 },
    { kind: 'note', text: 'Write them in words', start: '70:\n\n90:', check: true },
    { kind: 'note', text: 'Correct it with the book open', pageFrom: 1 },
    { kind: 'talk', text: 'Say your phone number to the tutor' },
  ],
};

type Pages = { pageFrom?: number; pageTo?: number };
type SentStep = { kind: string; text: string } & Pages;
type Sent = { kind: string; title: string; steps?: SentStep[] } & Pages;
/** Where they are with an item as well. */
export type ItemAtWork = PlanItem & { work: PartWork | null };

/** What the plugin saves of a plan, on days. */
export function planContent(plan: Plan): PluginItemContent {
  const parts = plan.items
    .filter(({ leftOut, doneOn }) => !leftOut || doneOn)
    .flatMap((item) => partFrom(partOfItem(plan, item)) ?? []);
  // The rest of what it says is in the words of the window.
  const markdown = plan.items.map(({ title }) => `- ${title}`).join('\n');
  return { data: JSON.stringify(plan), dataVersion: 1, markdown, parts };
}

const today = () => dayOf(new Date());
const now = () => ({ today: today(), freeDays: [] });

/** A server with a plan of these items, and a tutor that plays `script`, one entry a reply. */
export async function setUp(items: unknown[] = [NUMBERS], plugins?: PluginManifest[]) {
  const dir = createTestDir('plan-work-');
  dirs.push(dir);
  const requests: ProviderTurnRequest[] = [];
  const script: Reply[] = [];
  const outputs: Array<{ output: unknown; isError?: boolean }> = [];
  const adapter: ProviderAdapter = {
    id: 'opencode',
    displayName: 'Scripted',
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
      requests.push(request);
      const { meanwhile, calls = [], fails, refuses } = script.shift() ?? {};
      if (refuses) return Promise.reject(new Error('not signed in'));
      const run = async () => {
        await meanwhile?.();
        for (const [tool, input] of calls) {
          outputs.push(await callStudyTool(request, tool, input));
        }
        if (fails) throw new Error('no connection');
        return { finalText: 'Here we go.', stopReason: 'end_turn' };
      };
      return Promise.resolve({
        turnId: request.turnId,
        done: run(),
        cancel: () => Promise.resolve(),
      });
    },
  };
  const server = await createFairuzServer({
    dataDir: dir,
    dbPath: join(dir, 'fairuz.sqlite'),
    watchSkills: false,
    coalesceMs: 0,
    adapterOverrides: { opencode: adapter },
    plugins,
  });
  running.push(server);
  const { db, library } = server;
  const project = db.createProject({ name: 'French' });
  const sourcePath = join(dir, 'book.pdf');
  writeFileSync(sourcePath, textPdf([['Seventy.'], ['Ninety.']]));
  const book = await library.importResource({ projectId: project.id, sourcePath });
  // The tutor has heard of it, as in any project with a plan.
  db.toldOfFiles([book.id], 'an earlier message');
  const resourceId = db.listResources(project.id)[0]!.id;
  const pagesOf = ({ pageFrom: from, pageTo: to = from }: Pages) =>
    from ? { resourceId, from, to } : null;
  const plan = PlanSchema.parse({
    minutes: 60,
    items: (items as Sent[]).map(({ steps = [], ...item }, i) => ({
      id: `part_${i + 1}`,
      minutes: 25,
      ...item,
      pages: pagesOf(item),
      steps: steps.map((step, at) => ({ id: String(at), ...step, pages: pagesOf(step) })),
    })),
  });
  const { id: planId } = db.items.create({
    pluginId: 'study-plan',
    kind: 'plan',
    projectId: project.id,
    title: 'French A1',
    content: planContent(schedulePlan(plan, now())),
  });

  const call = <T>(method: string, params: unknown) => callRpc<T>(server, method, params);
  const saved = () => JSON.parse(db.items.saved(planId).data!) as Plan;
  const source = { kind: 'plugin_item', id: planId } as const;
  const items_ = (): ItemAtWork[] => {
    const places = new Map(db.work.of(source).map((place) => [place.partId, place]));
    return saved().items.map((item) => ({ ...item, work: places.get(item.id) ?? null }));
  };
  const item = (index = 0): ItemAtWork => items_()[index]!;
  const itemId = item().id;
  /** The plan is another now, by the learner or in a reply of the tutor's. */
  const change = (to: (plan: Plan) => Plan, who: 'learner' | 'tutor' = 'learner') => {
    const content = planContent(to(saved()));
    if (who === 'learner') db.items.update(planId, content);
    else db.items.changeByTutor(planId, { content, before: 'as_it_was' });
  };
  /** `step` is counted from 0. */
  const openPart = (partId: string, { step, again }: { step?: number; again?: boolean } = {}) =>
    call<WorkOpenResult>('work.open', {
      source,
      partId,
      ...(step !== undefined && { stepId: String(step) }),
      again,
    });
  const open = (more: { itemId?: string; step?: number; again?: boolean } = {}) =>
    openPart(more.itemId ?? itemId, more);
  const openOther = (index: number, more: { step?: number; again?: boolean } = {}) =>
    openPart(item(index).id, more);
  const idle = () => expect.poll(() => server.providers.isBusy()).toBe(false);
  const greet = async (reply: Reply = {}) => {
    script.push(reply);
    const { turn } = await call<GreetResult>('work.greet', {
      threadId: item().work?.threadId,
      providerId: 'opencode',
    });
    if (!turn) script.pop();
    await idle();
    return turn;
  };
  const send = async (threadId: string, content: string, reply: Reply = {}) => {
    script.push(reply);
    await call('threads.sendMessage', { threadId, content, providerId: 'opencode' });
    await idle();
    return requests.at(-1)!.prompt;
  };
  const edit = async (what: object) => {
    const made = { itemId, ...what } as PlanEdit;
    change((plan) => editPlan(plan, [made], now(), 'learner'));
    // As the window does after a tick: they are not at it once more either.
    if (made.kind === 'done') await call('work.finish', { source, partId: made.itemId });
  };
  const handIn = () => call('work.handIn', { threadId: item().work!.threadId });
  return {
    server,
    db,
    project,
    planId,
    saved,
    change,
    itemId,
    source,
    item,
    items: items_,
    requests,
    outputs,
    script,
    call,
    open,
    openOther,
    greet,
    send,
    edit,
    handIn,
    idle,
  };
}
