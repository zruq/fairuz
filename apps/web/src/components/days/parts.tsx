import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { daysBetween } from '@fairuz/contracts';
import type { DaySource, ShownDayEntry } from 'fairuz/next';
import type { CSSProperties } from 'react';
import { useDayFormat, useToday } from '../../lib/day-format.ts';
import { isolate } from '../../lib/isolate.ts';
import { CheckIcon } from '../ui/icons.tsx';
import type { ShownSource } from './day-sources.ts';
import { useDaysHere } from './days-context.ts';
import './days.css';
import { type DayInfo, isAnyOpen, openMinutes } from './days.ts';

/** With the class `day-ink`, gives an element and what is inside it the project's mark. */
export const ink = ({ hue }: Pick<DaySource, 'hue'>) => ({ '--hue': hue }) as CSSProperties;

/** A title or name, which may be in another script than the interface. */
export function Name({
  children,
  className = 'truncate',
}: {
  children: string;
  className?: string;
}) {
  return (
    <span dir="auto" className={`day-name block min-w-0 ${className}`}>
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

/** In the project's color. */
export function ProjectDot() {
  return (
    <svg width={9} height={9} viewBox="0 0 12 12" aria-hidden className="shrink-0">
      <circle cx={6} cy={6} r={4.7} fill="var(--mark)" />
    </svg>
  );
}

/** Nothing where it can't be ticked, unless it is done. */
export function DoneBox({ source, entry }: { source: ShownSource; entry: ShownDayEntry }) {
  const { t } = useLingui();
  const { setDone } = useDaysHere();
  if (!entry.canTick) {
    return entry.isDone ? (
      <CheckIcon size={14} className="text-stone-500" aria-label={t`Done`} />
    ) : null;
  }
  return (
    <input
      type="checkbox"
      checked={entry.isDone}
      aria-label={t({
        message: `Done: ${ph({ title: entry.title })}`,
        comment: 'Checkbox of a study plan item',
      })}
      onChange={(e) => setDone(source, entry, e.target.checked)}
      className="fairuz-checkbox"
    />
  );
}

/** What is said about the room on a day. `duration` is written out, e.g. "30 min" or "30m". */
export function useRoomText() {
  const { t } = useLingui();
  return {
    keptFree: t({ message: 'Kept free', comment: 'A day without study, on request' }),
    dayOff: t({
      message: 'Day off',
      comment: 'A weekday the study plan does not use; not one the learner asked to keep free',
    }),
    fits: t({
      message: 'Fits',
      comment: 'What is moved to a day fits in the study time its plan still has on it',
    }),
    over: (duration: string) =>
      t({
        message: `${duration} over`,
        comment: 'How far a day goes past its study time, e.g. “30m over”',
      }),
  };
}

/** How much is on a day; for today, how much is left of it. */
export function useDaySummary() {
  const { t } = useLingui();
  const { today, format } = useDaysHere();
  const { keptFree } = useRoomText();
  return ({ day, sheets, minutes, free }: DayInfo) => {
    const left = sheets.reduce((n, s) => n + openMinutes(s.entries), 0);
    if (left > 0) {
      return day === today
        ? t({
            message: `${ph({ duration: format.duration(left) })} left`,
            comment: 'Work still to do today, e.g. “45m left”',
          })
        : format.duration(minutes);
    }
    // Nobody said how long the rest takes.
    if (isAnyOpen(sheets)) return null;
    if (free) return keptFree;
    return sheets.length > 0
      ? t({ message: 'All done', comment: 'Everything planned is finished' })
      : t`Nothing planned.`;
  };
}

/** “Exam in 19 days”, for whatever is due. */
export function useDeadlineIn(): (deadline: { title: string; day: string }) => string {
  const { t } = useLingui();
  const format = useDayFormat();
  const today = useToday();
  return ({ title, day }) =>
    t({
      message: `${ph({ title: isolate(title) })} ${ph({ when: format.inDays(daysBetween(today, day)) })}`,
      comment:
        'title is something due, such as “Exam” or “Essay”, and when is such as “in 19 days” or “tomorrow”',
    });
}
