import type { DayPickerProps } from 'fairuz';
import { useDays } from 'fairuz/next';
import { Fragment, useMemo } from 'react';
import { CalendarContext, useCalendar, useCalendarState } from './calendar-context';
import './calendar.css';
import { addDays, monthOf, readDays } from './days';
import { ink, keyOf, ProjectDot, SourceName } from './parts';
import { SmallDay } from './small-day';

const MIN_WEEKS = 4;
const MAX_WEEKS = 6;

/** The weeks up to the last deadline, on Projects Home. */
export function Weeks(props: DayPickerProps) {
  const saved = useDays();
  // What is over is no longer of use there.
  const sources = useMemo(() => (saved ?? []).filter(({ isOver }) => !isOver), [saved]);
  const state = useCalendarState(sources);
  return sources.length > 0 ? (
    <CalendarContext value={state}>
      <WeeksOf {...props} />
    </CalendarContext>
  ) : null;
}

function WeeksOf({ projectId, day, pickDay }: DayPickerProps) {
  const { all, days, now, today, format } = useCalendar();

  const first = format.weekStart(today);
  const last = all
    .flatMap(({ entries }) => entries.flatMap((e) => (e.isDeadline && e.day) || []))
    .reduce((d, day) => (day > d ? day : d), '');
  const weeks: string[][] = [];
  while (
    weeks.length < MIN_WEEKS ||
    (weeks.length < MAX_WEEKS && addDays(first, weeks.length * 7) <= last)
  ) {
    const start = addDays(first, weeks.length * 7);
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }

  /** What the days with a dot are. */
  const deadlines = all
    .flatMap((source) => source.entries.map((entry) => ({ source, entry })))
    .filter(({ entry }) => entry.isDeadline && entry.day && entry.day >= today)
    .toSorted((a, b) => a.entry.day!.localeCompare(b.entry.day!));

  /** The pointed project's sources, when it has any. */
  const only = useMemo(() => {
    const sources = all.filter((p) => p.projectId === projectId);
    return sources[0] ? { source: sources[0], days: readDays(sources, now) } : null;
  }, [all, projectId, now]);

  return (
    <>
      <div className="calendar-weeks">
        <span aria-hidden />
        {format.week.map((weekday) => (
          <span key={weekday} aria-hidden className="is-weekday">
            {format.weekday(weekday, 'narrow')}
          </span>
        ))}
        {weeks.map((week, i) => (
          <Fragment key={week[0]}>
            {/* The month that a week begins in, once for all of those. */}
            <span className="is-month">
              {monthOf(week[0]!) === monthOf(weeks[i - 1]?.[0] ?? '')
                ? null
                : format.monthName(week[0]!)}
            </span>
            {week.map((d) => (
              <SmallDay
                key={d}
                info={(only?.days ?? days).on(d)}
                only={only?.source}
                picked={d === day}
                onPick={() => pickDay(d)}
              />
            ))}
          </Fragment>
        ))}
      </div>
      {deadlines.length > 0 ? (
        <ul className="mt-3 border-t border-stone-200 pt-2.5 text-xs leading-5 text-stone-700">
          {deadlines.map((deadline) => (
            <li
              key={keyOf(deadline)}
              style={ink(deadline.source)}
              title={deadline.entry.title}
              className="calendar-ink flex items-center gap-2"
            >
              <ProjectDot size={8} />
              <span className="shrink-0 font-medium text-stone-950">
                {format.dayMonth(deadline.entry.day!)}
              </span>
              <SourceName source={deadline.source} />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
