import { useWords } from 'fairuz';
import type { DaySource } from 'fairuz/next';
import { useCalendar } from './calendar-context';
import type { DayInfo } from './days';
import { useDropDay } from './dragging';
import { ink, keyOf, ProjectDot } from './parts';
import * as words from './words';

/** Under each date, how full the day is, or what is due on it. */
export function SmallDay({
  info,
  only,
  picked,
  onPick,
  tabIndex,
}: {
  info: DayInfo;
  /** The one source `info` is about, when it is not about all of them. */
  only?: DaySource | undefined;
  /** Whether its work is shown, where that is what picking a day does. */
  picked?: boolean;
  onPick: () => void;
  tabIndex?: number;
}) {
  const { say } = useWords();
  const { today, format, days } = useCalendar();
  const { over, shut, says, tone, drop } = useDropDay(info);
  const { day, sheets, deadlines, free, minutes } = info;
  const isToday = day === today;
  const past = day < today;
  const fullest = only ? 60 : Math.max(60, days.fullest);
  return (
    <button
      type="button"
      data-day={day}
      tabIndex={tabIndex}
      {...drop}
      onClick={onPick}
      aria-pressed={picked}
      aria-label={format.facts([
        format.longDay(day),
        ...(minutes > 0 ? [format.duration(minutes)] : []),
        ...deadlines.map(({ source, entry }) =>
          say(words.deadlineOf, { title: entry.title, name: source.name }),
        ),
        ...(free ? [say(words.keptFree)] : []),
      ])}
      aria-current={isToday ? 'date' : undefined}
      className={`calendar-small-day ${over ? 'z-10 bg-chosen!' : ''} ${shut ? 'opacity-35' : ''} ${
        deadlines.length > 0 ? 'is-due' : past || (only && sheets.length === 0) ? 'is-quiet' : ''
      }`}
    >
      <span>{format.dayNumber(day)}</span>
      <span className="calendar-small-marks">
        {deadlines.length > 0 ? (
          deadlines.map((deadline) => (
            <span key={keyOf(deadline)} style={ink(deadline.source)} className="calendar-ink">
              <ProjectDot size={7} />
            </span>
          ))
        ) : sheets.length > 0 ? (
          <i
            className={only ? 'calendar-ink [--fill:var(--mark)]' : past ? 'is-past' : ''}
            style={{
              ...(only ? ink(only) : {}),
              width: `${Math.round(4 + Math.min(1, minutes / fullest) * 12)}px`,
            }}
          />
        ) : null}
      </span>
      {over ? (
        <span
          className={`pointer-events-none absolute bottom-full fairuz-sheet mb-1 px-2 py-0.5 text-xs whitespace-nowrap ${tone}`}
        >
          {says}
        </span>
      ) : null}
    </button>
  );
}
