import {
  isPlanOver,
  type Plan,
  type PlanCore,
  type PlanItem,
  type PlanTopic,
  waitOf,
} from './plan';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const named = (title: string) => title.trim().toLocaleLowerCase();

/**
 * A plan the tutor made again, with what happened to the old one since it was made: work done, and
 * the learner's own changes to its study time, days and topics. Where the tutor now sends something
 * else than the first time, as after a changed answer, that goes before the old plan. `freed` are the
 * days that are kept free from now on: work they had put there goes elsewhere too. `begun` are the
 * items that they have begun, by their ids.
 */
export function redoPlan(
  old: Plan,
  fresh: PlanCore,
  today: string,
  freed: readonly string[] = [],
  begun: ReadonlySet<string> = new Set(),
): PlanCore {
  const { made } = old;
  /** What stands now, unless the tutor sends something new. */
  const merge = <T>(first: T | undefined, now: T, sent: T): T =>
    first !== undefined && same(first, sent) ? now : sent;

  const exam = merge(made?.exam, old.exam, fresh.exam);
  const settings = {
    exam: isPlanOver({ exam }, today) || exam === today ? fresh.exam : exam,
    minutes: merge(made?.minutes, old.minutes, fresh.minutes),
    weekdays: merge(made?.weekdays, old.weekdays, fresh.weekdays),
  };

  // The tutor can use an old id for another topic, so topics are told apart by their titles.
  const oldTopic = (topic: PlanTopic) =>
    old.topics.find((t) => named(t.title) === named(topic.title));
  const topics = fresh.topics.map((topic): PlanTopic => {
    const was = oldTopic(topic);
    if (!was) return topic;
    // A quiz says more than what the learner told the tutor.
    const stands =
      (topic.state === 'new' && was.check !== null) ||
      topic.state === (made?.states[was.id] ?? 'new');
    return stands && was.state !== topic.state
      ? { ...topic, state: was.state, note: was.note, check: was.check, said: was.said }
      : { ...topic, check: was.check, said: was.said };
  });
  const newTopicId = (item: PlanItem): string | null => {
    const was = old.topics.find((t) => t.id === item.topicId);
    if (!was) return null;
    const topic = topics.find((t) => named(t.title) === named(was.title));
    // Its title was reworded, unless that id went to another topic.
    const reworded = topics.find((t) => t.id === was.id && !oldTopic(t));
    return topic?.id ?? reworded?.id ?? null;
  };

  const before = old.items.map((item) => ({ item, topicId: newTopicId(item) }));
  const matched = new Map<string, PlanItem>();
  const taken = new Set<string>();
  const match = (test: (sent: PlanItem, was: (typeof before)[number]) => boolean) => {
    for (const sent of fresh.items) {
      if (matched.has(sent.id)) continue;
      const was = before.find(
        (b) =>
          !taken.has(b.item.id) &&
          b.item.kind === sent.kind &&
          b.item.again === sent.again &&
          b.topicId === sent.topicId &&
          test(sent, b),
      );
      if (!was) continue;
      taken.add(was.item.id);
      matched.set(sent.id, was.item);
    }
  };
  type Test = Parameters<typeof match>[0];
  const isNamed: Test = (sent, { item }) => named(item.title) === named(sent.title);
  const isSameWait: Test = (sent, { item }) => waitOf(item) === waitOf(sent);
  // All the times that something comes back have one name. Those that are left are meant first, and one
  // that is done or left out only with its own wait: with another it is one more.
  const isLeft: Test = (sent, { item }) => sent.again && !item.doneOn && !item.leftOut;
  match((sent, was) => isNamed(sent, was) && isLeft(sent, was) && isSameWait(sent, was));
  match(
    (sent, was) =>
      isNamed(sent, was) && (!sent.again || isLeft(sent, was) || isSameWait(sent, was)),
  );
  // What they are in the middle of is told by its name only: another task is no other name for it.
  match((sent, was) => {
    const isOpen = sent.again ? isLeft(sent, was) : !was.item.doneOn;
    return sent.topicId !== null && isOpen && !begun.has(was.item.id);
  });

  /** The learner chose its day, and that is still one it can be on. */
  const staysPinned = ({ pinned, date }: PlanItem) =>
    pinned &&
    date !== null &&
    date >= today &&
    (!settings.exam || date < settings.exam) &&
    !freed.includes(date);

  const items = fresh.items.map((sent): PlanItem => {
    const was = matched.get(sent.id);
    if (!was) return sent;
    // Done under the same name: it is not planned a second time.
    if (was.doneOn) return { ...was, topicId: sent.topicId };
    const wasSolid = old.topics.find((t) => t.id === was.topicId)?.state === 'solid';
    const reopened = wasSolid && topics.find((t) => t.id === sent.topicId)?.state !== 'solid';
    return {
      ...sent,
      // Work they are in the middle of goes on as it was laid out.
      ...(begun.has(was.id) && was.steps.length > 0
        ? { minutes: was.minutes, pages: was.pages, steps: was.steps, why: was.why }
        : {}),
      // The same id, so undoing this and links to it still find it.
      id: was.id,
      addedOn: was.addedOn,
      quizId: was.quizId,
      leftOut: was.leftOut && !reopened,
      ...(staysPinned(was) ? { date: was.date, pinned: true, onFreeDay: was.onFreeDay } : {}),
    };
  });
  const kept = before
    .filter(({ item }) => (item.doneOn || begun.has(item.id)) && !taken.has(item.id))
    .map(({ item, topicId }) => ({
      ...item,
      topicId,
      ...(item.doneOn || staysPinned(item) ? {} : { date: null, pinned: false }),
    }));
  const [done, open] = [true, false].map((is) => kept.filter((i) => Boolean(i.doneOn) === is));
  return {
    ...fresh,
    ...settings,
    leftEmpty: old.leftEmpty,
    topics,
    items: [...done!, ...open!, ...items],
  };
}
