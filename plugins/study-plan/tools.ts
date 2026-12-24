import {
  getFiles,
  getItemsWithData,
  getItemWithData,
  type ItemWithData,
  type ToolCore,
} from 'fairuz';
import {
  finishWork,
  getNow,
  getPageNames,
  getWork,
  keepDayFree,
  type PageNames,
} from 'fairuz/next';
import { withEarlySettled } from './ahead';
import type { Now } from './days';
import { describe, describeChange } from './describe';
import {
  type AnyPlanEdit,
  daysToUndo,
  editPlan,
  planItself,
  planNow,
  withDaysTakenBack,
} from './edit-plan';
import {
  isPlanOver,
  type Plan,
  type PlanAction,
  type PlanChange,
  type PlanCore,
  type PlanEdit,
  type PlanItem,
  type PlanPages,
  type PlanStep,
  type PlanTopic,
  PLAN_WEEKDAYS,
  planAtWork,
} from './plan';
import { redoPlan } from './redo-plan';
import { schedulePlan } from './schedule';
import {
  type ChangeInput,
  ChangeInputSchema,
  MAX_ITEMS,
  type MakeInput,
  MakeInputSchema,
  type SentPart,
  type SentStep,
  type SentTopic,
} from './sent';

/** What the tutor does with study plans: it makes them, changes them and reads them. */

const kind = 'plan';
type SavedPlan = ItemWithData<Plan> & { data: Plan };

const newId = (of: string) => `${of}_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
/** Each once, in order. */
const inOrder = (days: readonly string[]) => [...new Set(days)].toSorted();
const weekdayNumbers = (names: readonly (typeof PLAN_WEEKDAYS)[number][]) =>
  [...new Set(names.map((name) => PLAN_WEEKDAYS.indexOf(name)))].toSorted((a, b) => a - b);

export async function makePlan(input: unknown, core: ToolCore): Promise<string> {
  const sent = MakeInputSchema.parse(input);
  const { projectId } = core;
  const { replyId } = core.next;
  if (sent.parts.length === 0) throw new Error('A plan needs at least one part.');
  const before = await getNow();
  const { today } = before;
  if (sent.exam && sent.exam <= today) {
    throw new Error(`The exam date ${sent.exam} is not in the future. Today is ${today}.`);
  }
  const existing = sent.itemId ? await requirePlan(projectId, sent.itemId, today) : null;
  if (!existing) await requireNewName(projectId, sent.title);
  const fresh = freshPlan(sent, await pagesOf(projectId), today, replyId);
  const begun = existing ? new Set((await getWork(existing.id)).keys()) : new Set<string>();

  const daysOff = inOrder(sent.daysOff.filter((day) => day >= today));
  const { free, use } = daysOf(existing?.data ?? null, daysOff, before, replyId);
  if (existing && use.length > 0) await keepDayFree(use, false, existing.id);
  const used = await getNow();
  const kept = free.filter((day) => !before.freeDays.includes(day));
  const now = { today, freeDays: inOrder([...used.freeDays, ...kept]) };
  const days = {
    daysOff,
    kept,
    now,
    before,
    used: before.freeDays.filter((day) => !now.freeDays.includes(day)),
  };
  let plan!: Plan;
  const target = existing ? { kind, itemId: existing.id } : { kind, title: sent.title };
  const making = core.change<Plan>(target, (saved) => {
    // Made while this looked.
    if (!existing && saved) throw new Error(nameIsTaken(sent.title));
    plan = madeAgain(saved, fresh, { ...days, begun, replyId });
    return plan;
  });
  const item = await making.catch(async (err: unknown) => {
    // Without the plan that was to use them, the days are kept free as before.
    await keepDayFree(days.used, true, existing?.id).then(...hasWorked);
    throw err;
  });
  const areFree = free.length === 0 || (await keepDayFree(free, true, item.id).then(...hasWorked));
  const isRenamed = item.title !== sent.title;
  return JSON.stringify({
    ...describe(item, planAtWork(plan), now, { isJustMade: true }),
    ...(isRenamed ? { name: 'It keeps this title: only the learner changes that.' } : {}),
    ...(areFree ? {} : { daysOffNote: NOT_FREE }),
  });
}

/** Of a promise, whether it was kept. */
const hasWorked = [() => true, () => false] as const;
const NOT_FREE =
  'The days they keep free could not be saved, and Fairuz has told them so. They can set them in the calendar.';

/** The tutor's changes, made as one so that one Undo takes them back. */
export async function changePlan(input: unknown, core: ToolCore): Promise<string> {
  const sent = ChangeInputSchema.parse(input);
  const { projectId } = core;
  const was = await getNow();
  const { today } = was;
  const [item, pages] = [
    await requirePlan(projectId, sent.itemId ?? core.next.work?.itemId, today),
    await pagesOf(projectId),
  ];
  const passed = [...sent.daysOff, ...sent.daysOn].find((day) => day < today);
  if (passed) throw new Error(`${passed} has passed.`);
  const work = await getWork(item.id);
  const freeDays = inOrder([...was.freeDays, ...sent.daysOff]).filter(
    (day) => !sent.daysOn.includes(day),
  );
  const now = { today, freeDays };
  let [before, after]: Plan[] = [];
  let hasMovedUp = false;
  await core.change<Plan>({ kind, itemId: item.id }, (saved) => {
    // As it was saved, so that it hears of work that has gone on to a new day since as well.
    before = saved ?? item.data;
    const current = planNow(before, was);
    after = editPlan(
      current,
      editsOf(current, sent, pages, was),
      now,
      'tutor',
      new Set(work.keys()),
    );
    requireParts(after, sent);
    hasMovedUp =
      after.change !== current.change &&
      after.change!.actions.some(({ kind: did }) => did === 'moved_up');
    if (passesUnseen(before, sent, core.next.replyId)) after = asIfMadeSo(before, after);
    return after;
  });
  // The plan is changed by now, whatever becomes of the days. Those with none are kept as well.
  const [off, on] = [inOrder(sent.daysOff), inOrder(sent.daysOn)];
  const areFree = await keepDayFree(off, true, item.id).then(...hasWorked);
  // The learner says so themselves, whatever keeps it free.
  const areUsed = await keepDayFree(on, false).then(...hasWorked);
  // What was done before is over once more: nothing in the plan is different for that.
  const isOver = (partId: string) =>
    work.get(partId)?.isUnderWay && before!.items.some((i) => i.id === partId && i.doneOn);
  const endedAgain = sent.done.filter(isOver);
  for (const partId of endedAgain) await finishWork(item.id, partId);
  return JSON.stringify({
    ...describeChange(item, before!, after!, now, endedAgain),
    ...(areFree && areUsed ? {} : { daysOffNote: NOT_FREE }),
    ...(sent.moveUp && !hasMovedUp ? { moveUpNote: NOT_UP } : {}),
  });
}
const NOT_UP =
  'Nothing moved up: no day is empty because its work was done early, all that is left comes back and waits its time, or filling the day would give other work a later one. For a day that they name there is `move`.';

export async function readPlan(input: unknown, { projectId, next }: ToolCore): Promise<string> {
  const { itemId } = ChangeInputSchema.pick({ itemId: true }).parse(input);
  const now = await getNow();
  const item = await requirePlan(projectId, itemId ?? next.work?.itemId, now.today);
  const plan = planAtWork(planNow(item.data, now), await getWork(item.id));
  return JSON.stringify(describe(item, plan, now));
}

const plansOf = async (projectId: string): Promise<SavedPlan[]> =>
  (await getItemsWithData<Plan>({ kind, projectId })).flatMap((item) =>
    item.data ? [{ ...item, data: item.data }] : [],
  );

/** The plan a tool means: the one named, else the only one it can be. */
async function requirePlan(
  projectId: string,
  itemId: string | undefined,
  today: string,
): Promise<SavedPlan> {
  if (itemId) {
    const item = await getItemWithData<Plan>(itemId);
    if (item?.data && item.kind === kind && item.projectId === projectId) {
      return { ...item, data: item.data };
    }
    throw new Error(`There is no such study plan in this project: ${itemId}.`);
  }
  const all = (await plansOf(projectId)).toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const [latest] = all;
  if (!latest) throw new Error('This project has no study plan yet. Use study_plan_make.');
  const current = all.filter(({ data }) => !isPlanOver(data, today));
  if (current.length > 1) {
    const names = current.map((p) => `${JSON.stringify(p.title)} (${p.id})`).join(', ');
    throw new Error(`This project has several study plans. Give itemId, one of: ${names}.`);
  }
  return current[0] ?? latest;
}

/** As Fairuz compares the names of items. */
const named = (title: string) => title.trim().toLocaleLowerCase();
const nameIsTaken = (title: string, itemId?: string) =>
  `This project has a study plan called ${JSON.stringify(title)}${itemId ? ` (${itemId})` : ''}. Pass its itemId to make that one again, or give this one a title that tells them apart.`;
async function requireNewName(projectId: string, title: string): Promise<void> {
  const other = (await plansOf(projectId)).find((plan) => named(plan.title) === named(title));
  if (other) throw new Error(nameIsTaken(title, other.id));
}

// --- What it sends, as it is saved ---

interface SentPages {
  resourceId?: string;
  pageFrom?: number;
  pageTo?: number;
}
/** The pages somebody names, null for none. `fallback` is the file when they name no file. */
type PagesOf = (sent: SentPages, fallback: string | null) => PlanPages | null;

async function pagesOf(projectId: string): Promise<PagesOf> {
  const [files, names] = [await getFiles(projectId), await getPageNames(projectId)];
  return ({ resourceId, pageFrom: from, pageTo: to = from }, fallback) => {
    if (!from || !to) return null;
    const id = resourceId ?? fallback ?? (files.length === 1 ? files[0]!.id : null);
    const file = files.find((f) => f.id === id);
    if (!file) {
      throw new Error(
        id
          ? `Resource not found in project: ${id}`
          : 'Give resourceId with pageFrom: this project has several files.',
      );
    }
    const last = lastPageOf(names, file.id);
    // Not counted yet means nothing to check against.
    if (to < from || (last > 0 && to > last)) {
      throw new Error(
        `Pages ${from}-${to} are not in ${JSON.stringify(file.title)}, which has ${last} pages.`,
      );
    }
    return { resourceId: file.id, from, to };
  };
}

/** 0 when nobody has counted them. */
function lastPageOf(names: PageNames, fileId: string): number {
  const has = (page: number) => names(fileId, page) !== null;
  let [last, beyond] = [0, 1];
  while (has(beyond)) [last, beyond] = [beyond, beyond * 2];
  while (beyond - last > 1) {
    const middle = Math.floor((last + beyond) / 2);
    if (has(middle)) last = middle;
    else beyond = middle;
  }
  return last;
}

function topicsFrom(sent: readonly SentTopic[], pages: PagesOf): PlanTopic[] {
  const ids = new Set<string>();
  return sent.map(({ resourceId, pageFrom, pageTo, ...topic }) => {
    if (ids.has(topic.id)) throw new Error(`Two topics have the id ${topic.id}.`);
    ids.add(topic.id);
    const own = pages({ resourceId, pageFrom, pageTo }, null);
    return { ...topic, pages: own, check: null, said: '' };
  });
}

/**
 * Steps keep the id of the one that read the same, or that stood in their place and was done in the
 * same way: by it the learner stays at it.
 */
function stepsFrom(
  sent: readonly SentStep[],
  file: string | null,
  pages: PagesOf,
  was: readonly PlanStep[] = [],
): PlanStep[] {
  if (sent.filter((step) => step.kind === 'quiz').length > 1) {
    throw new Error('A part has one quiz step: make another part for a second quiz.');
  }
  const left = new Map(was.map((step) => [step.id, step]));
  const take = (step: PlanStep | undefined) => (step && left.delete(step.id) ? step.id : null);
  const same = sent.map(({ kind: how, text }) =>
    take([...left.values()].find((step) => step.kind === how && step.text === text)),
  );
  return sent.map(({ resourceId, pageFrom, pageTo, ...step }, i) => ({
    id: same[i] ?? take(was[i]?.kind === step.kind ? was[i] : undefined) ?? newId('step'),
    ...step,
    pages: pages({ resourceId, pageFrom, pageTo }, file),
  }));
}

/** How something waits, as it is saved. Null is its place in the plan. */
const savedWait = (
  wait: number | null,
  addedOn: string,
): Pick<PlanItem, 'again' | 'waitDays' | 'addedOn'> =>
  wait === null ? { again: false } : { again: true, waitDays: wait, addedOn };

/** A part as it is saved. One that comes back is there once for each time. */
function partsFrom(
  { resourceId, pageFrom, pageTo, topicId, steps, daysLater, daysBeforeExam, ...sent }: SentPart,
  topics: readonly PlanTopic[],
  pages: PagesOf,
  today: string,
): PlanItem[] {
  const topic = topicId ? topics.find((t) => t.id === topicId) : null;
  if (topicId && !topic) {
    throw new Error(`Part ${JSON.stringify(sent.title)} names an unknown topic: ${topicId}.`);
  }
  const file = topic?.pages?.resourceId ?? null;
  const own =
    pages({ resourceId, pageFrom, pageTo }, file) ??
    (sent.kind === 'read' ? (topic?.pages ?? null) : null);
  const waits = sent.atEnd || daysLater.length === 0 ? [null] : daysLater;
  return waits.map((wait, i) => ({
    ...sent,
    id: newId('part'),
    topicId: topic?.id ?? null,
    pages: own,
    // The later ones are laid out when they are started, by how this one went.
    steps: i === 0 ? stepsFrom(steps, own?.resourceId ?? file, pages) : [],
    ...savedWait(wait, today),
    ...(daysBeforeExam ? { daysBeforeExam } : {}),
    quizId: null,
    date: null,
    pinned: false,
    onFreeDay: false,
    leftOut: false,
    doneOn: null,
    plannedFor: null,
    movedFrom: null,
  }));
}

/**
 * All parts in the order they were sent, with the first of the times that something comes back. The
 * others go behind the rest of its topic, which would wait for them.
 */
function inTurn(parts: readonly PlanItem[][]): PlanItem[] {
  return parts.flatMap((part) => {
    const [first] = part;
    if (!first?.topicId) return part;
    const ofTopic = parts.filter(([one]) => one?.topicId === first.topicId);
    return [first, ...(ofTopic.at(-1) === part ? ofTopic.flatMap((one) => one.slice(1)) : [])];
  });
}

/** Of more than that the answer would be cut, and it would take a while to put them on days. */
function requireFew(count: number): void {
  if (count <= MAX_ITEMS) return;
  throw new Error(
    `The plan would have ${count} parts, with one for each time that something comes back. ${MAX_ITEMS} is the most.`,
  );
}

function freshPlan(sent: MakeInput, pages: PagesOf, today: string, replyId: string): PlanCore {
  const time = {
    exam: sent.exam,
    minutes: sent.minutesPerDay,
    weekdays: weekdayNumbers(sent.weekdays ?? PLAN_WEEKDAYS),
  };
  const topics = topicsFrom(sent.topics, pages);
  const states = Object.fromEntries(sent.topics.map((t) => [t.id, t.state]));
  const items = inTurn(sent.parts.map((part) => partsFrom(part, topics, pages, today)));
  requireFew(items.length);
  return {
    goal: sent.goal,
    scope: sent.scope,
    ...time,
    topics,
    items,
    plannedAround: [],
    made: { ...time, daysOff: [], daysBrought: [], states, replyId },
  };
}

// --- Making it again ---

/** As far as the learner has seen it. What is put right in the same reply nobody has. */
const seenBy = (saved: Plan | null, replyId: string) => {
  const isUnseen = saved?.made?.replyId === replyId;
  return { isUnseen, seen: isUnseen ? saved?.change?.before : saved };
};

/** Put right in the reply that made it. Days are another matter: other plans have moved for those. */
const passesUnseen = (saved: Plan, { daysOff, daysOn }: ChangeInput, replyId: string) =>
  seenBy(saved, replyId).isUnseen && daysOff.length + daysOn.length === 0;
/** Nobody hears of a change to what nobody has seen. */
function asIfMadeSo({ change, items }: Plan, after: Plan): Plan {
  const from = new Map(items.map(({ id, movedFrom }) => [id, movedFrom]));
  return {
    ...after,
    change,
    items: after.items.map((item) => ({ ...item, movedFrom: from.get(item.id) ?? null })),
  };
}

/** What making it does to the days they keep free, beside what is so already. */
function daysOf(
  saved: Plan | null,
  daysOff: readonly string[],
  { today, freeDays }: Now,
  replyId: string,
) {
  const { seen } = seenBy(saved, replyId);
  const { daysBrought: brought = [], daysOff: sentBefore = [] } = saved?.made ?? {};
  return {
    // One that was sent before and is not free any more: the learner uses it again since.
    free: daysOff.filter((day) => freeDays.includes(day) || !sentBefore.includes(day)),
    // No longer sent, though the tutor knew of it. Only one that the plan had brought itself.
    use: brought.filter(
      (day) => day >= today && !daysOff.includes(day) && (!seen?.exam || day < seen.exam),
    ),
  };
}

interface Making {
  daysOff: readonly string[];
  /** Kept free from now on, and used again. */
  kept: readonly string[];
  used: readonly string[];
  before: Now;
  now: Now;
  begun: ReadonlySet<string>;
  replyId: string;
}

/** The plan with what happened to the old one since, on its days. */
function madeAgain(
  saved: Plan | null,
  fresh: PlanCore,
  { daysOff, kept, used, before, now, begun, replyId }: Making,
): Plan {
  const { isUnseen } = seenBy(saved, replyId);
  const broughtBefore = saved?.made?.daysBrought ?? [];
  const daysBrought = daysOff.filter(
    (day) => kept.includes(day) || (broughtBefore.includes(day) && now.freeDays.includes(day)),
  );
  const old = saved && (isUnseen ? withDaysTakenBack(saved, now) : planNow(saved, before));
  // Of a day that only the first version changed, nobody ever hears.
  const first = daysToUndo((isUnseen && saved?.change) || { actions: [] });
  const actions: PlanAction[] = [
    ...kept.flatMap((day) => (first.free.includes(day) ? [] : [{ kind: 'day_off' as const, day }])),
    ...used.flatMap((day) => (first.use.includes(day) ? [] : [{ kind: 'day_on' as const, day }])),
  ];
  let change: PlanChange | null = null;
  if (old && !isUnseen) {
    const redone = [{ kind: 'redone' as const }, ...actions];
    change = { by: 'tutor', actions: redone, nowOut: [], nowIn: [], before: planItself(old) };
  } else if (old?.change) {
    change = { ...old.change, actions: [...old.change.actions, ...actions] };
  }
  const made = fresh.made && { ...fresh.made, daysOff: [...daysOff], daysBrought };
  const sent = { ...fresh, made };
  const plan = old ? redoPlan(old, sent, now.today, kept, begun) : sent;
  const plannedAround = now.freeDays.filter((day) => day >= now.today);
  return { ...withEarlySettled(schedulePlan(plan, now)), plannedAround, change };
}

// --- Changing it ---

/** Work still to do on this day. */
const hasWorkOn = ({ items }: PlanCore, day: string) =>
  items.some((i) => !i.doneOn && !i.leftOut && i.date === day);

function editsOf(
  plan: Plan,
  sent: ChangeInput,
  pages: PagesOf,
  { today, freeDays }: Now,
): AnyPlanEdit[] {
  const newTopics = topicsFrom(sent.addTopics, pages);
  const topics = [...plan.topics, ...newTopics];
  const parts = sent.addParts.map((part) => partsFrom(part, topics, pages, today));
  // The place and the day are those of the first time.
  const asked = new Map(parts.map(([first], i) => [first!.id, sent.addParts[i]!]));
  const added = inTurn(parts).map((item) => {
    const { after, day } = asked.get(item.id) ?? {};
    return { item, after, day };
  });
  if (added.length > 0) requireFew(plan.items.length + added.length);
  if (newTopics.length > 0 && added.length === 0) {
    throw new Error('New topics need parts: add what to do on them in addParts.');
  }
  const changes = sent.change.map((change) => {
    const { partId, resourceId, pageFrom, pageTo, steps, daysLater, ...to } = change;
    const item = plan.items.find((i) => i.id === partId);
    if (!item) throw new Error(`No part ${partId} in this plan.`);
    const topic = topics.find((t) => t.id === item.topicId);
    const file = item.pages?.resourceId ?? topic?.pages?.resourceId ?? null;
    const own = pages({ resourceId, pageFrom, pageTo }, file);
    return {
      kind: 'change' as const,
      itemId: partId,
      to: {
        ...to,
        ...(own ? { pages: own } : {}),
        ...(daysLater === undefined ? {} : savedWait(daysLater, item.addedOn ?? today)),
        ...(steps ? { steps: stepsFrom(steps, own?.resourceId ?? file, pages, item.steps) } : {}),
      },
    };
  });
  const isFree = (day: string) => freeDays.includes(day);
  const off = inOrder(sent.daysOff.filter((day) => !isFree(day)));
  // Of one that is free already, this is about what they had put there.
  const cleared = inOrder(sent.daysOff.filter((day) => isFree(day) && hasWorkOn(plan, day)));
  const on = inOrder(sent.daysOn.filter(isFree));
  return [
    {
      kind: 'settings',
      goal: sent.goal,
      scope: sent.scope,
      exam: sent.exam,
      minutes: sent.minutesPerDay,
      weekdays: sent.weekdays && weekdayNumbers(sent.weekdays),
    },
    ...(off.length + cleared.length + on.length > 0
      ? [{ kind: 'free_days' as const, off, cleared, on }]
      : []),
    ...changes,
    ...addEdits(added, newTopics),
    ...sent.topicStates.flatMap(({ topicId, state, note, said }): PlanEdit[] => {
      const now = topics.find(({ id }) => id === topicId)?.state;
      return [
        // Without a topic it has to hear so.
        ...(state || note !== undefined || !now
          ? [{ kind: 'topic_state' as const, topicId, state: state ?? now ?? 'new', note }]
          : []),
        ...(said === undefined ? [] : [{ kind: 'said' as const, topicId, said }]),
      ];
    }),
    ...(sent.leaveOut.length > 0 ? [{ kind: 'leave_out' as const, itemIds: sent.leaveOut }] : []),
    ...(sent.putBack.length > 0 ? [{ kind: 'put_back' as const, itemIds: sent.putBack }] : []),
    ...sent.done.map((itemId) => ({ kind: 'done' as const, itemId, done: true })),
    // Also into the day of what is ticked off with it.
    ...(sent.moveUp ? [{ kind: 'move_up' as const }] : []),
    ...sent.linkQuizzes.map(({ partId: itemId, quizId }) => ({
      kind: 'link_quiz' as const,
      itemId,
      quizId,
    })),
    // Last, so a day chosen by name stays whatever else changed.
    ...[...sent.move, ...added.map(({ item, day }) => ({ partId: item.id, day }))].flatMap(
      ({ partId, day }) => (day ? [{ kind: 'move' as const, itemIds: [partId], day }] : []),
    ),
  ];
}

/** Fairuz looks at the quiz of what there is to do, and what is left out is not that. */
function requireParts({ items }: Plan, { linkQuizzes }: ChangeInput): void {
  for (const { partId } of linkQuizzes) {
    const item = items.find(({ id }) => id === partId);
    if (!item?.leftOut || item.doneOn) continue;
    throw new Error(
      `Part ${partId} is left out of the plan, so it has no quiz to take. Put it back with putBack, or link the quiz to another part.`,
    );
  }
}

/** One edit for all new parts with the same place, in the order they were sent. */
function addEdits(
  added: readonly { item: PlanItem; after?: string }[],
  topics: PlanTopic[],
): PlanEdit[] {
  return [...Map.groupBy(added, ({ after }) => after)].map(([after, parts], i) => ({
    kind: 'add',
    topics: i === 0 ? topics : [],
    items: parts.map(({ item }) => item),
    after,
  }));
}
