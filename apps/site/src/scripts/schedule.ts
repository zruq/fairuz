/**
 * Puts the work of a study plan on days, by the rules of the app (`plugins/study-plan/schedule.ts`), cut
 * down to what the plan on the site can do. Days are `YYYY-MM-DD`.
 */
export interface Work {
  id: string;
  /** Null for work on everything at once. */
  topic: string | null;
  kind: 'read' | 'quiz' | 'practice';
  minutes: number;
  /** Comes back to a topic, some days after it was last worked on. */
  again?: boolean;
  /** Kept for the last study days before the exam. */
  atEnd?: boolean;
  /** Of its topic. What matters least goes first when there is not enough time. */
  priority?: 'useful' | 'extra';
}
export interface Planned extends Work {
  date: string | null;
  /** On a day somebody chose. */
  isPinned: boolean;
  isDone: boolean;
}
export interface Plan {
  today: string;
  exam: string;
  minutes: number;
  weekdays: readonly number[];
  items: readonly Planned[];
}

const REPEAT_AFTER_DAYS = 2;
const REVIEW_DAYS = 2;
const LOOK_AHEAD = 8;

const at = (day: string) => new Date(`${day}T12:00:00Z`);
export function addDays(day: string, count: number): string {
  const date = at(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
/** 0 Sunday to 6 Saturday. */
export const weekdayOf = (day: string) => at(day).getUTCDay();
/** The calendar day at a moment, by the clock of this computer. */
export function dayOf(moment: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${moment.getFullYear()}-${two(moment.getMonth() + 1)}-${two(moment.getDate())}`;
}
export const daysBetween = (from: string, to: string) =>
  Math.round((at(to).getTime() - at(from).getTime()) / 86_400_000);
/** Every day from today to the one before the exam. */
export const daysOf = ({ today, exam }: Pick<Plan, 'today' | 'exam'>) =>
  Array.from({ length: Math.max(0, daysBetween(today, exam)) }, (_, i) => addDays(today, i));

interface Placement {
  dates: Map<string, string>;
  left: Planned[];
}

/** Without the topics in `dropped`. With `only`, everything else keeps its day. */
function place(
  plan: Plan,
  dropped: ReadonlySet<string>,
  readsAhead: boolean,
  only?: ReadonlySet<string>,
): Placement {
  const days = daysOf(plan).filter((day) => plan.weekdays.includes(weekdayOf(day)));
  const dates = new Map<string, string>();
  const used = new Map<string, number>();
  const daysOnTopic = new Map<string, string[]>();
  const take = ({ topic, minutes }: Planned, day: string) => {
    used.set(day, (used.get(day) ?? 0) + minutes);
    if (topic) daysOnTopic.set(topic, [...(daysOnTopic.get(topic) ?? []), day]);
  };

  const open: Planned[] = [];
  // A step comes after the earlier ones of its topic, also when those have a day of their own.
  const earliest = new Map<string, string>();
  const lastFixed = new Map<string, string>();
  const fix = (item: Planned, day: string) => {
    take(item, day);
    if (item.topic && day > (lastFixed.get(item.topic) ?? '')) lastFixed.set(item.topic, day);
  };
  for (const item of plan.items) {
    const isKept = item.isDone || item.isPinned || (only && !only.has(item.id));
    if (isKept) {
      if (!item.date) continue;
      dates.set(item.id, item.date);
      fix(item, item.date);
    } else if (!item.topic || !dropped.has(item.topic)) {
      open.push(item);
      const last = item.topic && lastFixed.get(item.topic);
      if (last) earliest.set(item.id, item.again ? addDays(last, REPEAT_AFTER_DAYS) : last);
    }
  }
  const mustWait = ({ id }: Planned, day: string) => day < (earliest.get(id) ?? day);
  const fits = ({ minutes }: Planned, day: string) => {
    const taken = used.get(day) ?? 0;
    // Something longer than a whole day's time still gets a day to itself.
    return taken === 0 || taken + minutes <= plan.minutes;
  };

  // The review keeps the last days before anything else takes them.
  let queue = open;
  if (days.length > REVIEW_DAYS + 1) {
    const last = days.slice(-REVIEW_DAYS).toReversed();
    for (const item of open.filter(({ atEnd }) => atEnd).toReversed()) {
      const day = last.find((each) => fits(item, each) && !mustWait(item, each));
      if (!day) continue;
      dates.set(item.id, day);
      used.set(day, (used.get(day) ?? 0) + item.minutes);
    }
    queue = open.filter(({ id }) => !dates.has(id));
  }

  for (const day of days) {
    for (;;) {
      // Once a step of a topic has to wait, so do the ones after it. A later reading does not go
      // ahead of one that waits for room, while practice of what was begun does.
      const waiting = new Map<string, 'time' | 'room'>();
      let doesNewWait = false;
      let tried = 0;
      const index = queue.findIndex((item) => {
        if (tried >= LOOK_AHEAD) return false;
        const { topic } = item;
        const isKept = mustWait(item, day);
        if (!isKept) tried++;
        const before = (daysOnTopic.get(topic ?? '') ?? []).filter((each) => each <= day);
        const isTooSoon =
          item.again && before.some((each) => daysBetween(each, day) < REPEAT_AFTER_DAYS);
        const isNew = (item.kind === 'read' && !item.again) || before.length === 0;
        const waitsFor =
          (topic && waiting.get(topic)) ||
          (isKept || isTooSoon
            ? 'time'
            : !fits(item, day) || (isNew && doesNewWait)
              ? 'room'
              : null);
        if (!waitsFor) return true;
        if (topic) waiting.set(topic, waitsFor);
        if (isNew && waitsFor === 'room') doesNewWait = !readsAhead;
        return false;
      });
      const [item] = index < 0 ? [] : queue.splice(index, 1);
      if (!item) break;
      dates.set(item.id, day);
      take(item, day);
    }
  }
  return { dates, left: queue };
}

/** Later readings go ahead only when more fits that way. */
function placeAll(plan: Plan, dropped: ReadonlySet<string>, only?: ReadonlySet<string>) {
  const inOrder = place(plan, dropped, false, only);
  if (inOrder.left.length === 0) return inOrder;
  const ahead = place(plan, dropped, true, only);
  return ahead.left.length < inOrder.left.length ? ahead : inOrder;
}

/**
 * Puts everything still to do on days again. When it does not all fit, extra topics go first, then
 * useful ones, the last first. With `only`, just those get new days.
 */
export function schedule(plan: Plan, only?: ReadonlySet<string>): Plan {
  const dropped = new Set<string>();
  let result = placeAll(plan, dropped, only);
  if (result.left.length > 0 && !only) {
    const topics = [...new Set(plan.items.map(({ topic }) => topic))].toReversed();
    const isOf = (topic: string | null, priority: string) =>
      plan.items.some((item) => item.topic === topic && item.priority === priority);
    for (const priority of ['extra', 'useful']) {
      for (const topic of topics) {
        if (result.left.length === 0 || !topic || !isOf(topic, priority)) continue;
        dropped.add(topic);
        result = placeAll(plan, dropped);
      }
    }
    // Without a long one there can be room again for a short one that went before it.
    for (const topic of [...dropped].toReversed()) {
      const others = new Set([...dropped].filter((each) => each !== topic));
      const again = placeAll(plan, others);
      if (again.left.length > result.left.length) continue;
      dropped.delete(topic);
      result = again;
    }
  }
  const isFree = ({ id, isDone, isPinned }: Planned) =>
    !isDone && !isPinned && (!only || only.has(id));
  return {
    ...plan,
    items: plan.items.map((item) =>
      isFree(item) ? { ...item, date: result.dates.get(item.id) ?? null } : item,
    ),
  };
}

/** Puts something on a day somebody chose, and later steps of its topic after it. */
export function move(plan: Plan, id: string, day: string): Plan {
  let next: Plan = {
    ...plan,
    items: plan.items.map((item) =>
      item.id === id ? { ...item, date: day, isPinned: true } : item,
    ),
  };
  const last = new Map<string, string>();
  for (const each of plan.items) {
    const item = next.items.find((one) => one.id === each.id)!;
    if (!item.topic) continue;
    const after = last.get(item.topic);
    if (!after && item.id !== id) continue;
    let { date } = item;
    const gap = item.again ? REPEAT_AFTER_DAYS : 0;
    const isEarly = after && date && item.id !== id && daysBetween(after, date) < gap;
    if (isEarly && !item.isDone && !item.isPinned) {
      next = schedule(next, new Set([item.id]));
      date = next.items.find((one) => one.id === item.id)!.date;
    }
    if (date && (!after || date > after)) last.set(item.topic, date);
  }
  return next;
}
