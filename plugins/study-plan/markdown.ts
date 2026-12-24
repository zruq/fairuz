import { getWords } from 'fairuz';
import { planNow } from './edit-plan';
import { createFormat } from './format';
import { minutesOf, type Plan, type PlanItem } from './plan';
import * as words from './words';

/**
 * A plan as text, in the learner's language: for a mention of it, for whoever copies it, for search, and
 * for the tutor, which also has a tool that says more. It is as it stands today, but for days that
 * are kept free since it was last changed: nobody says here which those are.
 */
export function planMarkdown(saved: Plan): string {
  const today = new Date().toLocaleDateString('sv');
  const plan = planNow(saved, { today, freeDays: saved.plannedAround });
  const { exam, topics, items, weekdays } = plan;
  const all = getWords();
  const { say } = all;
  const format = createFormat(all);
  const topicOf = ({ topicId }: PlanItem) => topics.find(({ id }) => id === topicId)?.title;
  const line = (item: PlanItem) => {
    const facts = [format.duration(item.minutes), topicOf(item)].filter(Boolean).join(' · ');
    return `- [${item.doneOn ? 'x' : ' '}] ${item.title} (${facts})`;
  };
  const list = (title: string, on: readonly PlanItem[]) =>
    on.length > 0 ? `**${title}**\n${on.map(line).join('\n')}` : '';
  const dayOf = ({ doneOn, leftOut, date }: PlanItem) => doneOn ?? (leftOut ? null : date);
  const days = [...new Set(items.map(dayOf))].filter((day) => day !== null).toSorted();
  const duration = format.duration(plan.minutes);
  const leftOut = items.flatMap((item) => (item.leftOut && !item.doneOn ? [item.title] : []));
  return [
    plan.goal,
    plan.scope,
    weekdays.length === 7
      ? say(words.everyDay, { duration })
      : say(words.onDays, { duration, days: format.weekdays(weekdays) }),
    exam && say(words.examOn, { day: format.longDay(exam) }),
    ...days.map((day) => {
      const on = items.filter((item) => dayOf(item) === day);
      return list(`${format.day(day)} · ${format.duration(minutesOf(on))}`, on);
    }),
    list(
      say(words.noDay),
      items.filter((item) => !item.leftOut && dayOf(item) === null),
    ),
    leftOut.length > 0 && say(words.leftOut, { items: format.list([...new Set(leftOut)]) }),
    topics.length > 0 && `**${say(words.topics)}**\n${topics.map(topicLine).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  function topicLine({ title, state, outcome, question }: Plan['topics'][number]): string {
    const about = [outcome, question].filter(Boolean).join(' · ');
    return `- ${title}: ${say(words.states[state])}${about && ` (${about})`}`;
  }
}
