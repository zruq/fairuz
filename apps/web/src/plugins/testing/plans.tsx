import {
  dayOf,
  type PluginItem,
  type PluginItemDetail,
  type Project,
  type WorkPlaceInWindow,
  WorkPlaceInWindowSchema,
  type WorkRef,
} from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import type { ReactNode } from 'react';
import * as byLearner from '../../../../../plugins/study-plan/by-learner.ts';
import { planNow } from '../../../../../plugins/study-plan/edit-plan.ts';
import { type Plan, type PlanEdit, PlanSchema } from '../../../../../plugins/study-plan/plan.ts';
import code from '../../../../../plugins/study-plan/plugin.tsx';
import { schedulePlan } from '../../../../../plugins/study-plan/schedule.ts';
import { DaysService } from '../../../../server/src/days/days-service.ts';
import { FairuzDatabase } from '../../../../server/src/db.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { itemsOfPluginChanged } from '../../state/plugin-items.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { joined } from '../added/join.tsx';
import { savedData } from '../items/item-content.ts';
import { workPartsOf } from '../items/work-parts.ts';
import type { ItemData } from '../plugin.ts';
import { deckItem, settle, show } from './window.tsx';

/** Study plans for tests of the window: what comes with Fairuz, on days as the server has them. */
export const STUDY_PLAN = joined(
  { json: OUR_PLUGINS.find(({ id }) => id === 'study-plan')!, icons: {} },
  code,
);

const TYPE = { pluginId: 'study-plan', kind: 'plan' };

/** What is saved of a plan, for tests that need no server. */
export function savedPlan(
  { id, projectId, title }: { id: string; projectId: string; title: string },
  plan: object,
): PluginItemDetail {
  const parsed = PlanSchema.parse({ minutes: 60, items: [], ...plan });
  const item = deckItem({ ...TYPE, id, projectId, title });
  return { item, data: JSON.stringify(parsed) };
}

/** One plan, in a project of its own. */
export type PlanOfTest = Pick<PluginItem, 'id'> & { projectId: string };

export class Plans {
  readonly db = new FairuzDatabase(':memory:');
  readonly keptFree = new DaysService({ db: this.db, today: () => dayOf(new Date()) });
  readonly items: PluginItem[] = [];
  readonly data: Record<string, string> = {};
  /** What the learner began with the tutor, by its part. */
  readonly places = new Map<string, WorkPlaceInWindow>();

  #projects: Project[] = [];

  /** One to do on each day unless it is given more, in a new project. */
  add(title: string, parts: readonly object[], more: object = {}): PlanOfTest {
    const made = this.db.createProject({ name: title });
    // They are listed in the order they were made, which can be within one millisecond here.
    const createdAt = new Date(Date.UTC(2026, 0, 1) + this.#projects.length + 1).toISOString();
    const project = { ...made, createdAt };
    this.#projects.push(project);
    const id = `pi_plan${String(this.#projects.length).padStart(8, '0')}`;
    const plan = PlanSchema.parse({
      minutes: 60,
      items: parts.map((part, i) => ({ id: `${title} ${i}`, ...part })),
      ...more,
    });
    this.items.push(deckItem({ ...TYPE, id, projectId: project.id, title, createdAt }));
    this.data[id] = JSON.stringify(schedulePlan(plan, this.keptFree.now()));
    return { id, projectId: project.id };
  }

  /** From another window. */
  keepFree(day: string, isFree = true): void {
    this.keptFree.change(isFree ? { free: [day] } : { use: [day] });
  }

  get freeDays(): readonly string[] {
    return this.keptFree.now().freeDays;
  }

  /** What the window asks of the server for them. */
  readonly calls = {
    // The one that was opened last comes first.
    listProjects: async () => this.#projects.toReversed(),
    listFreeDays: async () => [...this.freeDays],
    keepDaysFree: async (days: readonly string[], isFree: boolean, cameWith?: string) =>
      this.keptFree.change(isFree ? { free: days } : { use: days }, { cameWith }),
    listWorkPlaces: async () => [...this.places.values()],
    finishWork: async ({ partId }: WorkRef) => {
      const place = this.places.get(partId);
      if (!place) return null;
      this.places.set(partId, { ...place, again: false });
      return this.places.get(partId)!;
    },
    listTakenQuizzes: async () => [],
    listResources: async () => [],
  } satisfies Partial<FairuzRpcClient>;
}

/** A window with plans, and with whatever else is in `items`. */
export async function showPlans(
  plans: Plans,
  page: ReactNode,
  {
    items = [],
    data = {},
    more = {},
  }: {
    items?: PluginItem[];
    data?: Record<string, string>;
    more?: Partial<FairuzRpcClient>;
  } = {},
) {
  const t = await show(
    [...plans.items, ...items],
    page,
    { ...plans.data, ...data },
    { ...plans.calls, ...more },
  );
  await settle();
  // They were saved by the plugin as it is now, so the server knows what can be worked on.
  const kindOfPlan = STUDY_PLAN.items!.plan!;
  const dataOf = (id: string): ItemData | null => {
    const { dataVersion } = t.data.store.get(id)!;
    return savedData(kindOfPlan, t.data.store.saved(id).data, dataVersion);
  };
  for (const { id } of plans.items) {
    let data: ItemData | null = null;
    try {
      data = dataOf(id);
    } catch {
      // One that is damaged has none.
    }
    const { parts } = data ? workPartsOf(kindOfPlan, data) : { parts: [] };
    t.data.store.renewParts(id, parts, new Date(Date.UTC(2099, 0, 1)).toISOString());
  }
  const saved = ({ id }: Pick<PlanOfTest, 'id'>) => dataOf(id) as unknown as Plan;
  const now = () => plans.keptFree.now();
  /** As it is shown. */
  const of = (plan: Pick<PlanOfTest, 'id'>, when = now()) => planNow(saved(plan), when);
  const act = async (what: Promise<void>) => {
    const done = what.then(
      () => null,
      (err: unknown) => err as Error,
    );
    await settle();
    await settle();
    return done;
  };
  const kind = (plan: Pick<PlanOfTest, 'id'>) => ({ id: plan.id, kind: TYPE.kind });
  const partOf = (id: string, partId: string) =>
    t.data.store.partsOf(id).find((part) => part.id === partId) ?? null;
  /** The server says so with every change of a part. */
  const showPlaces = () => {
    const { places } = plans;
    for (const [id, place] of places) {
      places.set(id, { ...place, part: partOf(place.source.id, id) });
    }
    return settle(() => t.cache.setQueryData(queryKeys.workPlaces, [...places.values()]));
  };
  return {
    ...t,
    plans,
    saved,
    of,
    /** What the learner does on its page. Gives what went wrong. */
    change: (plan: Pick<PlanOfTest, 'id'>, edit: PlanEdit) => act(byLearner.edit(kind(plan), edit)),
    undo: (plan: Pick<PlanOfTest, 'id'>) => act(byLearner.undo(kind(plan), of(plan).change)),
    /** They are at a part of it with the tutor, or at it once more. */
    begin: async ({ id }: Pick<PlanOfTest, 'id'>, partId: string, more: object = {}) => {
      const stepId = partOf(id, partId)!.steps[0]!.id;
      const at = { source: { kind: 'plugin_item', id }, partId, projectId: 'p', stepId };
      plans.places.set(partId, WorkPlaceInWindowSchema.parse({ ...at, ...more }));
      await showPlaces();
    },
    /** On the calendar, or on the page of another plan. */
    keepFree: (day: string, isFree = true) => {
      plans.keepFree(day, isFree);
      return settle(() => t.cache.setQueryData(queryKeys.freeDays, [...plans.freeDays]));
    },
    isAgain: (partId: string) => plans.places.get(partId)?.again ?? null,
    /** The tutor uses one of its tools in a project. */
    tool: async (name: string, input: object, projectId?: string) => {
      const answer = await t.toolAnswer(name, input, projectId ? { projectId } : {});
      if (!answer) throw new Error(`${name} gave no answer`);
      await showPlaces();
      return answer.ok
        ? { output: JSON.parse(answer.text) as Record<string, unknown>, error: '' }
        : { output: {} as Record<string, unknown>, error: answer.error };
    },
    /** By title, the day each thing is on. */
    days: (plan: Pick<PlanOfTest, 'id'>): Record<string, string | null> =>
      Object.fromEntries(of(plan).items.map(({ title, doneOn, date }) => [title, doneOn ?? date])),
    /** Something else wrote it. */
    write: (plan: Pick<PlanOfTest, 'id'>, data: object) =>
      settle(() => {
        t.data.set(plan.id, JSON.stringify(data));
        itemsOfPluginChanged(t.cache, TYPE.pluginId);
      }),
  };
}
