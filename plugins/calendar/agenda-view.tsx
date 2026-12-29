import { Popover } from '@base-ui/react/popover';
import { Button, Markdown, useWords } from 'fairuz';
import { type DaySource, EntryFacts, type ShownDayEntry, StartEntry } from 'fairuz/next';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useCalendar } from './calendar-context';
import { useCalendarView } from './calendar-view';
import { DayPopup } from './day-popup';
import { addDays, beyondOf, type DayInfo, type Sheet } from './days';
import { useDragItems, useDropDay } from './dragging';
import {
  DoneBox,
  ink,
  keyOf,
  Name,
  ProjectDot,
  SourceName,
  useDaySummary,
  useRoomText,
} from './parts';
import { DeadlineBlock, EntryPopup, MoveMenu } from './popups';
import * as words from './words';

/** Today, ready to start, and every day after it up to the last with something on it. */
export function AgendaView() {
  const { days, sources, today, now } = useCalendar();
  const { target } = useCalendarView();
  const scroller = useRef<HTMLDivElement>(null);
  const later = useMemo(() => {
    const all = new Set<string>(now.freeDays);
    for (const { entries } of sources) {
      for (const { day, isDone } of entries) if (day && !isDone) all.add(day);
    }
    return [...all].filter((d) => d > today).toSorted();
  }, [sources, now, today]);

  const list = useRef(later);
  list.current = later;
  useLayoutEffect(() => {
    if (!target || !scroller.current) return;
    const day = list.current.find((d) => d >= target.day) ?? list.current.at(-1);
    const el = scroller.current
      .querySelector(`[data-day="${day}"]`)
      ?.closest<HTMLElement>('section');
    scroller.current.scrollTop = target.day <= today || !el ? 0 : el.offsetTop - 12;
  }, [target, today]);

  return (
    <div
      ref={scroller}
      className="relative h-full overflow-y-auto border-t border-stone-200 ps-3 pe-6 pb-8"
    >
      <div className="calendar-agenda">
        <Today info={days.on(today)} />
        <div className="divide-y divide-stone-200">
          {later.map((day) => (
            <LaterDay key={day} info={days.on(day)} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Today({ info }: { info: DayInfo }) {
  const { say } = useWords();
  const { over, says, tone, drop } = useDropDay(info);
  const summary = useDaySummary();
  return (
    <section aria-label={say(words.today)} {...drop} className="calendar-agenda-today">
      <div className={`-mx-3 rounded-lg px-3 pt-2 pb-2 ${over ? 'bg-chosen-place' : ''}`}>
        <div className="flex h-9 items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-stone-950">{say(words.today)}</h2>
          <span className={`text-sm ${says ? tone : 'text-stone-600'}`}>
            {says ?? summary(info)}
          </span>
        </div>
        {info.deadlines.map((deadline) => (
          <DeadlineBlock key={keyOf(deadline)} {...deadline} />
        ))}
        <ul className="divide-y divide-stone-200">
          {info.sheets.flatMap(({ source, entries }) =>
            entries.map((entry) => (
              <TodayItem key={keyOf({ source, entry })} source={source} entry={entry} />
            )),
          )}
        </ul>
      </div>
    </section>
  );
}

function TodayItem({ source, entry }: { source: DaySource; entry: ShownDayEntry }) {
  const { all, today, next } = useCalendar();
  const { canDrag, isDragged, drag } = useDragItems(source, [entry], today);
  return (
    <li
      {...drag}
      // By the first words in it, which are its name.
      dir="auto"
      style={ink(source)}
      className={`calendar-ink flex items-start gap-3 py-4 ${canDrag ? 'cursor-grab' : ''} ${isDragged ? 'opacity-40' : ''}`}
    >
      <span className="grid h-6 place-items-center">
        <DoneBox source={source} entry={entry} />
      </span>
      <div className="min-w-0 flex-1">
        <Popover.Root>
          <Popover.Trigger
            data-source={source.id}
            data-items={entry.id}
            className={`block w-full cursor-pointer rounded-sm text-start text-base leading-6 font-medium hover:underline hover:underline-offset-3 ${entry.isDone ? 'text-stone-500' : 'text-stone-950'}`}
          >
            <span className="calendar-name block">{entry.title}</span>
          </Popover.Trigger>
          <EntryPopup source={source} entry={entry} side="bottom" />
        </Popover.Root>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600">
          {all.length > 1 ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <ProjectDot />
              <SourceName source={source} />
            </span>
          ) : null}
          <EntryFacts sourceId={source.id} entryId={entry.id} />
        </div>
        {entry.about && !entry.isDone ? (
          <div className="mt-2.5">
            <Markdown className="calendar-name font-reading text-[0.9375rem] leading-relaxed text-stone-800">
              {entry.about}
            </Markdown>
          </div>
        ) : null}
      </div>
      {entry.isDone ? null : (
        <span className="flex shrink-0 items-center gap-0.5">
          <StartEntry
            sourceId={source.id}
            entryId={entry.id}
            variant={entry === next ? 'primary' : 'secondary'}
          />
          <MoveMenu source={source} entry={entry} />
        </span>
      )}
    </li>
  );
}

function LaterDay({ info }: { info: DayInfo }) {
  const { say } = useWords();
  const { today, format, studyAgain } = useCalendar();
  const { over, shut, says, tone, drop } = useDropDay(info);
  const text = useRoomText();
  const { day, sheets, deadlines, minutes, free } = info;
  const beyond = beyondOf(info, today);
  return (
    <section
      aria-label={format.longDay(day)}
      {...drop}
      className={`grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 py-3 ${over ? 'bg-chosen-place' : ''} ${shut ? 'opacity-40' : ''}`}
    >
      <Popover.Root>
        <Popover.Trigger
          data-day={day}
          className={
            '-mx-2 cursor-pointer self-start rounded-control px-2 py-1 text-start hover:bg-tint data-popup-open:bg-tint'
          }
        >
          <time dateTime={day} className="block text-sm font-semibold text-stone-950">
            {day === addDays(today, 1) ? say(words.tomorrow) : format.day(day)}
          </time>
          <span className={`block text-xs ${says ? tone : 'text-stone-600'}`}>
            {says ?? (minutes > 0 ? format.duration(minutes) : null)}
          </span>
          {beyond > 0 && !says ? (
            <span className="block text-xs font-medium text-amber-800">
              {text.over(format.duration(beyond))}
            </span>
          ) : null}
        </Popover.Trigger>
        <DayPopup info={info} side="bottom" />
      </Popover.Root>
      <div className="min-w-0 space-y-1">
        {deadlines.map((deadline) => (
          <div key={keyOf(deadline)} className="w-52 max-w-full">
            <DeadlineBlock {...deadline} />
          </div>
        ))}
        {sheets.map((sheet) => (
          <LaterSheet key={sheet.source.id} sheet={sheet} />
        ))}
        {free ? (
          <p className="flex items-center gap-2 px-2 text-sm leading-7 text-stone-600">
            {text.keptFree}
            <Button variant="ghost" onClick={() => studyAgain(day)}>
              {say(words.useThisDay)}
            </Button>
          </p>
        ) : null}
      </div>
    </section>
  );
}

function LaterSheet({ sheet: { source, entries, day } }: { sheet: Sheet }) {
  return (
    <ul style={ink(source)} className="calendar-ink">
      {entries.map((entry, i) => (
        <LaterItem key={entry.id} source={source} entry={entry} day={day} first={i === 0} />
      ))}
    </ul>
  );
}

function LaterItem({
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
  const { all, format } = useCalendar();
  const { canDrag, isDragged, drag } = useDragItems(source, [entry], day);
  return (
    <li className={isDragged ? 'opacity-40' : ''}>
      <Popover.Root>
        <Popover.Trigger
          {...drag}
          data-source={source.id}
          data-items={entry.id}
          className={`flex w-full items-center gap-2 rounded-control px-2 py-1 text-start text-sm hover:bg-tint data-popup-open:bg-tint ${canDrag ? 'cursor-grab' : 'cursor-pointer'}`}
        >
          <span className="grid w-2.5 shrink-0 place-items-center">
            {first ? <ProjectDot /> : null}
          </span>
          <Name className="truncate text-stone-950">{entry.title}</Name>
          {first && all.length > 1 ? (
            <SourceName source={source} className="max-w-1/2 shrink-0 text-xs text-stone-600" />
          ) : null}
          <span className="ms-auto shrink-0 ps-2 text-xs text-stone-600">
            {entry.minutes > 0 ? format.duration(entry.minutes) : null}
          </span>
        </Popover.Trigger>
        <EntryPopup source={source} entry={entry} side="bottom" />
      </Popover.Root>
    </li>
  );
}
