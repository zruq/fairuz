import { Popover } from '@base-ui/react/popover';
import { Icon, useWords } from 'fairuz';
import type { DaySource, ShownDayEntry } from 'fairuz/next';
import { useRef } from 'react';
import { useCalendar } from './calendar-context';
import { useCalendarView } from './calendar-view';
import { DayPopup } from './day-popup';
import { addDays, beyondOf, type DayInfo, inGroups, monthOf, weeksFrom } from './days';
import { useDragItems, useDropDay } from './dragging';
import {
  DayNumber,
  ink,
  keyOf,
  Name,
  ProjectDot,
  useHeight,
  useRoomText,
  useScrollBack,
} from './parts';
import { DeadlineBlock } from './popups';
import * as words from './words';

/** Heights in pixels: the weekdays, what a cell needs beside its work, and one line of work. */
const WEEKDAYS = 28;
const DATE = 35;
const LINE = 18;

/** The month in whole weeks, as tall as the window. The weeks after it go on below. */
export function MonthView() {
  const { days, format } = useCalendar();
  const { cursor, target } = useCalendarView();
  const scroller = useScrollBack<HTMLDivElement>(cursor, target);
  const month = cursor.slice(0, 7);
  const shown: string[] = [];
  let day = format.weekStart(monthOf(cursor));
  while (day.slice(0, 7) <= month || shown.length % 7 > 0) {
    shown.push(day);
    day = addDays(day, 1);
  }
  const weeks = shown.length / 7;

  // As many lines as fit in a cell, by the room for the month: the month itself grows with them.
  const { ref, height } = useHeight<HTMLDivElement>();
  const row = Math.max(DATE + 2 * LINE, (height - WEEKDAYS) / weeks);
  const lines = Math.floor((row - DATE) / LINE);

  return (
    <div ref={ref} className="h-full">
      <div ref={scroller} className="h-full overflow-auto">
        <div className="min-w-196">
          <Weekdays className="sticky top-0 z-10" />
          <div className="grid grid-cols-7" style={{ gridAutoRows: `${row}px` }}>
            {shown.map((d) => (
              <MonthDay key={d} info={days.on(d)} lines={lines} outside={!d.startsWith(month)} />
            ))}
            {weeksFrom(day, days).map((first) =>
              Array.from({ length: 7 }, (_, i) => (
                <MonthDay
                  key={addDays(first, i)}
                  info={days.on(addDays(first, i))}
                  lines={lines}
                  outside
                  named={i === 0}
                />
              )),
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Weekdays({ className = '' }: { className?: string }) {
  const { format } = useCalendar();
  return (
    <div
      className={`grid h-7 grid-cols-7 items-center border-b border-stone-200 bg-white ${className}`}
    >
      {format.week.map((d) => (
        <div key={d} className="px-3 text-xs text-stone-600">
          {format.weekday(d)}
        </div>
      ))}
    </div>
  );
}

/** The weekdays over weeks that have none of their own, once what says them is scrolled away. */
export const StuckWeekdays = () => (
  <div aria-hidden className="calendar-stuck">
    <Weekdays />
  </div>
);

/** One day in a cell, by topic and the like: also next week's days, under the week. */
export function MonthDay({
  info,
  lines,
  outside = false,
  named = false,
}: {
  info: DayInfo;
  lines: number;
  /** In the month before or after the one shown. */
  outside?: boolean;
  /** Writes the month too. */
  named?: boolean;
}) {
  const { say } = useWords();
  const { today, format } = useCalendar();
  const { over, shut, says, tone, drop } = useDropDay(info);
  const text = useRoomText();
  const head = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element>(null);
  const { day, sheets, deadlines, minutes, free } = info;
  const past = day < today;
  const work = sheets.flatMap(({ source, entries }) =>
    inGroups(entries).map((g, i) => ({
      source,
      entries: g.entries,
      id: g.name === null ? keyOf({ source, entry: g.entries[0]! }) : `${source.id} ${g.name}`,
      title: g.name ?? g.entries[0]?.title ?? '',
      first: i === 0,
    })),
  );
  // A deadline is as tall as two and a half lines, and that the day is kept free takes one.
  const room = Math.max(1, lines - Math.ceil(deadlines.length * 2.7) - (free ? 1 : 0));
  const visible = work.length > room ? work.slice(0, room - 1) : work;
  const more = work.length - visible.length;
  const beyond = beyondOf(info, today);
  return (
    <section
      aria-label={format.longDay(day)}
      {...drop}
      className={`flex min-w-0 flex-col overflow-hidden border-stone-200 not-[:nth-child(7n)]:border-e not-[:nth-last-child(-n+7)]:border-b ${over ? 'bg-chosen-place' : ''} ${shut ? 'opacity-40' : ''}`}
    >
      {/* One popup, which stays open when its button goes: ticking off work can take away its line. */}
      <Popover.Root
        onOpenChange={(open, { trigger }) => {
          if (open) opener.current = trigger ?? null;
        }}
      >
        <Popover.Trigger
          ref={head}
          data-day={day}
          className={`flex h-8 shrink-0 cursor-pointer items-center justify-between gap-2 px-3 text-start -outline-offset-2! ${
            past || outside ? 'text-stone-500' : 'font-semibold text-stone-950'
          }`}
        >
          <time
            dateTime={day}
            aria-current={day === today ? 'date' : undefined}
            className="shrink-0 text-sm"
          >
            <DayNumber isToday={day === today} className="-mx-1.5 px-1.5 py-0.5">
              {named || day.endsWith('-01') ? format.dayMonth(day) : format.dayNumber(day)}
            </DayNumber>
          </time>
          <span
            className={`truncate text-2xs font-normal ${says ? tone : beyond > 0 ? 'font-medium text-amber-800' : 'text-stone-600'}`}
          >
            {says ??
              (beyond > 0
                ? text.over(format.shortDuration(beyond))
                : minutes > 0
                  ? format.shortDuration(minutes)
                  : null)}
          </span>
        </Popover.Trigger>
        <div className="min-h-0 flex-1 px-1.5 pb-0.5">
          {deadlines.map((deadline) => (
            <DeadlineBlock key={keyOf(deadline)} {...deadline} />
          ))}
          {visible.map(({ id, ...line }) => (
            <MonthLine key={id} {...line} info={info} />
          ))}
          {more > 0 ? (
            <Popover.Trigger
              className={
                'ms-3.5 block h-4.5 cursor-pointer rounded-md px-1.5 text-xs text-quiet hover:bg-tint hover:text-tint-words'
              }
            >
              {say(words.more, { count: more })}
            </Popover.Trigger>
          ) : null}
          {free && !says ? (
            <p className="px-1.5 text-xs leading-4.5 text-stone-500">{text.keptFree}</p>
          ) : null}
        </div>
        <DayPopup
          info={info}
          anchor={head}
          finalFocus={() => opener.current?.isConnected || head.current}
        />
      </Popover.Root>
    </section>
  );
}

/** One topic; the mark is only on a project's first, so its topics read as one group. */
function MonthLine({
  source,
  entries,
  title,
  first,
  info,
}: {
  source: DaySource;
  entries: ShownDayEntry[];
  title: string;
  first: boolean;
  info: DayInfo;
}) {
  const { say } = useWords();
  const { all, format } = useCalendar();
  const { canDrag, isDragged, drag } = useDragItems(source, entries, info.day);
  const done = entries.every((i) => i.isDone);
  return (
    <Popover.Trigger
      {...drag}
      data-source={source.id}
      data-items={entries.map((i) => i.id).join(' ')}
      style={ink(source)}
      title={entries.map((i) => i.title).join('\n')}
      // The marks, in words.
      aria-label={format.facts([
        title,
        ...(all.length > 1 ? [source.name] : []),
        ...(done ? [say(words.done)] : []),
      ])}
      className={`calendar-ink flex h-4.5 w-full items-center gap-1.5 rounded-md px-1.5 text-start text-xs leading-4 hover:bg-tint data-popup-open:bg-tint -outline-offset-2! ${
        canDrag ? 'cursor-grab' : 'cursor-pointer'
      } ${done ? 'text-stone-500' : 'text-stone-900'} ${isDragged ? 'opacity-40' : ''}`}
    >
      <span className="grid w-2.5 shrink-0 place-items-center">
        {done ? (
          <Icon name="check" size={10} className="text-stone-400" />
        ) : first ? (
          <ProjectDot />
        ) : null}
      </span>
      <Name className="flex-1 truncate">{title}</Name>
    </Popover.Trigger>
  );
}
