import { daysAhead, daysEmptied, withEarlySettled } from './ahead';
import type { Now } from './days';
import {
  daysUsedAgain,
  hasNoDays,
  isPlanOver,
  isWorse,
  missedItems,
  namesWithoutDay,
  type PlanAction,
  type PlanChange,
  type PlanCore,
  type PlanEdit,
  type PlanItem,
  PlanItemSchema,
  type PlanTopic,
  stepsOf,
  type Plan,
  waitOf,
} from './plan';
import { keepOrder, schedulePlan } from './schedule';

/** A change that cannot be made, in words the tutor can act on. */
export class PlanEditError extends Error {}

/**
 * The quiz of an item was taken. `check` is null when that says nothing about its topic: part of it
 * could not be marked.
 */
export interface QuizTaken {
  kind: 'quiz_result';
  itemId: string;
  quizId: string;
  /** When it was taken. */
  day: string;
  check: PlanTopic['check'];
  passed: boolean;
  /** This sitting is in the plan already, with other marks: whether it is ticked off is theirs by now. */
  isCounted: boolean;
}

/**
 * With what else the tutor changes, days are kept free from now on, or used again. They are no plan's
 * own, and `Now` has it already.
 */
export interface FreeDaysEdit {
  kind: 'free_days';
  /** Kept free. */
  off: readonly string[];
  /** Free already, and what the learner had put there since goes elsewhere. */
  cleared: readonly string[];
  /** Used again. */
  on: readonly string[];
}

export type AnyPlanEdit = PlanEdit | QuizTaken | FreeDaysEdit;

/** The plan alone, as it is kept to go back to. */
export function planItself({ change: _change, ...plan }: Plan): PlanCore {
  return plan;
}

function requireItems(plan: PlanCore, ids: readonly string[]): PlanItem[] {
  return ids.map((id) => {
    const item = plan.items.find((i) => i.id === id);
    if (!item) throw new PlanEditError(`No item ${id} in this plan.`);
    return item;
  });
}

/**
 * What a change calls some items: their topic when it is all of one, else the first by title and
 * how many more there are.
 */
function nameOf(plan: PlanCore, items: readonly PlanItem[]): { name: string; more: number } {
  const [first] = items;
  if (!first) return { name: '', more: 0 };
  const topic = plan.topics.find((t) => t.id === first.topicId);
  const whole = items.length > 1 && items.every((i) => i.topicId === first.topicId);
  return whole && topic
    ? { name: topic.title, more: 0 }
    : { name: first.title, more: items.length - 1 };
}

/**
 * What is still to come back to the topic of a new part once that is done: behind the other work there is
 * to do on it, and of what comes back in the order of the waits, as a short one after a long one is late.
 */
function comingAfter(items: readonly PlanItem[], added: PlanItem): PlanItem[] {
  const isOpen = ({ doneOn, leftOut }: PlanItem) => !doneOn && !leftOut;
  const ofTopic = items.filter((one) => added.topicId !== null && one.topicId === added.topicId);
  const lastWork = ofTopic.findLastIndex((one) => !one.again && isOpen(one));
  return ofTopic
    .slice(lastWork + 1)
    .filter((one) => one.again && !one.doneOn && (!added.again || waitOf(one) > waitOf(added)));
}

/**
 * With new work after the one that has the id `after`, else behind the other work on its topic. What is
 * still to come back to that goes behind it: new work would have to wait for it.
 */
function withNew(
  items: readonly PlanItem[],
  added: readonly PlanItem[],
  after: string | undefined,
): PlanItem[] {
  if (after) {
    const place = items.findIndex((one) => one.id === after) + 1;
    const { doneOn, date } = items[place - 1]!;
    const before = items.slice(0, place);
    const isLater = (one: PlanItem) => (one.date ?? '9') > (doneOn ?? date ?? '');
    const later = new Set(added.flatMap((item) => comingAfter(before, item)).filter(isLater));
    const rest = before.filter((one) => !later.has(one));
    return [...rest, ...added, ...later, ...items.slice(place)];
  }
  const next = [...items];
  for (const item of added) {
    const [first] = comingAfter(items, item);
    next.splice(first ? next.indexOf(first) : next.length, 0, item);
  }
  return next;
}

interface Step {
  plan: PlanCore;
  actions: PlanAction[];
  /** The days have to be worked out again. */
  reschedule: boolean;
}

function patchItems(
  plan: PlanCore,
  ids: readonly string[],
  patch: (item: PlanItem) => Partial<PlanItem>,
): PlanCore {
  const wanted = new Set(ids);
  return {
    ...plan,
    items: plan.items.map((i) => (wanted.has(i.id) ? { ...i, ...patch(i) } : i)),
  };
}

function applyOne(
  plan: PlanCore,
  edit: Exclude<AnyPlanEdit, { kind: 'undo' | 'dismiss' }>,
  now: Now,
): Step {
  const { today } = now;
  const same: Step = { plan, actions: [], reschedule: false };
  switch (edit.kind) {
    case 'settings': {
      const actions: PlanAction[] = [];
      const next = { ...plan };
      if (edit.goal !== undefined) next.goal = edit.goal;
      if (edit.scope !== undefined) next.scope = edit.scope;
      if (edit.exam !== undefined && edit.exam !== plan.exam) {
        if (edit.exam && edit.exam <= today) {
          throw new PlanEditError(`The exam day ${edit.exam} is not after today, ${today}.`);
        }
        next.exam = edit.exam;
        actions.push({ kind: 'exam', day: edit.exam });
      }
      if (edit.minutes !== undefined && edit.minutes !== plan.minutes) {
        next.minutes = edit.minutes;
        actions.push({ kind: 'minutes', minutes: edit.minutes });
      }
      if (edit.weekdays !== undefined) {
        const weekdays = [...new Set(edit.weekdays)].toSorted((a, b) => a - b);
        if (weekdays.join() !== plan.weekdays.join()) {
          next.weekdays = weekdays;
          actions.push({ kind: 'weekdays', weekdays });
        }
      }
      return { plan: next, actions, reschedule: actions.length > 0 };
    }
    case 'free_days': {
      const off = new Set<string | null>([...edit.off, ...edit.cleared]);
      return {
        plan: {
          ...plan,
          // Work the learner had put on one of those days has to go somewhere too.
          items: plan.items.map((i) => (off.has(i.date) ? { ...i, pinned: false } : i)),
        },
        actions: [
          ...dayActions(edit.off, []),
          ...edit.cleared.map((day) => ({ kind: 'day_off' as const, day, wasFree: true })),
          ...dayActions([], edit.on),
        ],
        reschedule: true,
      };
    }
    case 'move': {
      const items = requireItems(plan, edit.itemIds);
      if (edit.day < today) throw new PlanEditError(`${edit.day} has passed.`);
      if (plan.exam && edit.day >= plan.exam) {
        throw new PlanEditError(`${edit.day} is not before the exam on ${plan.exam}.`);
      }
      // Nothing makes room for it, so that day can end up longer than usual. One that is kept free
      // stays free, for all else.
      const next = patchItems(plan, edit.itemIds, ({ date, plannedFor }) => ({
        plannedFor: edit.day < (plannedFor ?? date ?? '') ? (plannedFor ?? date) : null,
        date: edit.day,
        pinned: true,
        onFreeDay: now.freeDays.includes(edit.day),
        leftOut: false,
        movedFrom: null,
      }));
      return {
        plan: next,
        // Whether later steps have to follow is known once every edit is in.
        actions: [{ kind: 'moved', ...nameOf(plan, items), day: edit.day, later: false }],
        reschedule: false,
      };
    }
    case 'leave_out': {
      const items = requireItems(plan, edit.itemIds);
      return {
        plan: patchItems(plan, edit.itemIds, () => ({ leftOut: true, date: null, pinned: false })),
        actions: [{ kind: 'left_out', name: nameOf(plan, items).name }],
        // Only what had a day frees time for something else.
        reschedule: items.some((i) => i.date !== null),
      };
    }
    case 'put_back': {
      const items = requireItems(plan, edit.itemIds);
      return {
        plan: patchItems(plan, edit.itemIds, () => ({ leftOut: false })),
        actions: [{ kind: 'put_back', name: nameOf(plan, items).name }],
        reschedule: true,
      };
    }
    case 'done': {
      const [item] = requireItems(plan, [edit.itemId]);
      if (Boolean(item?.doneOn) === edit.done) return same;
      const next = patchItems(plan, [edit.itemId], () => ({
        doneOn: edit.done ? today : null,
        movedFrom: null,
      }));
      if (item?.kind !== 'read') return { ...same, plan: next };
      // Read, and not asked about yet; or not read after all.
      const [from, to] = edit.done
        ? (['new', 'unchecked'] as const)
        : (['unchecked', 'new'] as const);
      const otherRead = next.items.some(
        (i) => i.topicId === item.topicId && i.kind === 'read' && i.id !== item.id && i.doneOn,
      );
      if (!edit.done && otherRead) return { ...same, plan: next };
      return {
        ...same,
        plan: {
          ...next,
          topics: next.topics.map((t) =>
            t.id === item.topicId && t.state === from ? { ...t, state: to } : t,
          ),
        },
      };
    }
    case 'topic_state': {
      const topic = plan.topics.find((t) => t.id === edit.topicId);
      if (!topic) throw new PlanEditError(`No topic ${edit.topicId} in this plan.`);
      const note = edit.note ?? (edit.state === topic.state ? topic.note : '');
      const topics = plan.topics.map((t) =>
        t.id === topic.id ? { ...t, state: edit.state, note } : t,
      );
      const open = plan.items.filter((i) => i.topicId === topic.id && !i.doneOn);
      // A solid topic needs no more work; one that turns out not to be gets its work back.
      // Also when a quiz already made it solid, which leaves the rest of the work in.
      const solid = edit.state === 'solid';
      const lostSolid = !solid && topic.state === 'solid';
      const toChange = open.filter((i) => (solid ? !i.leftOut : lostSolid && i.leftOut));
      // Nothing new to say or do, so the last change can still be undone.
      if (edit.state === topic.state && note === topic.note && toChange.length === 0) return same;
      const next = patchItems(
        { ...plan, topics },
        toChange.map((i) => i.id),
        () => ({ leftOut: solid, date: null, pinned: false }),
      );
      return {
        plan: next,
        actions: [{ kind: 'topic_state', topicId: topic.id, name: topic.title, state: edit.state }],
        reschedule: toChange.length > 0,
      };
    }
    case 'said': {
      if (!plan.topics.some(({ id }) => id === edit.topicId)) {
        throw new PlanEditError(`No topic ${edit.topicId} in this plan.`);
      }
      const topics = plan.topics.map((t) =>
        t.id === edit.topicId ? { ...t, said: edit.said } : t,
      );
      return { ...same, plan: { ...plan, topics } };
    }
    case 'quiz_result': {
      const { check, passed } = edit;
      const [item] = requireItems(plan, [edit.itemId]);
      if (!item) return same;
      // With steps after the quiz, the item is not done yet.
      const steps = stepsOf(item);
      const quiz = steps.findLastIndex((step) => step.kind === 'quiz');
      const isOver = quiz === -1 || quiz === steps.length - 1;
      const next = patchItems(plan, [item.id], () => ({
        quizId: edit.quizId,
        ...(edit.isCounted || item.doneOn || !isOver
          ? {}
          : { doneOn: edit.day, leftOut: false, movedFrom: null }),
      }));
      if (!check) return { ...same, plan: next };
      // A result that is already in, sent again, does not undo what the learner said since.
      const isIn = (topic: PlanTopic) => JSON.stringify(topic.check) === JSON.stringify(check);
      const tested = new Set(
        plan.topics.filter((t) => t.id === item.topicId && !isIn(t)).map((t) => t.id),
      );
      const topics = next.topics.map((t): PlanTopic =>
        tested.has(t.id) ? { ...t, state: passed ? 'solid' : 'shaky', check, note: '' } : t,
      );
      // Passing keeps the rest of the work: coming back to it later is what makes it last. Failing
      // brings back what was left out when the topic was solid.
      const reopened = passed
        ? []
        : plan.topics.filter(
            (t) =>
              tested.has(t.id) &&
              t.state === 'solid' &&
              next.items.some((i) => i.topicId === t.id && i.leftOut && !i.doneOn),
          );
      const back = next.items.filter(
        (i) => i.leftOut && !i.doneOn && reopened.some((t) => t.id === i.topicId),
      );
      return {
        plan: patchItems(
          { ...next, topics },
          back.map((i) => i.id),
          () => ({ leftOut: false }),
        ),
        actions: reopened.map((t) => ({ kind: 'put_back', name: t.title })),
        reschedule: back.length > 0,
      };
    }
    case 'link_quiz':
      requireItems(plan, [edit.itemId]);
      return {
        ...same,
        plan: patchItems(plan, [edit.itemId], () => ({ quizId: edit.quizId })),
      };
    case 'change': {
      const [saved] = requireItems(plan, [edit.itemId]);
      if (!saved) return same;
      // Parsed, so that the same steps sent again compare as the same.
      const item = PlanItemSchema.parse(saved);
      const next = PlanItemSchema.parse({ ...item, ...edit.to });
      if (JSON.stringify(next) === JSON.stringify(item)) return same;
      const longer = next.minutes !== item.minutes;
      const waits = next.again !== item.again || waitOf(next) !== waitOf(item);
      // Laying out how to do it, or saying why, leaves the plan as the learner knows it.
      const isNews =
        longer ||
        waits ||
        next.title !== item.title ||
        JSON.stringify(next.pages) !== JSON.stringify(item.pages) ||
        (item.steps.length > 0 && JSON.stringify(next.steps) !== JSON.stringify(item.steps));
      return {
        plan: patchItems(plan, [item.id], () => edit.to),
        actions: isNews ? [{ kind: 'changed', name: next.title }] : [],
        reschedule: (longer || waits) && !item.doneOn,
      };
    }
    case 'add': {
      const known = new Set(plan.topics.map((t) => t.id));
      if (edit.after) requireItems(plan, [edit.after]);
      return {
        plan: {
          ...plan,
          topics: [...plan.topics, ...edit.topics.filter((t) => !known.has(t.id))],
          items: withNew(plan.items, edit.items, edit.after),
        },
        actions: [{ kind: 'added', name: nameOf(plan, edit.items).name }],
        reschedule: true,
      };
    }
    case 'move_up': {
      // A day that they wanted left empty only when there is no other to fill.
      const next = [plan, { ...plan, leftEmpty: undefined }].find(
        (p) => daysEmptied(p, now).length > 0,
      );
      if (!next) return same;
      return { plan: next, actions: [{ kind: 'moved_up' }], reschedule: true };
    }
    case 'stay': {
      const leftEmpty = (plan.leftEmpty ?? []).filter((day) => day >= today);
      return { ...same, plan: { ...plan, leftEmpty: [...leftEmpty, ...daysAhead(plan, now)] } };
    }
    case 'catch_up': {
      const missed = missedItems(plan, now);
      const again = daysUsedAgain(plan, now);
      // One without any days gets them now, which is not a change to explain.
      if (missed.length + again.length === 0) return { ...same, reschedule: hasNoDays(plan) };
      const isLate = missed.some((item) => wasLeft(item, now));
      const freed = missed.flatMap(({ date }) => (date! >= today ? [date!] : []));
      return {
        plan: patchItems(
          plan,
          missed.map((i) => i.id),
          () => ({ pinned: false }),
        ),
        actions: [
          ...(isLate ? [{ kind: 'caught_up' as const, moved: false }] : []),
          ...dayActions([...new Set(freed)].toSorted(), again),
        ],
        reschedule: true,
      };
    }
  }
}

/** Work left on up to so many days just goes on to new ones. After more, they are asked. */
const DAYS_MOVED_UNASKED = 2;

/** Work on a day that has passed, but for what was moved off it when they kept it free. */
const wasLeft = ({ date, pinned, onFreeDay }: PlanItem, { today, freeDays }: Now): boolean =>
  date !== null && date < today && (!freeDays.includes(date) || (pinned && onFreeDay));

const dayActions = (off: readonly string[], on: readonly string[]): PlanAction[] => [
  ...off.map((day) => ({ kind: 'day_off' as const, day })),
  ...on.map((day) => ({ kind: 'day_on' as const, day })),
];

/** What they said of empty days before a change or since holds when it is undone. */
const leftEmptyIn = (...plans: readonly PlanCore[]): string[] | undefined => {
  const days = new Set(plans.flatMap((plan) => plan.leftEmpty ?? []));
  return days.size > 0 ? [...days] : undefined;
};

function undo(plan: Plan, begun: ReadonlySet<string>): Plan {
  const { change } = plan;
  if (!change) return plan;
  const { before } = change;
  const redone = change.actions.some((a) => a.kind === 'redone');
  const now = new Map(plan.items.map((i) => [i.id, i]));
  // A plan made again can use an id for another topic, so the title has to match too.
  const matching = (topics: readonly PlanTopic[], topic: PlanTopic | undefined) =>
    topics.find((t) => t.id === topic?.id && t.title === topic.title) ??
    topics.find((t) => t.title === topic?.title);
  // A state goes back only where this change set it and nothing, such as a quiz, has since.
  const undoes = (was: PlanTopic, current: PlanTopic) =>
    (redone ||
      change.actions.some(
        (a) => a.kind === 'topic_state' && a.topicId === was.id && a.state === current.state,
      )) &&
    JSON.stringify(was.check) === JSON.stringify(current.check);
  // Undoing where work goes does not undo work done since, also when the change had added it.
  const items = before.items.map((item) => {
    const current = now.get(item.id);
    return current
      ? {
          ...item,
          doneOn: current.doneOn,
          quizId: current.quizId ?? item.quizId,
          // Laid out since, for work that had no steps.
          ...(item.steps.length === 0 && current.steps.length > 0
            ? { steps: current.steps, why: current.why }
            : {}),
        }
      : item;
  });
  const had = new Map(before.items.map((i) => [i.id, i]));
  const extra = plan.items.flatMap((item) => {
    if ((!item.doneOn && !begun.has(item.id)) || had.has(item.id)) return [];
    const topic = plan.topics.find((t) => t.id === item.topicId);
    return [{ ...item, topicId: matching(before.topics, topic)?.id ?? null }];
  });
  const all = [...items, ...extra];
  const readSince = (topic: PlanTopic) =>
    all.some(
      (i) => i.topicId === topic.id && i.kind === 'read' && i.doneOn && !had.get(i.id)?.doneOn,
    );
  return {
    ...before,
    leftEmpty: leftEmptyIn(before, plan),
    items: all,
    topics: before.topics.map((was) => {
      const current = matching(plan.topics, was);
      // What they said is no part of a change.
      const t = current ? { ...was, said: current.said } : was;
      if (current && !undoes(t, current)) {
        return { ...t, state: current.state, check: current.check, note: current.note };
      }
      return redone && t.state === 'new' && readSince(t) ? { ...t, state: 'unchecked' } : t;
    }),
    change: null,
  };
}

/**
 * The plan once days are used again that its last change kept free, or the other way round. That is no
 * change of the plan, and can come from anywhere. Where it is all that the change was about, work is
 * where it stood before, and nothing else goes back. Where the tutor changed more with it, such as the
 * exam, that stays, and so does its Undo. That counts too once the day has passed.
 */
export function withDaysTakenBack(plan: Plan, now: Now): Plan {
  const { change } = plan;
  if (!change) return plan;
  const isFree = (day: string) => now.freeDays.includes(day);
  const holds = (action: PlanAction): boolean => {
    if (action.kind === 'day_off') return isFree(action.day);
    return action.kind !== 'day_on' || !isFree(action.day);
  };
  const actions = change.actions.filter(holds);
  if (actions.length === change.actions.length) return plan;
  const was = new Map(change.before.items.map((item) => [item.id, item]));
  const back = (which: (before: PlanItem, item: PlanItem) => boolean) =>
    plan.items.map((item) => {
      const before = was.get(item.id);
      // What they took the tick off since needs a day from now on, and not the one it was done on.
      if (!before || (before.doneOn && !item.doneOn) || !which(before, item)) return item;
      const { date, pinned, onFreeDay, movedFrom } = before;
      return { ...item, date, pinned, onFreeDay, movedFrom };
    });
  if (actions.every(isWorkedOut)) {
    const { plannedAround } = change.before;
    const leftEmpty = leftEmptyIn(change.before, plan);
    const all = back(() => true);
    const isAhead = !all.some((i) => !i.doneOn && !i.leftOut && i.date && i.date < now.today);
    if (isAhead && actions.every(({ kind }) => kind === 'caught_up')) {
      return { ...plan, plannedAround, leftEmpty, items: all, change: null };
    }
    // Where it stood can have passed, or be on another day that is free by now. Then this one is used
    // like any that is not free any more, and only what they had put somewhere themselves goes back.
    const items = back(
      ({ date, pinned }, { doneOn, leftOut, pinned: isPinned }) =>
        pinned &&
        date !== null &&
        date >= now.today &&
        !isFree(date) &&
        !isPinned &&
        !doneOn &&
        !leftOut,
    );
    return {
      ...plan,
      leftEmpty,
      items,
      change: actions.length > 0 ? { ...change, actions } : null,
    };
  }
  const freed = new Set(
    change.actions.flatMap((a) => (a.kind === 'day_off' && !holds(a) ? [a.day] : [])),
  );
  // What they had put there goes back. What the tutor gave another day in the same change, left out or
  // ticked off, stays as that says.
  const items = back(
    ({ date, pinned }, item) =>
      pinned &&
      date !== null &&
      freed.has(date) &&
      !item.pinned &&
      !item.leftOut &&
      item.doneOn === null,
  );
  return { ...plan, items, change: { ...change, actions } };
}

/** What Undo put on the day of an exam or after it, since it was still ticked off then, has a day before. */
function beforeExam(plan: Plan, now: Now): Plan {
  const { exam } = plan;
  if (!exam || isPlanOver(plan, now.today)) return plan;
  const late = plan.items.filter(
    (i) => !i.doneOn && !i.leftOut && i.date !== null && i.date >= exam,
  );
  if (late.length === 0) return plan;
  return { ...schedulePlan(plan, now, new Set(late.map(({ id }) => id))), change: plan.change };
}

/** What comes of the day it is, and of the days kept free: nobody changed the plan for it. */
const isWorkedOut = ({ kind }: PlanAction): boolean =>
  kind === 'caught_up' || kind === 'day_off' || kind === 'day_on';

/** What Undo of a change does to the days kept free: they are in no plan, so `undo` has none of it. */
export const daysToUndo = ({ actions }: Pick<PlanChange, 'actions'>) => ({
  free: actions.flatMap((a) => (a.kind === 'day_on' ? [a.day] : [])),
  use: actions.flatMap((a) => (a.kind === 'day_off' && !a.wasFree ? [a.day] : [])),
});

/** Whether a change is only that. Then there is nothing to undo in the plan itself. */
export const isOnlyWorkedOut = ({ by, actions }: Pick<PlanChange, 'by' | 'actions'>): boolean =>
  by === 'app' && actions.every(isWorkedOut);

/** Nobody has to hear of a free day, or take it back, once it has passed. */
function withoutPassedDays(plan: Plan, today: string): Plan {
  const { change } = plan;
  if (!change) return plan;
  const actions = change.actions.filter(
    (a) => !((a.kind === 'day_off' || a.kind === 'day_on') && a.day < today),
  );
  if (actions.length === change.actions.length) return plan;
  return { ...plan, change: actions.length > 0 ? { ...change, actions } : null };
}

/** Whether something still to do has a worse day than it had. */
function isAnyWorse(was: PlanCore, plan: PlanCore): boolean {
  const days = new Map(was.items.map(({ id, date }) => [id, date]));
  return plan.items.some(
    (item) => !item.doneOn && isWorse(item, days.get(item.id) ?? null, item.date),
  );
}

/** With other days for what is on none it can be done on, and with work on days that are used again. */
function caughtUp(plan: Plan, now: Now): Plan {
  const again = daysUsedAgain(plan, now);
  const hasToMove = missedItems(plan, now).length > 0 || hasNoDays(plan);
  if (!hasToMove && again.length === 0) return plan;
  const next = editPlan(plan, [{ kind: 'catch_up' }], now, 'app');
  // More time is no reason to do anything later, as it would be after a day with more work than usual.
  return !hasToMove && isAnyWorse(plan, next)
    ? { ...plan, plannedAround: plan.plannedAround.filter((day) => !again.includes(day)) }
    : next;
}

/**
 * The plan as it is now: what was left on days that have passed, or that are kept free since, has other
 * days, and days that are no longer kept free are used. It is worked out whenever a plan is looked at,
 * and saved with the next change to it.
 */
export function planNow(saved: Plan, now: Now): Plan {
  const { today, freeDays } = now;
  if (isPlanOver(saved, today)) return withoutPassedDays(saved, today);
  const taken = withDaysTakenBack(saved, now);
  const plan = withoutPassedDays(taken, today);
  // First as it would be without the days ahead that are kept free since: Undo of those goes back there.
  const known = freeDays.filter((day) => day < today || plan.plannedAround.includes(day));
  const before = caughtUp(plan, { today, freeDays: known });
  const next = caughtUp(before, now);
  if (next === plan) return plan;
  const { change } = plan;
  const places = placeChanges(change && taken !== saved ? change.before : plan, next);
  // What else the tutor changed with a day that they use again is still the last change.
  if (change && taken !== saved) return { ...next, change: { ...change, ...places } };
  // One note for both, where each of them moved something that is to be told.
  const isToldOfBoth = before.change !== plan.change && next.change !== before.change;
  if (!isToldOfBoth || !before.change || !next.change) return next;
  const from = new Map(before.items.map(({ id, movedFrom }) => [id, movedFrom]));
  return {
    ...next,
    items: next.items.map((i) => ({ ...i, movedFrom: i.movedFrom ?? from.get(i.id) ?? null })),
    change: {
      ...next.change,
      ...places,
      actions: [...before.change.actions, ...next.change.actions],
    },
  };
}

/** Topics (or lone items) whose work lost, or gained, its place between two versions. */
export function placeChanges(
  before: PlanCore,
  after: PlanCore,
): Pick<PlanChange, 'nowOut' | 'nowIn'> {
  const had = new Map(before.items.map((i) => [i.id, i.date]));
  const open = after.items.filter((i) => !i.doneOn && !i.leftOut && had.has(i.id));
  return {
    nowOut: namesWithoutDay(
      after,
      open.filter((i) => had.get(i.id) && !i.date),
    ),
    nowIn: namesWithoutDay(
      before,
      open.filter(
        (i) => !had.get(i.id) && i.date && !before.items.some((b) => b.id === i.id && b.leftOut),
      ),
    ),
  };
}

/** The day an item has can still be studied on, or is kept free for all but this. */
function hasDay(plan: PlanCore, { date, pinned }: PlanItem, { today, freeDays }: Now): boolean {
  if (!date || date < today || (freeDays.includes(date) && !pinned)) return false;
  return !plan.exam || date < plan.exam;
}

/**
 * Applies edits as one change that can be undone. Anything that alters the time there is, or the
 * work, puts the rest on days again; moving an item touches only that item and the later steps of
 * its topic that would come too early.
 */
export function editPlan(
  plan: Plan,
  edits: readonly AnyPlanEdit[],
  now: Now,
  by: PlanChange['by'],
  /** The items that the learner has begun, by their ids: Undo leaves those in the plan. */
  begun: ReadonlySet<string> = new Set(),
): Plan {
  const { today } = now;
  const before = planItself(plan);
  let next = before;
  let actions: PlanAction[] = [];
  let reschedule = false;
  for (const edit of edits) {
    if (edit.kind === 'undo') {
      // Days have passed since a change made earlier: what it puts back on them moves on.
      return planNow(beforeExam(undo(plan, begun), now), now);
    }
    if (edit.kind === 'dismiss') return { ...plan, change: null };
    const step = applyOne(next, edit, now);
    next = step.plan;
    actions.push(...step.actions);
    reschedule ||= step.reschedule;
  }
  const from = new Map(before.items.map((i) => [i.id, i.date]));
  const missedBefore = missedItems(before, now);
  const missed = new Set(missedBefore.map((i) => i.id));
  const moves = edits.filter((e) => e.kind === 'move');
  const followed = new Set<string | null>();
  // The days of a plan whose exam has passed stay as they were.
  if (!isPlanOver(next, today)) {
    if (reschedule) {
      const plannedAround = now.freeDays.filter((day) => day >= today);
      next = { ...withEarlySettled(schedulePlan(next, now)), plannedAround };
    } else {
      // What is not done after all needs a day, unless the one it had is still to come.
      const unticked = new Set(
        edits.flatMap((e) => (e.kind === 'done' && !e.done ? [e.itemId] : [])),
      );
      const open = next.items.filter((i) => unticked.has(i.id) && !i.doneOn && !i.leftOut);
      const homeless = open.filter((i) => !hasDay(next, i, now)).map((i) => i.id);
      if (homeless.length > 0) next = schedulePlan(next, now, new Set(homeless));
      // It can be anywhere among the topic's steps, so those are looked at from the first one on.
      const starts = open.flatMap(({ topicId }) => {
        const first = topicId && next.items.find((i) => i.topicId === topicId && !i.leftOut);
        return first ? [first.id] : [];
      });
      const moved = new Set([...starts, ...moves.flatMap((m) => m.itemIds)]);
      const placed = new Map(next.items.map((i) => [i.id, i.date]));
      if (moved.size > 0) next = keepOrder(next, moved, now);
      for (const item of next.items) {
        if (item.date && item.date !== placed.get(item.id)) followed.add(item.topicId);
      }
    }
  }
  if (actions.length === 0) return { ...next, change: plan.change };

  const freed = new Set(edits.flatMap((e) => (e.kind === 'free_days' ? e.off : [])));
  next = {
    ...next,
    items: next.items.map((item) => {
      const was = from.get(item.id) ?? null;
      const changed = was && item.date && was !== item.date && !item.pinned;
      const afterExam = was && next.exam && was >= next.exam;
      const why = freed.has(was ?? '') || missed.has(item.id) || afterExam || !reschedule;
      return { ...item, movedFrom: changed && why ? was : null };
    }),
  };
  const allLeft = missedBefore.filter((item) => wasLeft(item, now));
  const left = new Set(allLeft.map((i) => i.id));
  const isLong = new Set(allLeft.map((i) => i.date)).size > DAYS_MOVED_UNASKED;
  const isLateMoved = next.items.some(
    ({ id, date }) => left.has(id) && date !== null && date >= today,
  );
  let move = 0;
  actions = actions.flatMap((action): PlanAction[] => {
    if (action.kind === 'caught_up') {
      return [{ ...action, moved: isLateMoved, ...(isLong && { isLong }) }];
    }
    if (action.kind !== 'moved') return [action];
    const ids = moves[move++]?.itemIds ?? [];
    const topics = next.items.flatMap((i) => (ids.includes(i.id) && i.topicId ? [i.topicId] : []));
    const later = topics.some((id) => followed.has(id));
    // New work on a day that was asked for was only added.
    return later || ids.some((id) => from.has(id)) ? [{ ...action, later }] : [];
  });
  return { ...next, change: { by, actions, ...placeChanges(before, next), before } };
}
