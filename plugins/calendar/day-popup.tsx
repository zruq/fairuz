import { Popover } from '@base-ui/react/popover';
import { Button, useWords } from 'fairuz';
import type { ComponentProps } from 'react';
import { useCalendar } from './calendar-context';
import { useCalendarView } from './calendar-view';
import { type DayInfo, isAnyOpen } from './days';
import { DoneBox, ink, keyOf, Name } from './parts';
import { DeadlineBlock, SourceLink, PopupBox } from './popups';
import * as words from './words';

/** Whether there is anything to keep the day free of. */
export function useCanKeepFree({ day, free, studied, sheets }: DayInfo): boolean {
  const { today } = useCalendar();
  return day >= today && !free && (studied || isAnyOpen(sheets));
}

/** A whole day, in every project. */
export function DayPopup({
  info,
  side = 'bottom',
  ...popup
}: {
  info: DayInfo;
} & Partial<Omit<ComponentProps<typeof PopupBox>, 'children'>>) {
  const { say } = useWords();
  const { format, keepFree, studyAgain } = useCalendar();
  const { openWeek, view } = useCalendarView();
  const { day, sheets, minutes, free, deadlines } = info;
  const canKeepFree = useCanKeepFree(info);
  return (
    <PopupBox side={side} {...popup}>
      <div className="flex items-baseline justify-between gap-3 px-4 pt-3.5">
        <Popover.Title className="text-sm font-semibold text-stone-950">
          {format.longDay(day)}
        </Popover.Title>
        {minutes > 0 ? (
          <span className="shrink-0 text-xs text-stone-600">{format.duration(minutes)}</span>
        ) : null}
      </div>
      <div className="max-h-96 space-y-3.5 overflow-y-auto px-4 py-3">
        {deadlines.map((deadline) => (
          <DeadlineBlock key={keyOf(deadline)} {...deadline} />
        ))}
        {sheets.map(({ source, entries }) => (
          <div key={source.id} style={ink(source)} className="calendar-ink">
            <SourceLink source={source} />
            <ul className="mt-1.5 space-y-1.5">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-center gap-2 text-sm leading-4.5">
                  <DoneBox source={source} entry={entry} />
                  <Name
                    className={`flex-1 truncate ${entry.isDone ? 'text-stone-500' : 'text-stone-950'}`}
                  >
                    {entry.title}
                  </Name>
                  <span className="shrink-0 text-xs text-stone-600">
                    {entry.minutes > 0 ? format.duration(entry.minutes) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {free ? (
          <p className="text-xs text-stone-600">{say(words.keptFree)}</p>
        ) : sheets.length === 0 && deadlines.length === 0 ? (
          <p className="text-xs text-stone-600">{say(words.nothingPlanned)}</p>
        ) : null}
      </div>
      {canKeepFree || free || view !== 'week' ? (
        <div className="flex gap-1.5 border-t border-stone-200 px-4 py-3">
          {canKeepFree || free ? (
            <Button onClick={() => (free ? studyAgain(day) : keepFree(day))}>
              {say(free ? words.useThisDay : words.keepThisDayFree)}
            </Button>
          ) : null}
          {view === 'week' ? null : (
            <Button variant="ghost" onClick={() => openWeek(day)}>
              {say(words.openWeek)}
            </Button>
          )}
        </div>
      ) : null}
    </PopupBox>
  );
}
