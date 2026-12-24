import { addDays, daysBetween, type Now } from './days';
import {
  MIN_DAYS_FOR_REVIEW,
  type PlanCore,
  type PlanItem,
  REPEAT_AFTER_DAYS,
  studyDaysOf,
  waitOf,
} from './plan';

/** How far ahead a plan without an exam may reach. */
const HORIZON_DAYS = 365;
/** Items that may be tried when the next one does not fit in what is left of a day. */
const LOOK_AHEAD = 8;
/** With an exam, how many last study days hold the final review. */
const REVIEW_DAYS = 2;
/** What is left of a wait each time that something finds no day because of it. */
const SHORTER = 3 / 4;

/**
 * The learner's day for it still stands: it has not passed and comes before the exam. It can be one
 * that they keep free: then only this is on it.
 */
function staysPinned(
  plan: PlanCore,
  item: PlanItem,
  today: string,
): item is PlanItem & { date: string } {
  if (!item.pinned || !item.date || item.date < today) return false;
  return !plan.exam || item.date < plan.exam;
}

interface Placement {
  dates: Map<string, string>;
  left: PlanItem[];
  readAhead: boolean;
}

/**
 * Puts the open items on days, leaving out the topics in `dropped`. When the next one is too long
 * for what is left of a day, a shorter one may go first: practice, quizzes and repeats of topics
 * already begun. Never a later reading or a new topic, which may rest on what is still waiting,
 * unless `readAhead`: that saves time. With `only`, every other item keeps the day it has.
 */
function place(
  plan: PlanCore,
  now: Now,
  dropped: ReadonlySet<string>,
  readAhead: boolean,
  only?: ReadonlySet<string>,
): Placement {
  const { today } = now;
  const { exam, items } = plan;
  const days = studyDaysOf(plan, now, addDays(today, HORIZON_DAYS));
  const dates = new Map<string, string>();
  const used = new Map<string, number>();
  const studiedOn = new Map<string, string>();
  const studied = (item: PlanItem, day: string) => {
    used.set(day, (used.get(day) ?? 0) + item.minutes);
    studiedOn.set(item.id, day);
  };

  const ofTopic = Map.groupBy(items, ({ topicId }) => topicId);
  // Without a topic it comes back to all that is new before it, and to itself when it does so again.
  const beforeIt = new Map(
    items.flatMap(({ id, again, topicId, title }, i) => {
      if (!again || topicId) return [];
      const isBefore = (one: PlanItem) => !one.again || (!one.topicId && one.title === title);
      return [[id, items.slice(0, i).filter(isBefore)] as const];
    }),
  );
  /** The days up to this one with work that an item comes after. */
  const daysBefore = (item: PlanItem, day: string): string[] => {
    const work = item.topicId ? ofTopic.get(item.topicId) : beforeIt.get(item.id);
    return (work ?? []).flatMap(({ id }) => {
      const on = studiedOn.get(id);
      return on && on <= day ? [on] : [];
    });
  };

  const open: PlanItem[] = [];
  // A step comes after the earlier ones of its topic, also when those have a day of their own.
  const earliest = new Map<string, string>();
  const lastFixed = new Map<string, string>();
  const fix = (item: PlanItem, day: string) => {
    studied(item, day);
    const last = item.topicId && lastFixed.get(item.topicId);
    if (item.topicId && (!last || day > last)) lastFixed.set(item.topicId, day);
  };
  for (const item of items) {
    if (item.doneOn) fix(item, item.doneOn);
    else if (item.leftOut) continue;
    else if (staysPinned(plan, item, today)) {
      dates.set(item.id, item.date);
      fix(item, item.date);
    } else if (only && !only.has(item.id)) {
      if (item.date) fix(item, item.date);
    } else if (!item.topicId || !dropped.has(item.topicId)) {
      open.push(item);
      const last = item.topicId && lastFixed.get(item.topicId);
      if (last) earliest.set(item.id, last);
    }
  }
  /** Its day is still to come, however much room there is before that. */
  const mustWait = (item: PlanItem, day: string): boolean => {
    if (day < (earliest.get(item.id) ?? day)) return true;
    if (exam && item.daysBeforeExam && daysBetween(day, exam) > item.daysBeforeExam) return true;
    if (!item.again) return false;
    const before = daysBefore(item, day);
    const since = before.length === 0 && item.addedOn ? [item.addedOn] : before;
    return since.some((d) => daysBetween(d, day) < waitOf(item));
  };

  const fits = (item: PlanItem, day: string) => {
    const taken = used.get(day) ?? 0;
    // Something longer than a whole day's time still gets a day to itself.
    return taken + item.minutes <= plan.minutes || taken === 0;
  };

  let queue = open;
  if (exam && days.length >= MIN_DAYS_FOR_REVIEW) {
    // The final review keeps its days before anything else takes them, last day first.
    const reviewDays = days.slice(-REVIEW_DAYS).toReversed();
    const review = new Set<string>();
    for (const item of open.filter((i) => i.atEnd).toReversed()) {
      const day = reviewDays.find((d) => fits(item, d) && !mustWait(item, d));
      if (!day) continue;
      dates.set(item.id, day);
      used.set(day, (used.get(day) ?? 0) + item.minutes);
      review.add(item.id);
    }
    queue = open.filter((i) => !review.has(i.id));
  }

  const hadNoRoom = new Set<string>();
  for (const day of days) {
    // What had no room goes first on the next day. Else a long reading could wait for weeks: a day on
    // which something comes back has too little time left for it.
    const isFirst = ({ id }: PlanItem) => Number(hadNoRoom.has(id));
    if (hadNoRoom.size > 0) queue = queue.toSorted((a, b) => isFirst(b) - isFirst(a));
    for (;;) {
      // A topic's own steps stay in order: once one has to wait, so do the ones after it. Another
      // topic is only held up by a reading or a first step that waits for room: then no later one
      // goes ahead, while practice and quizzes of topics already begun still do.
      const waiting = new Map<string, 'time' | 'room'>();
      let newWorkWaits = false;
      let tried = 0;
      const index = queue.findIndex((item) => {
        if (tried >= LOOK_AHEAD) return false;
        const { topicId } = item;
        const isNew = item.again
          ? topicId === null
          : item.kind === 'read' || daysBefore(item, day).length === 0;
        const heldBy =
          (topicId && waiting.get(topicId)) ||
          (mustWait(item, day) ? 'time' : isNew && newWorkWaits ? 'room' : null);
        if (!heldBy && fits(item, day)) return true;
        if (!heldBy) hadNoRoom.add(item.id);
        const waitsFor = heldBy || 'room';
        // What waits for its day does not count: most of a plan can, before something that has room.
        if (waitsFor === 'room') tried++;
        if (topicId) waiting.set(topicId, waitsFor);
        if (isNew && waitsFor === 'room') newWorkWaits = !readAhead;
        return false;
      });
      const [item] = index < 0 ? [] : queue.splice(index, 1);
      if (!item) break;
      dates.set(item.id, day);
      studied(item, day);
      hadNoRoom.delete(item.id);
    }
    if (queue.length === 0) break;
  }
  return { dates, left: queue, readAhead };
}

/** In the plan's own order. Later readings go ahead only when more of the plan fits that way. */
function placeAll(
  plan: PlanCore,
  now: Now,
  dropped: ReadonlySet<string>,
  only?: ReadonlySet<string>,
): Placement {
  const inOrder = place(plan, now, dropped, false, only);
  if (inOrder.left.length === 0) return inOrder;
  const ahead = place(plan, now, dropped, true, only);
  return ahead.left.length < inOrder.left.length ? ahead : inOrder;
}

const canWaitLess = (item: PlanItem): boolean =>
  (item.again && waitOf(item) > REPEAT_AFTER_DAYS) || item.daysBeforeExam !== undefined;

/** The same item with a shorter wait: this share of it, and as little as there can be for 0. */
function waitingLess(item: PlanItem, share: number): PlanItem {
  const daysBeforeExam = Math.ceil((item.daysBeforeExam ?? Infinity) / share);
  return {
    ...item,
    waitDays: Math.max(REPEAT_AFTER_DAYS, Math.floor(waitOf(item) * share)),
    daysBeforeExam: daysBeforeExam < HORIZON_DAYS ? daysBeforeExam : undefined,
  };
}

/**
 * With the waits that the tutor asked for, and a shorter one only where something found no day, as
 * before an exam that is near. `least` is how it comes out with none: no wait costs more than that.
 */
function placeWaiting(
  plan: PlanCore,
  now: Now,
  dropped: ReadonlySet<string>,
  least: Placement,
  only?: ReadonlySet<string>,
): Placement {
  const isOpen = ({ id, doneOn, leftOut }: PlanItem) =>
    !doneOn && !leftOut && (!only || only.has(id));
  let { items } = plan;
  for (;;) {
    const result = place({ ...plan, items }, now, dropped, least.readAhead, only);
    if (result.left.length <= least.left.length) return result;
    const groupOf = ({ id, topicId }: PlanItem) => topicId ?? id;
    const late = new Set(result.left.map(groupOf));
    const waits = items.filter((item) => isOpen(item) && canWaitLess(item));
    const ofLate = waits.filter((item) => late.has(groupOf(item)));
    // What has no day may wait for nothing itself: then it is all the others that take its room.
    const shorter = new Set((ofLate.length > 0 ? ofLate : waits).map(({ id }) => id));
    if (shorter.size === 0) return least;
    items = items.map((item) => (shorter.has(item.id) ? waitingLess(item, SHORTER) : item));
  }
}

/**
 * Puts everything still to do on days again. Finished items and days the learner chose stay. When
 * it does not all fit before the exam, extra topics go first, then useful ones, latest first; a
 * whole topic goes rather than a piece of each. With `only`, just those items get new days.
 */
export function schedulePlan<T extends PlanCore>(plan: T, now: Now, only?: ReadonlySet<string>): T {
  const next = scheduleAll(plan, now, only);
  if (!plan.leftEmpty?.some((day) => day >= now.today)) return next;
  // What would have no day goes before a day that is to be left empty.
  const onAllDays = scheduleAll({ ...plan, leftEmpty: undefined }, now, only);
  return withoutDay(onAllDays) < withoutDay(next) ? onAllDays : next;
}

const withoutDay = ({ items }: PlanCore): number =>
  items.filter((item) => !item.doneOn && !item.leftOut && item.date === null).length;

function scheduleAll<T extends PlanCore>(plan: T, now: Now, only?: ReadonlySet<string>): T {
  const dropped = new Set<string>();
  const soon = { ...plan, items: plan.items.map((item) => waitingLess(item, 0)) };
  let result = placeAll(soon, now, dropped, only);
  if (result.left.length > 0 && !only) {
    const rank = { extra: 0, useful: 1, core: 2 };
    const candidates = plan.topics
      .map((topic, index) => ({ topic, index }))
      .filter(({ topic }) => topic.priority !== 'core')
      .toSorted((a, b) => rank[a.topic.priority] - rank[b.topic.priority] || b.index - a.index);
    for (const { topic } of candidates) {
      if (result.left.length === 0) break;
      dropped.add(topic.id);
      result = placeAll(soon, now, dropped);
    }
    // Dropping a long topic can leave room for a short one that went before it.
    for (const id of [...dropped].toReversed()) {
      const without = new Set([...dropped].filter((d) => d !== id));
      const retry = placeAll(soon, now, without);
      if (retry.left.length <= result.left.length) {
        dropped.delete(id);
        result = retry;
      }
    }
  }
  result = placeWaiting(plan, now, dropped, result, only);
  return {
    ...plan,
    items: plan.items.map((item) =>
      item.doneOn || item.leftOut || (only && !only.has(item.id))
        ? item
        : {
            ...item,
            date: result.dates.get(item.id) ?? null,
            pinned: staysPinned(plan, item, now.today),
            plannedFor: staysPinned(plan, item, now.today) ? item.plannedFor : null,
          },
    ),
  };
}

/**
 * Gives new days to the later steps of a topic that came to be before `moved`, or too soon after
 * it. Everything else stays where it is.
 */
export function keepOrder<T extends PlanCore>(plan: T, moved: ReadonlySet<string>, now: Now): T {
  let next = plan;
  const last = new Map<string, string>();
  for (const [at, { id }] of plan.items.entries()) {
    const item = next.items[at]!;
    if (!item.topicId || item.leftOut) continue;
    const after = last.get(item.topicId);
    if (!after && !moved.has(id)) continue;
    let day = item.doneOn ?? item.date;
    if (after && day && !moved.has(id) && !item.doneOn && !item.pinned) {
      const gap = daysBetween(after, day);
      const hasToMove = gap < (item.again ? REPEAT_AFTER_DAYS : 0);
      // One that comes back days early is left alone, and one that lost most of its wait is not.
      if (hasToMove || (item.again && gap < waitOf(item) / 2)) {
        // With what comes back after it, or it would take the last days that there are for that.
        const rest = next.items.filter(
          (i, place) =>
            (place === at || (place > at && i.again)) &&
            i.topicId === item.topicId &&
            !(i.doneOn || i.leftOut || i.pinned || moved.has(i.id)),
        );
        const { items } = schedulePlan(next, now, new Set(rest.map((i) => i.id)));
        const placed = items[at]!;
        if (hasToMove || (placed.date && placed.date > day)) {
          next = { ...next, items: next.items.with(at, placed) };
          day = placed.date;
        }
      }
    }
    if (day && (!after || day > after)) last.set(item.topicId, day);
  }
  return next;
}
