import { Popover } from '@base-ui/react/popover';
import { Button, Icon, useWords } from 'fairuz';
import { type DaySource, type ShownDayEntry, StartEntry } from 'fairuz/next';
import type { CSSProperties } from 'react';
import { useCalendar } from './calendar-context';
import { useCalendarView } from './calendar-view';
import { DayPopup, useCanKeepFree } from './day-popup';
import {
  addDays,
  beyondOf,
  type DayInfo,
  isAnyOpen,
  openMinutes,
  type Sheet,
  weekdayOf,
  weeksFrom,
} from './days';
import { useDragged, useDragItems, useDropDay } from './dragging';
import { MonthDay, StuckWeekdays } from './month-view';
import {
  DayNumber,
  DoneBox,
  ink,
  keyOf,
  Name,
  ProjectDot,
  SourceName,
  useRoomText,
  useScrollBack,
} from './parts';
import { DeadlineBlock, EntryPopup } from './popups';
import * as words from './words';

/**
 * One column a day, on white. A project's work is one sheet with its name once, and the minutes
 * stand in one column under the day's total. Work is as tall as it is long, or as its title needs.
 * The weeks after it go on below, as in a month.
 */
export function WeekView() {
  const { days } = useCalendar();
  const { first, cursor, target } = useCalendarView();
  const scroller = useScrollBack<HTMLDivElement>(cursor, target);
  const week = Array.from({ length: 7 }, (_, i) => days.on(addDays(first, i)));
  const fullest = Math.max(90, ...week.map((d) => d.minutes));
  // One row for deadlines all week, so that work starts on one line.
  const deadlines = Math.max(...week.map((d) => d.deadlines.length));
  const sheets = Math.max(...week.map((d) => d.sheets.length));
  // What takes height without being study time: the dates, deadlines, project names and next week.
  const around = 3.5 + deadlines * 3.25 + sheets * 2.1 + 12;
  return (
    <div ref={scroller} className="h-full overflow-auto">
      <div className="min-w-196">
        <div
          className="calendar-week grid grid-cols-7 divide-x divide-stone-200 border-t border-stone-200"
          style={{ '--fullest': fullest, '--around': `${around}rem` } as CSSProperties}
        >
          {week.map((info) => (
            <WeekDay key={info.day} info={info} deadlineRows={deadlines} />
          ))}
        </div>
        {/* What comes after, and somewhere to drag to. */}
        <div>
          <StuckWeekdays />
          {weeksFrom(addDays(first, 7), days).map((later) => (
            <div
              key={later}
              className="calendar-later-week grid grid-cols-7 border-t border-stone-300"
            >
              {week.map(({ day }, i) => (
                <MonthDay key={day} info={days.on(addDays(later, i))} lines={6} named={i === 0} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function WeekDay({ info, deadlineRows }: { info: DayInfo; deadlineRows: number }) {
  const { say } = useWords();
  const { today, format, keepFree, studyAgain } = useCalendar();
  const dragged = useDragged();
  const { over, shut, incoming, says, tone, drop } = useDropDay(info);
  const canKeepFree = useCanKeepFree(info);
  const { day, sheets, deadlines, free } = info;
  const isToday = day === today;
  const past = day < today;
  return (
    <section
      aria-label={format.longDay(day)}
      {...drop}
      className={`group/day flex min-w-0 flex-col transition-opacity motion-reduce:transition-none ${over ? 'bg-chosen-place' : ''} ${shut ? 'opacity-40' : ''}`}
    >
      <Popover.Root>
        <Popover.Trigger
          data-day={day}
          className={`sticky top-0 z-10 flex calendar-day-head w-full shrink-0 cursor-pointer items-baseline justify-between gap-1.5 border-b border-stone-200 px-3 pt-3 text-start hover:bg-tint data-popup-open:bg-tint -outline-offset-2! ${over ? 'bg-chosen-place' : 'bg-white'}`}
        >
          <time
            dateTime={day}
            aria-current={isToday ? 'date' : undefined}
            className={`flex items-baseline gap-1.5 ${past ? 'text-stone-500' : 'text-stone-950'}`}
          >
            <span className="text-lg leading-6 font-semibold">
              <DayNumber isToday={isToday} className="-ms-1.5 me-0.5 px-1.5 py-0.5">
                {format.dayNumber(day)}
              </DayNumber>
            </span>
            <span className="text-xs font-medium">{format.weekday(weekdayOf(day))}</span>
          </time>
          <DayTotal info={info} says={says} tone={tone} />
        </Popover.Trigger>
        <DayPopup info={info} />
      </Popover.Root>

      {deadlineRows > 0 ? (
        <div
          className="shrink-0 space-y-1 px-1.25 pt-1.5"
          style={{ minHeight: `${deadlineRows * 3.25}rem` }}
        >
          {deadlines.map((deadline) => (
            <DeadlineBlock key={keyOf(deadline)} {...deadline} />
          ))}
        </div>
      ) : null}

      <div className="flex flex-1 flex-col gap-1.5 px-1.25 pt-1.5 pb-3">
        {sheets.map((sheet) => (
          <WeekSheet key={sheet.source.id} sheet={sheet} />
        ))}
        {over && dragged ? (
          <div
            className="shrink-0 rounded-xl border-[1.5px] border-dashed border-nuqta px-2 py-1.5 text-xs leading-4 text-chosen-words"
            style={{ minHeight: `calc(var(--minute) * ${incoming})` }}
          >
            <Name className="line-clamp-2">
              {format.names(dragged.entries.map((i) => i.title))}
            </Name>
          </div>
        ) : null}
        {free && !says ? (
          <p className="px-1.5 pt-1 text-xs text-stone-600">{say(words.keptFree)}</p>
        ) : null}
        {(canKeepFree || free) && !dragged ? (
          <Button
            variant="ghost"
            onClick={() => (free ? studyAgain(day) : keepFree(day))}
            className="self-start opacity-0 group-hover/day:opacity-100 focus-visible:opacity-100"
          >
            {say(free ? words.useThisDay : words.keepFree)}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

/** How much is on a day; while something is dragged, how much more it can take. */
function DayTotal({ info, says, tone }: { info: DayInfo; says: string | null; tone: string }) {
  const { say } = useWords();
  const { today, format } = useCalendar();
  const text = useRoomText();
  if (says) return <span className={`truncate text-end text-xs ${tone}`}>{says}</span>;
  if (info.sheets.length === 0) return null;
  const isToday = info.day === today;
  const left = info.sheets.reduce((n, s) => n + openMinutes(s.entries), 0);
  const beyond = beyondOf(info, today);
  if (isToday && !isAnyOpen(info.sheets))
    return (
      <span className="flex items-center gap-1 text-xs text-stone-600">
        <Icon name="check" size={12} />
        {say(words.dayDone)}
      </span>
    );
  if (info.minutes === 0) return null;
  return beyond > 0 ? (
    <span className="truncate text-end text-xs font-medium text-amber-800">
      {text.over(format.shortDuration(beyond))}
    </span>
  ) : (
    <span className="truncate text-end text-xs text-stone-600">
      {isToday && left > 0 && left < info.minutes
        ? say(words.left, { duration: format.shortDuration(left) })
        : format.shortDuration(info.minutes)}
    </span>
  );
}

function WeekSheet({ sheet: { source, entries, day } }: { sheet: Sheet }) {
  const { all } = useCalendar();
  const { canDrag, isDragged, drag } = useDragItems(source, entries, day);
  const allDone = entries.every((i) => i.isDone);
  return (
    <div
      style={ink(source)}
      className={`calendar-ink shrink-0 rounded-xl border ${allDone ? 'border-transparent' : 'calendar-sheet border-stone-200 bg-white'} ${isDragged ? 'opacity-40' : ''}`}
    >
      {/* With one project its name would say the same thing seven times. */}
      {all.length > 1 ? (
        <p
          {...drag}
          className={`flex items-center gap-1.5 px-2 pt-1.5 text-2xs text-stone-600 ${canDrag ? 'cursor-grab' : ''}`}
        >
          <ProjectDot />
          <SourceName source={source} />
        </p>
      ) : null}
      {entries.map((entry, i) => (
        <WeekItem key={entry.id} source={source} entry={entry} day={day} first={i === 0} />
      ))}
    </div>
  );
}

function WeekItem({
  source,
  entry,
  day,
  first,
}: {
  source: DaySource;
  entry: ShownDayEntry;
  day: string;
  first: boolean;
}) {
  const { say } = useWords();
  const { today, next, format } = useCalendar();
  const { canDrag, isDragged, drag } = useDragItems(source, [entry], day);
  const done = entry.isDone;
  const isToday = day === today;
  const isNext = entry === next;
  return (
    <div
      {...drag}
      className={`calendar-work relative ${first ? '' : 'before:absolute before:inset-x-2 before:top-0 before:border-t before:border-stone-200'} ${isDragged ? 'opacity-40' : ''}`}
    >
      <Popover.Root>
        <Popover.Trigger
          data-source={source.id}
          data-items={entry.id}
          style={{ minHeight: `calc(var(--minute) * ${entry.minutes})` }}
          className={`${done && !isToday ? '' : 'calendar-item'} flex w-full items-start gap-1 rounded-xl px-2 py-1.5 text-start text-xs leading-4 hover:bg-tint data-popup-open:bg-tint ${canDrag ? 'cursor-grab' : 'cursor-pointer'} -outline-offset-2! ${isToday ? 'ps-6.75' : ''} ${isNext ? 'pb-10' : ''}`}
        >
          <Name
            className={`flex-1 wrap-break-word ${done ? 'text-stone-500' : 'font-medium text-stone-950'}`}
          >
            {entry.title}
          </Name>
          {done && !isToday ? (
            <>
              <Icon name="check" size={12} className="mt-0.5 shrink-0 text-stone-500" />
              <span className="sr-only">{say(words.done)}</span>
            </>
          ) : (
            <span className="shrink-0 text-2xs text-stone-600">
              {entry.minutes > 0 ? format.shortDuration(entry.minutes) : null}
            </span>
          )}
        </Popover.Trigger>
        <EntryPopup source={source} entry={entry} />
      </Popover.Root>
      {isToday ? (
        <DoneBox source={source} entry={entry} className="absolute! start-2 top-1.75 size-3.5!" />
      ) : null}
      {isNext ? (
        <StartEntry
          sourceId={source.id}
          entryId={entry.id}
          variant="primary"
          className="absolute start-6.75 bottom-2"
        />
      ) : null}
    </div>
  );
}
