import type { DayChange, Days, Now } from 'fairuz/next';

/** What is in a list. Days are `2026-12-24`. */
export interface Homework {
  tasks: Task[];
  /** The days they can't, as they said when the tutor wrote the list. */
  freeDays?: string[];
  /** What the tutor changed when it wrote the list anew last, and whether that was taken back. */
  rewritten?: Rewritten | 'taken back' | null;
}
interface Rewritten {
  /** What was there before, and what it wrote. */
  before: Task[];
  wrote: Task[];
  /** The days they couldn't, as it was before. */
  freeDays: string[];
}
export interface Task {
  id: string;
  title: string;
  minutes: number;
  /** When it has to be handed in. */
  due: string | null;
  /** When they want to do it. Null until they said so. */
  on: string | null;
  doneOn: string | null;
}

const dayBefore = (day: string) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

/** Without a day of theirs, the last one before it is due that is not kept free. */
function dayOf({ doneOn, on, due }: Task, { today, freeDays }: Now): string {
  if (doneOn ?? on) return (doneOn ?? on)!;
  let day = due ? dayBefore(due) : today;
  while (day > today && freeDays.includes(day)) day = dayBefore(day);
  return day > today ? day : today;
}

/** Each thing to do, and by when. What was handed in has no deadline any more. */
export const daysOf = (
  { tasks }: Homework,
  now: Now,
  dueWord: (title: string) => string,
): Days => ({
  entries: tasks.flatMap((task) => [
    {
      id: task.id,
      title: task.title,
      day: dayOf(task, now),
      minutes: task.minutes,
      isDone: task.doneOn !== null,
      // Once that has passed it can go to any day.
      ...(task.due && task.due >= now.today && { until: task.due }),
    },
    ...(task.due && !task.doneOn
      ? [{ id: `due ${task.id}`, title: dueWord(task.title), day: task.due, isDeadline: true }]
      : []),
  ]),
});

export function changeDay(data: Homework, change: DayChange, { today }: Now): Homework {
  const change1 = (task: Task): Task => {
    switch (change.kind) {
      case 'move':
        return change.ids.includes(task.id) ? { ...task, on: change.day } : task;
      case 'tick':
        return change.id === task.id ? { ...task, doneOn: change.isDone ? today : null } : task;
      default:
        return task;
    }
  };
  return { ...data, tasks: data.tasks.map(change1) };
}

/** What is still to be handed in, in how many days. */
export const standingOf = ({ tasks }: Homework, of: string, say: (count: number) => string) => {
  if (tasks.length === 0) return null;
  const open = tasks.filter(({ doneOn }) => !doneOn);
  return {
    of,
    text: say(open.length),
    dots: tasks.map(({ title, doneOn, on }) => ({
      title,
      fill: doneOn ? ('full' as const) : on ? ('some' as const) : ('none' as const),
    })),
  };
};

/** The list from before the tutor wrote it anew, with all that they did in it since. */
export function takenBack({ rewritten, ...data }: Homework): Homework {
  if (!rewritten || rewritten === 'taken back') return { ...data, rewritten };
  const { tasks } = data;
  const { before, wrote, freeDays } = rewritten;
  const byId = (list: Task[], id: string) => list.find((task) => task.id === id);
  const withTheirs = (was: Task): Task => {
    const [now, its] = [byId(tasks, was.id), byId(wrote, was.id)];
    if (!now || !its) return was;
    const { due, on, doneOn } = now;
    return {
      ...was,
      ...(due !== its.due && { due }),
      ...(on !== its.on && { on }),
      ...(doneOn !== its.doneOn && { doneOn }),
    };
  };
  // What they added, and what is new from the tutor that they did something with.
  const isTheirs = ({ id, due, on, doneOn }: Task) => {
    const its = byId(wrote, id);
    return !its || due !== its.due || on !== its.on || doneOn !== its.doneOn;
  };
  const added = tasks.filter((task) => !byId(before, task.id) && isTheirs(task));
  return {
    ...data,
    freeDays,
    tasks: [...before.map(withTheirs), ...added],
    rewritten: 'taken back',
  };
}

/** What the tutor sends for a list, all of it each time. */
export interface Written {
  title: string;
  tasks: { title: string; minutes: number; due?: string }[];
  freeDays: string[];
}

/** The list as it is written now, with what they did in it. */
export function written(data: Homework | null, { tasks, freeDays }: Written): Homework {
  const wrote = tasks.map(({ title, minutes, due = null }) => ({
    ...(data?.tasks.find((task) => task.title === title) ?? { id: title, on: null, doneOn: null }),
    title,
    minutes,
    due,
  }));
  return {
    freeDays,
    rewritten: data && { before: data.tasks, wrote, freeDays: data.freeDays ?? [] },
    tasks: wrote,
  };
}
