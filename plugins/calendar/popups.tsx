import { Popover } from '@base-ui/react/popover';
import { Button, Icon, Menu, useWords } from 'fairuz';
import { type DaySource, EntryDetails, openDays, type ShownDayEntry } from 'fairuz/next';
import type { ComponentProps, ReactNode } from 'react';
import { useCalendar } from './calendar-context';
import { addDays, canGoTo, type Deadline, roomAfter } from './days';
import { ink, Name, ProjectDot, SourceName, useRoomText } from './parts';
import * as words from './words';

type Side = ComponentProps<typeof Popover.Positioner>['side'];

/** How far ahead "Move to" lists days. */
const MOVE_DAYS = 28;

export function PopupBox({
  side,
  anchor,
  finalFocus,
  label,
  children,
}: {
  side: Side;
  /** What it stands by, when that is not the button that opened it. */
  anchor?: ComponentProps<typeof Popover.Positioner>['anchor'];
  finalFocus?: ComponentProps<typeof Popover.Popup>['finalFocus'];
  /** Said to those who don't see it, without a `Popover.Title`. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <Popover.Portal>
      <Popover.Positioner
        side={side}
        anchor={anchor}
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="z-50 outline-none"
      >
        <Popover.Popup
          finalFocus={finalFocus}
          aria-label={label}
          className="fairuz-sheet w-80 origin-(--transform-origin) transition-[scale,opacity] duration-100 data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0 motion-reduce:transition-none"
        >
          {children}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  );
}

/** Everything about one thing to do, and what can be done with it. */
export function EntryPopup({
  source,
  entry,
  side = 'inline-end',
}: {
  source: DaySource;
  entry: ShownDayEntry;
  side?: Side;
}) {
  return (
    <PopupBox side={side} label={entry.title}>
      <EntryDetails sourceId={source.id} entryId={entry.id} />
    </PopupBox>
  );
}

/** The name of the project over its work, which opens what that is from. */
export function SourceLink({ source }: { source: DaySource }) {
  const { say } = useWords();
  return (
    <button
      type="button"
      title={say(words.open)}
      onClick={() => openDays(source.id)}
      className={
        '-mx-1 flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-1 text-xs text-quiet hover:bg-tint hover:text-tint-words'
      }
    >
      <ProjectDot />
      <SourceName source={source} />
      <Icon name="forward" size={9} className="shrink-0 text-stone-500" />
    </button>
  );
}

/** The next four weeks, each with what the move would do to it. */
export function MoveMenu({ source, entry }: { source: DaySource; entry: ShownDayEntry }) {
  const { say } = useWords();
  const { today, days, format, move } = useCalendar();
  const text = useRoomText();
  const choices = Array.from({ length: MOVE_DAYS }, (_, i) => addDays(today, i)).filter(
    (d) => d !== entry.day && canGoTo([entry], d, today),
  );
  // It can't be moved, or nothing is left before its last day.
  if (choices.length === 0) return null;
  const roomOn = (day: string) => {
    const room = roomAfter(source, days.on(day), entry.minutes);
    if (room === 'kept_free') return { hint: text.keptFree };
    if (room === 'day_off') return { hint: text.dayOff };
    if (room === null) return {};
    return room < 0
      ? { hint: text.over(format.duration(-room)) }
      : { hint: text.fits, recommended: true };
  };
  return (
    <Menu
      trigger={
        <Button
          variant="ghost"
          icon="more"
          aria-label={say(words.moveItem, { title: entry.title })}
        />
      }
      title={say(words.moveTo)}
      items={choices.map((day) => ({
        label: day === today ? say(words.today) : format.day(day),
        ...roomOn(day),
        onSelect: () => move(source, [entry], day),
      }))}
    />
  );
}

/** A deadline such as an exam on its day: the one solid block here. Opens what it is of. */
export function DeadlineBlock({ source, entry }: Deadline) {
  const { say } = useWords();
  return (
    <button
      type="button"
      title={say(words.open)}
      onClick={() => openDays(source.id)}
      style={ink(source)}
      className={
        'calendar-deadline block w-full cursor-pointer rounded-control bg-main px-2 py-1.5 text-start text-xs leading-4 text-main-words hover:bg-main-over'
      }
    >
      <span className="flex items-center gap-1.5">
        <ProjectDot />
        <Name>{entry.title}</Name>
      </span>
      <SourceName source={source} className="font-semibold" />
    </button>
  );
}
