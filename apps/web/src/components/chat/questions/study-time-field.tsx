import { useLingui } from '@lingui/react/macro';
import { WEEKDAYS, type Weekday } from '@fairuz/contracts';
import { useState } from 'react';
import { PencilLoop } from '../../artifacts/quiz/ink.tsx';
import { useDayFormat } from '../../../lib/day-format.ts';
import { moveFocus } from './focus.ts';

const MINUTES = [15, 30, 45, 60, 90, 120, 180];
/** Short names fit seven to a row, except where they are whole words, as in Arabic. */
const LONGEST_SHORT_NAME = 4;

/** How long on a study day, and on which days. Every day until told otherwise. */
export function StudyTimeField({
  minutes,
  weekdays,
  disabled,
  onMinutes,
  onToggleDay,
}: {
  minutes: number | null;
  weekdays: readonly Weekday[];
  disabled: boolean;
  onMinutes: (minutes: number) => void;
  onToggleDay: (weekday: Weekday) => void;
}) {
  const { t } = useLingui();
  const format = useDayFormat();
  // The loop is drawn in when it is made here and now; an answer opened again already has it.
  const [justPicked, setJustPicked] = useState<number | null>(null);
  // A time of the tutor's own, such as 50 minutes, can be chosen back.
  const [first] = useState(minutes);
  const choices = [
    ...new Set([...MINUTES, ...[first, minutes].filter((m) => m !== null)]),
  ].toSorted((a, b) => a - b);
  const short = format.week.every((d) => format.weekday(d).length <= LONGEST_SHORT_NAME);
  return (
    <div className="@container pt-1 pb-2">
      <div
        role="radiogroup"
        aria-label={t`Time per day`}
        onKeyDown={(e) => moveFocus(e, '[role="radio"]')}
        className="-mx-2 flex flex-wrap gap-x-1.5 gap-y-1"
      >
        {choices.map((m, i) => {
          const on = m === minutes;
          return (
            <button
              key={m}
              type="button"
              role="radio"
              tabIndex={on || (minutes === null && i === 0) ? 0 : -1}
              aria-checked={on}
              disabled={disabled}
              onClick={() => {
                setJustPicked(on ? null : m);
                onMinutes(m);
              }}
              className={`cursor-pointer rounded-control px-2 py-1.5 text-sm whitespace-nowrap disabled:cursor-default disabled:text-off-words ${
                on
                  ? 'font-semibold text-stone-950'
                  : 'text-quiet hover:bg-tint hover:text-tint-words'
              }`}
            >
              <span className="relative">
                {on ? <PencilLoop draw={justPicked === m} /> : null}
                {format.duration(m)}
              </span>
            </button>
          );
        })}
      </div>
      <div
        role="group"
        aria-label={t({ message: 'Days', context: 'days of a plan' })}
        className="mt-3 grid max-w-72 grid-cols-7 gap-1"
      >
        {format.week.map((d) => {
          const weekday = WEEKDAYS[d];
          if (!weekday) return null;
          const on = weekdays.includes(weekday);
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              aria-label={format.weekday(d, 'long')}
              disabled={disabled}
              onClick={() => onToggleDay(weekday)}
              className={`h-9 cursor-pointer rounded-control text-2xs transition-colors @min-[15rem]:text-xs motion-reduce:transition-none disabled:cursor-default ${
                on
                  ? 'bg-chosen font-medium text-chosen-words hover:bg-chosen-over'
                  : 'text-stone-500 line-through hover:bg-tint hover:text-tint-words'
              }`}
            >
              {format.weekday(d, short ? 'short' : 'narrow').replace('.', '')}
            </button>
          );
        })}
      </div>
    </div>
  );
}
