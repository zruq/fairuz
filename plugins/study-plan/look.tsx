import { useWords } from 'fairuz';
import { type LookProps, useNow } from 'fairuz/next';
import { useMemo } from 'react';
import { addDays } from './days';
import { planNow } from './edit-plan';
import { useFormat } from './format';
import './look.css';
import { type Plan, viewPlan } from './plan';
import * as words from './words';

const MOST = 6;

/** A plan from further away: the exam, and what is next, day by day. */
export function PlanLook({ data }: LookProps<Plan>) {
  const { say } = useWords();
  const format = useFormat();
  const now = useNow();
  const { exam, rows } = useMemo(() => {
    const plan = planNow(data, now);
    const { days, past } = viewPlan(plan, now);
    const inRows = (all: typeof days) =>
      all.flatMap(({ day, items }) => items.map((item, i) => ({ item, day, isFirst: i === 0 })));
    const ahead = inRows(days).slice(0, MOST);
    // With nothing left to do, it is known by what was done last.
    return { exam: plan.exam, rows: ahead.length > 0 ? ahead : inRows(past).slice(-MOST) };
  }, [data, now]);
  const nameOf = (day: string) =>
    day === now.today
      ? say(words.today)
      : day === addDays(now.today, 1)
        ? say(words.tomorrow)
        : format.shortDay(day);
  return (
    <span className="study-plan-look">
      <span className="study-plan-look-page">
        <span className="study-plan-look-head">
          {exam ? say(words.examOn, { day: format.day(exam) }) : null}
        </span>
        {rows.map(({ item, day, isFirst }) => (
          <span
            key={item.id}
            className="study-plan-look-row"
            data-today={day === now.today || undefined}
          >
            <b>{isFirst ? nameOf(day) : null}</b>
            <i data-done={item.doneOn !== null || undefined} />
            <bdi>{item.title}</bdi>
          </span>
        ))}
      </span>
    </span>
  );
}
