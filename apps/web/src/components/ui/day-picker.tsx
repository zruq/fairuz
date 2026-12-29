import {
  type CalendarDate,
  GregorianCalendar,
  parseDate,
  startOfMonth,
} from '@internationalized/date';
import { useLingui } from '@lingui/react/macro';
import { WEEKDAYS } from '@fairuz/contracts';
import { type ReactNode, useContext, useRef, useState } from 'react';
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  CalendarStateContext,
} from 'react-aria-components/Calendar';
import { I18nProvider } from 'react-aria-components/I18nProvider';
import { useDayFormat } from '../../lib/day-format.ts';
import { buttonLook } from './button.tsx';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from './icons.tsx';
import './day-picker.css';

/** The buttons of React Aria, which the calendar needs, with the look of ours. */
const TITLE = { ...buttonLook({ variant: 'ghost', more: true }), className: 'fairuz-btn' };
const ARROW = { ...buttonLook({ variant: 'ghost', alone: true }), className: 'fairuz-btn' };
/** Every month takes this many, so that nothing moves from one to the next. */
const WEEKS = 6;

/** Dates are Gregorian everywhere in the app, whatever the region would use. */
const gregorian = () => new GregorianCalendar();

interface DayPickerProps {
  value: string | null;
  onPick: (day: string) => void;
  /** The first day that can be picked. */
  min: string;
  /** The last one. */
  max?: string;
  /** Between them, only these can be picked. */
  days?: ReadonlySet<string>;
  label: string;
  disabled?: boolean;
  /** The keyboard goes to its days as it appears. */
  takesFocus?: boolean;
}

/**
 * A month to pick a day from, in the interface language and the week of the learner's region. Its
 * name opens the months of the year, and from there the arrows go from year to year.
 */
export function DayPicker({
  value,
  onPick,
  min,
  max,
  days,
  label,
  disabled = false,
  takesFocus = false,
}: DayPickerProps) {
  const format = useDayFormat();
  return (
    <I18nProvider locale={format.locale}>
      <Calendar
        aria-label={label}
        value={value ? parseDate(value) : null}
        minValue={parseDate(min)}
        maxValue={max ? parseDate(max) : null}
        isDateUnavailable={(day) => days?.has(day.toString()) === false}
        onChange={(day) => onPick(day.toString())}
        firstDayOfWeek={WEEKDAYS[format.week[0] ?? 1]}
        createCalendar={gregorian}
        isDisabled={disabled}
        autoFocus={takesFocus}
        className="day-picker"
      >
        <Month
          value={value}
          min={parseDate(min)}
          max={max ? parseDate(max) : null}
          days={days}
          disabled={disabled}
          onPick={onPick}
        />
      </Calendar>
    </I18nProvider>
  );
}

function Month({
  value,
  min,
  max,
  days,
  disabled,
  onPick,
}: {
  value: string | null;
  min: CalendarDate;
  max: CalendarDate | null;
  days: ReadonlySet<string> | undefined;
  disabled: boolean;
  onPick: (day: string) => void;
}) {
  const { t } = useLingui();
  const format = useDayFormat();
  const calendar = useContext(CalendarStateContext);
  /** The year whose months are shown, in place of the days. */
  const [year, setYear] = useState<number | null>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  if (!calendar) return null;
  const shown = calendar.visibleRange.start;
  const weeks = calendar.getWeeksInMonth(shown);

  const isOff = (day: CalendarDate) =>
    day.compare(min) < 0 ||
    (max !== null && day.compare(max) > 0) ||
    days?.has(day.toString()) === false;

  function goTo(month: CalendarDate) {
    calendar?.setFocusedDate(month.compare(min) < 0 ? min : month);
    calendar?.setFocused(true);
    setYear(null);
  }

  // React Aria leaves the days around the month out of reach. They can be picked like the others.
  const beside = (day: CalendarDate) => (
    <td key={day.toString()}>
      <button
        type="button"
        // The arrow keys get there by turning to its month.
        tabIndex={-1}
        aria-hidden
        disabled={disabled || isOff(day)}
        data-beside
        data-chosen={day.toString() === value || undefined}
        onClick={() => {
          calendar.setFocusedDate(day);
          onPick(day.toString());
        }}
        className="day-picker-cell"
      >
        {format.dayNumber(day.toString())}
      </button>
    </td>
  );

  // React Aria's calendar has buttons of its own by name; no name means none of those.
  const title = (words: ReactNode, onPress: () => void) => (
    <Button
      ref={titleRef}
      slot={null}
      aria-expanded={year !== null}
      isDisabled={disabled}
      onPress={onPress}
      {...TITLE}
    >
      <span className="font-semibold first-letter:uppercase">{words}</span>
      <ChevronDownIcon
        size={10}
        className={`transition-transform motion-reduce:transition-none ${year === null ? '' : 'rotate-180'}`}
      />
    </Button>
  );

  if (year !== null) {
    const months = Array.from({ length: 12 }, (_, i) => shown.set({ year, month: i + 1, day: 1 }));
    return (
      <>
        <div className="day-picker-head">
          <Button
            slot={null}
            aria-label={t`Previous year`}
            isDisabled={year <= min.year}
            onPress={() => {
              // It is about to be off, and would take the keyboard's place with it.
              if (year - 1 <= min.year) titleRef.current?.focus();
              setYear(year - 1);
            }}
            {...ARROW}
          >
            <ChevronLeftIcon size={16} />
          </Button>
          {title(format.year(shown.set({ year }).toString()), () => setYear(null))}
          <Button
            slot={null}
            aria-label={t`Next year`}
            isDisabled={max !== null && year >= max.year}
            onPress={() => {
              if (max !== null && year + 1 >= max.year) titleRef.current?.focus();
              setYear(year + 1);
            }}
            {...ARROW}
          >
            <ChevronRightIcon size={16} />
          </Button>
        </div>
        <div className="day-picker-body">
          <div className="day-picker-months">
            {months.map((month) => {
              const isShown = month.compare(shown) === 0;
              return (
                <button
                  key={month.month}
                  type="button"
                  aria-label={format.month(month.toString())}
                  aria-current={isShown ? 'true' : undefined}
                  data-chosen={isShown || undefined}
                  disabled={
                    month.compare(startOfMonth(min)) < 0 || (max !== null && month.compare(max) > 0)
                  }
                  onClick={() => goTo(month)}
                  className="day-picker-cell"
                >
                  {format.monthName(month.toString())}
                </button>
              );
            })}
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="day-picker-head">
        <Button slot="previous" aria-label={t`Previous month`} {...ARROW}>
          <ChevronLeftIcon size={16} />
        </Button>
        {title(format.month(shown.toString()), () => setYear(shown.year))}
        <Button slot="next" aria-label={t`Next month`} {...ARROW}>
          <ChevronRightIcon size={16} />
        </Button>
      </div>
      <div className="day-picker-body">
        <CalendarGrid>
          <CalendarGridHeader>
            {(day) => <CalendarHeaderCell>{day}</CalendarHeaderCell>}
          </CalendarGridHeader>
          <CalendarGridBody>
            {(day) =>
              day.month === shown.month ? (
                <CalendarCell
                  date={day}
                  className="day-picker-cell"
                  render={(props, { isSelected, isToday, isDisabled, isUnavailable }) => (
                    <div
                      {...props}
                      data-chosen={isSelected || undefined}
                      data-now={isToday || undefined}
                      data-off={isDisabled || isUnavailable || undefined}
                    />
                  )}
                />
              ) : (
                beside(day)
              )
            }
          </CalendarGridBody>
          <tbody aria-hidden>
            {Array.from({ length: WEEKS - weeks }, (_, i) => (
              <tr key={i}>
                {calendar.getDatesInWeek(weeks + i, shown).map((day) => day && beside(day))}
              </tr>
            ))}
          </tbody>
        </CalendarGrid>
      </div>
    </>
  );
}
