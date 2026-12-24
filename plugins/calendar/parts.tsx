import { Icon, useWords } from 'fairuz';
import type { DaySource, ShownDayEntry } from 'fairuz/next';
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { useCalendar } from './calendar-context';
import { type DayInfo, type Deadline, isAnyOpen, openMinutes } from './days';
import * as words from './words';

/** Two sources can use the same id. */
export const keyOf = ({ source, entry }: Deadline) => `${source.id}/${entry.id}`;

/** With the class `calendar-ink`, gives an element and what is inside it the project's mark. */
export const ink = ({ hue }: DaySource) => ({ '--hue': hue }) as CSSProperties;

/** The tooltip of a button whose work a key does too. */
export function useTitleWithKey() {
  const { say } = useWords();
  return (name: string, key: string) => say(words.withKey, { name, key: key.toUpperCase() });
}

/** A title or name, which may be in another script than the app. */
export function Name({
  children,
  className = 'truncate',
}: {
  children: string;
  className?: string;
}) {
  return (
    <span dir="auto" className={`calendar-name block min-w-0 ${className}`}>
      {children}
    </span>
  );
}

/**
 * What something is called. Where there is little room the name of its project shrinks first: its own
 * tells it from the others of that, and the project has its colour as well.
 */
export function SourceName({
  source: { projectName, ownName },
  className = '',
}: {
  source: Pick<DaySource, 'projectName' | 'ownName'>;
  className?: string;
}) {
  if (!ownName) return <Name className={`truncate ${className}`}>{projectName}</Name>;
  return (
    <span className={`flex min-w-0 ${className}`}>
      <Name className="min-w-[2.5em] truncate">{projectName}</Name>
      <span className="shrink-0 whitespace-pre"> · </span>
      <Name className="max-w-3/4 shrink-0 truncate">{ownName}</Name>
    </span>
  );
}

/** In the project's colour. Hollow for a hidden project. */
export function ProjectDot({ size = 9, hollow = false }: { size?: number; hollow?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden className="shrink-0">
      <circle
        cx={6}
        cy={6}
        r={hollow ? 4 : 4.7}
        fill={hollow ? 'none' : 'var(--mark)'}
        stroke="var(--mark)"
        strokeWidth={hollow ? 1.4 : 0}
      />
    </svg>
  );
}

/** Nothing where it can't be ticked, unless it is done. */
export function DoneBox({
  source,
  entry,
  className = '',
}: {
  source: DaySource;
  entry: ShownDayEntry;
  className?: string;
}) {
  const { say } = useWords();
  const { setDone } = useCalendar();
  if (!entry.canTick) {
    return entry.isDone ? (
      <Icon name="check" size={12} className={`text-stone-500 ${className}`} />
    ) : null;
  }
  return (
    <input
      type="checkbox"
      checked={entry.isDone}
      aria-label={say(words.doneTitle, { title: entry.title })}
      onChange={(e) => setDone(source, entry, e.target.checked)}
      className={`fairuz-checkbox ${className}`}
    />
  );
}

/** What is said about the room on a day. `duration` is written out, e.g. "30 min" or "30m". */
export function useRoomText() {
  const { say } = useWords();
  return {
    keptFree: say(words.keptFree),
    dayOff: say(words.dayOff),
    fits: say(words.fits),
    full: say(words.full),
    over: (duration: string) => say(words.over, { duration }),
    room: (duration: string) => say(words.room, { duration }),
  };
}

/** How much is on a day; for today, how much is left of it. */
export function useDaySummary() {
  const { say } = useWords();
  const { today, format } = useCalendar();
  return ({ day, sheets, minutes, free }: DayInfo) => {
    const left = sheets.reduce((n, s) => n + openMinutes(s.entries), 0);
    if (left > 0) {
      return day === today
        ? say(words.left, { duration: format.duration(left) })
        : format.duration(minutes);
    }
    // Nobody said how long the rest takes.
    if (isAnyOpen(sheets)) return null;
    if (free) return say(words.keptFree);
    return say(sheets.length > 0 ? words.allDone : words.nothingPlanned);
  };
}

/** An element's height in pixels, 0 until it is on screen. */
export function useHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, height };
}

/** For what scrolls: back to its top when they go to another day, or to today. */
export function useScrollBack<T extends HTMLElement>(cursor: string, target: object | null) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [cursor, target]);
  return ref;
}

/** Today's date is on a solid square. The number stays where it would be without one. */
export function DayNumber({
  children,
  isToday,
  className,
}: {
  children: ReactNode;
  isToday: boolean;
  /** Of the square. */
  className: string;
}) {
  return isToday ? (
    <span
      className={`rounded-lg bg-indigo-600 font-semibold text-stone-50 forced-color-adjust-none ${className}`}
    >
      {children}
    </span>
  ) : (
    children
  );
}
