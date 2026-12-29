import { useWords } from 'fairuz';
import { type DaySource, openDays } from 'fairuz/next';
import { type KeyboardEvent, useState } from 'react';
import { useCalendar } from './calendar-context';
import { useCalendarView } from './calendar-view';
import {
  addDays,
  dayFrom,
  daysBetween,
  deadlineOf,
  minutesOf,
  monthAfter,
  monthOf,
  namesWithoutDay,
  openMinutes,
} from './days';
import { ink, ProjectDot, SourceName, useHeight } from './parts';
import { SmallDay } from './small-day';
import * as words from './words';

/** The height, in pixels, from which both small months leave room for the projects. */
const BOTH_MONTHS = 790;

/** Two months to jump with and drop on, then all that has days and how far its deadline is. */
export function SidePanel() {
  const { say } = useWords();
  const { all } = useCalendar();
  const { ref, height } = useHeight<HTMLElement>();
  return (
    <aside
      ref={ref}
      aria-label={say(words.monthsAndProjects)}
      className="calendar-side overflow-y-auto border-stone-200 px-4 @min-[66rem]/calendar:border-e @min-[66rem]/calendar:pb-6"
    >
      <SmallMonths both={height >= BOTH_MONTHS} />
      {all.length > 0 ? (
        <ul
          aria-label={say(words.projects)}
          className="-mx-1 flex flex-wrap gap-x-4 pb-2 @min-[66rem]/calendar:mt-5 @min-[66rem]/calendar:block @min-[66rem]/calendar:space-y-1.5"
        >
          {all.map((source) => (
            <ProjectRow key={source.id} source={source} />
          ))}
        </ul>
      ) : null}
    </aside>
  );
}

/** The day being looked at is always in them, also when there is only room for one. */
function SmallMonths({ both }: { both: boolean }) {
  const { format } = useCalendar();
  const { month, cursor } = useCalendarView();
  const months = both ? [month, monthAfter(month)] : [monthOf(cursor)];
  // One stop for the Tab key: the arrow keys go from day to day.
  const [focused, setFocused] = useState<string | null>(null);
  const isShown = (day: string) => months.includes(monthOf(day));
  const stop = [focused, cursor].find((d) => d !== null && isShown(d)) ?? months[0];

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (!focused || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const rtl = document.dir === 'rtl';
    const day = dayFrom(focused, e.key, { rtl, weekStart: format.weekStart });
    if (!day) return;
    e.preventDefault();
    if (isShown(day)) {
      e.currentTarget.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus();
    }
  }

  return (
    <div
      className="calendar-months"
      onFocus={(e) => setFocused(e.target.dataset['day'] ?? null)}
      onBlur={() => setFocused(null)}
      onKeyDown={onKeyDown}
    >
      {months.map((day, i) => (
        <SmallMonth key={day} day={day} isFirst={i === 0} stop={stop} />
      ))}
    </div>
  );
}

function ProjectRow({ source }: { source: DaySource }) {
  const { say, count } = useWords();
  const { today, all, format } = useCalendar();
  const { isHidden, toggle, jump } = useCalendarView();
  const { name, time, hasStopped } = source;
  const on = !isHidden(source);
  const deadline = deadlineOf(source, today);
  const due = deadline?.day ?? null;
  const left = due ? daysBetween(today, due) : null;
  const work = source.entries.filter((e) => !e.isDeadline);
  const toDo = openMinutes(work.filter((e) => e.day));
  const allDone = work.length > 0 && work.every((e) => e.isDone);
  // Once the last deadline is behind, what had no room before it no longer matters.
  const unplaced = time && left !== null && left > 0 ? work.filter((e) => !e.day && !e.isDone) : [];
  const duration = format.duration(minutesOf(unplaced));
  const label = (
    <>
      <span className="grid h-5 place-items-center">
        <ProjectDot size={11} hollow={!on} />
      </span>
      <span className="min-w-0 flex-1">
        <SourceName
          source={source}
          className={`text-sm font-medium ${on ? 'text-stone-950' : 'text-stone-500'}`}
        />
        {left !== null && left < 0 ? null : (
          <span
            className={`text-xs text-stone-600 ${hasStopped ? 'block' : 'hidden @min-[66rem]/calendar:block'}`}
          >
            {hasStopped
              ? say(words.stopped)
              : toDo > 0
                ? say(words.toGo, { duration: format.duration(toDo) })
                : allDone
                  ? say(words.allDone)
                  : null}
          </span>
        )}
      </span>
    </>
  );
  const row = 'flex w-full min-w-0 gap-2 rounded-control px-2 py-1 text-start';
  return (
    <li style={ink(source)} className="calendar-ink flex items-start">
      <div className="min-w-0 flex-1">
        {/* Hiding the only project would leave nothing to look at. */}
        {all.length === 1 ? (
          <div className={row}>{label}</div>
        ) : (
          <button
            type="button"
            aria-pressed={on}
            title={say(on ? words.hide : words.show)}
            onClick={() => toggle(source)}
            className={`${row} cursor-pointer hover:bg-tint`}
          >
            {label}
          </button>
        )}
        {unplaced.length > 0 ? (
          <button
            type="button"
            title={say(words.open)}
            onClick={() => openDays(source.id)}
            className={
              'hidden w-full cursor-pointer rounded-control py-1 ps-6.75 pe-2 text-start text-xs text-amber-800 hover:bg-tint @min-[66rem]/calendar:block'
            }
          >
            {say(words.noRoomFor, {
              topics: format.names(namesWithoutDay(source, unplaced)),
              // In one piece at the end of a line.
              duration: duration.replaceAll(' ', '\u00a0'),
            })}
          </button>
        ) : null}
      </div>
      {unplaced.length > 0 ? (
        <button
          type="button"
          title={say(words.open)}
          onClick={() => openDays(source.id)}
          className={
            'shrink-0 cursor-pointer rounded-control px-2 py-1 text-xs leading-5 text-amber-800 hover:bg-tint @min-[66rem]/calendar:hidden'
          }
        >
          {say(words.noRoomForWork, { duration })}
        </button>
      ) : null}
      {deadline && due && left !== null ? (
        <button
          type="button"
          aria-label={say(words.deadlineOn, {
            title: deadline.title,
            name,
            day: format.longDay(due),
          })}
          onClick={() => jump(due)}
          className={'shrink-0 cursor-pointer rounded-control px-2 py-1 text-end hover:bg-tint'}
        >
          <span
            className={`block text-sm ${left < 0 ? 'text-stone-500' : 'font-medium text-stone-950'}`}
          >
            {left < 0
              ? say(words.isOver)
              : left === 0
                ? say(words.today)
                : count(words.daysLeft, left)}
          </span>
          <span className="hidden text-xs text-stone-600 @min-[66rem]/calendar:block">
            {format.dayMonth(due)}
          </span>
        </button>
      ) : null}
    </li>
  );
}

function SmallMonth({
  day,
  isFirst,
  stop,
}: {
  day: string;
  isFirst: boolean;
  /** The day the Tab key stops at. */
  stop: string | undefined;
}) {
  const { days, format } = useCalendar();
  const { first, view, jump } = useCalendarView();
  const month = day.slice(0, 7);
  const weeks: string[] = [];
  for (let d = format.weekStart(day); d.slice(0, 7) <= month; d = addDays(d, 7)) weeks.push(d);
  return (
    <section>
      <h2
        className={`flex items-center px-1 text-sm font-semibold text-stone-950 ${isFirst ? 'h-14' : 'h-11 pt-3'}`}
      >
        <span className="first-letter:uppercase">{format.month(day)}</span>
      </h2>
      {isFirst ? (
        <div aria-hidden className="grid h-6 grid-cols-7 text-center text-2xs text-stone-500">
          {format.week.map((d) => (
            <span key={d}>{format.weekday(d, 'narrow')}</span>
          ))}
        </div>
      ) : null}
      {weeks.map((start) => {
        const week = Array.from({ length: 7 }, (_, i) => addDays(start, i));
        const shown = week.filter((d) => d.startsWith(month));
        const from = week.indexOf(shown[0]!) + 1;
        return (
          <div key={start} className="grid grid-cols-7">
            {/* The colour of the week is only behind the days of this month. */}
            <div
              style={{ gridColumn: `${from} / span ${shown.length}` }}
              className={`grid grid-cols-subgrid rounded-control ${view === 'week' && start === first ? 'bg-chosen-wide' : ''}`}
            >
              {shown.map((d) => (
                <SmallDay
                  key={d}
                  info={days.on(d)}
                  onPick={() => jump(d)}
                  tabIndex={d === stop ? 0 : -1}
                />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
