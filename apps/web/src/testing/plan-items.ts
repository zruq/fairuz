import { PartWorkSchema, type WorkPart } from '@fairuz/contracts';
import { partOfItem, PlanItemSchema } from '../../../../plugins/study-plan/plan.ts';
import { partFrom } from '../plugins/items/work-parts.ts';
import type { BegunPart } from '../state/work-places.ts';

interface Given {
  id: string;
  kind: string;
  title: string;
  steps?: readonly object[];
  work?: object;
  [more: string]: unknown;
}

/** For tests: a thing to do in a study plan, as the part that its plugin makes of it. */
export function planPart({ steps = [], ...item }: Given): WorkPart {
  const all = steps.map((step, i) => ({ id: String(i), ...step }));
  return partFrom(partOfItem({ topics: [] }, PlanItemSchema.parse({ ...item, steps: all })))!;
}

/** Such a part with where the learner is with it, in `work`. */
export function begunItem({ work = {}, ...item }: Given): BegunPart {
  const part = planPart(item);
  const ref = { source: { kind: 'plugin_item', id: 'plan' }, partId: part.id } as const;
  const place = { ...PartWorkSchema.parse(work), ...ref, projectId: 'p' };
  return { ...ref, projectId: 'p', part, place };
}
