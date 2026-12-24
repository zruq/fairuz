import { Button, Dialog, useWords } from 'fairuz';
import { PickDay } from 'fairuz/next';
import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { addDays, daysBetween } from './days';
import { useFormat } from './format';
import { FlagIcon, WatchIcon } from './icons';
import { isBehind } from './parts';
import { isPlanOver, type PlanEdit } from './plan';
import { usePlan } from './plan-context';
import * as words from './words';

export type Changing = 'time' | 'exam';

/** The time and the exam a plan is made for. A click changes them, which moves its days. */
export function PlanFacts({ onChange }: { onChange: (what: Changing) => void }) {
  const { say } = useWords();
  const { plan, now } = usePlan();
  const { today } = now;
  const format = useFormat();
  const { exam } = plan;
  const duration = format.duration(plan.minutes);
  const time =
    plan.weekdays.length === 7
      ? say(words.everyDay, { duration })
      : say(words.onDays, { duration, days: format.weekdays(plan.weekdays) });
  return (
    <div className="study-plan-facts">
      <button
        type="button"
        title={say(words.changeTime)}
        // From the day of the exam on there is nothing left to put on days.
        disabled={isBehind(exam, today)}
        onClick={() => onChange('time')}
      >
        <WatchIcon size={13} />
        {time}
      </button>
      <button
        type="button"
        title={exam ? say(words.changeExam) : undefined}
        onClick={() => onChange('exam')}
      >
        <FlagIcon size={13} />
        {exam ? (
          <span>
            {say(words.examOn, { day: format.day(exam) })}
            {isPlanOver(plan, today) ? null : ` ${format.inDays(daysBetween(today, exam))}`}
          </span>
        ) : (
          say(words.addExam)
        )}
      </button>
    </div>
  );
}

type Settings = Omit<Extract<PlanEdit, { kind: 'settings' }>, 'kind'>;

/** Says what a change does to the plan, and makes it only with the button that says so. */
function SettingsDialog({
  title,
  effect,
  change,
  onClose,
  children,
}: {
  title: string;
  effect: string;
  /** What is not as the plan has it; null when all of it is. */
  change: Settings | null;
  onClose: () => void;
  children: (isSaving: boolean) => ReactNode;
}) {
  const { say } = useWords();
  const { save } = usePlan();
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const update = async (settings: Settings) => {
    setIsSaving(true);
    setHasFailed(false);
    try {
      await save({ kind: 'settings', ...settings });
      onClose();
    } catch {
      // What they chose stays, to try it again.
      setIsSaving(false);
      setHasFailed(true);
    }
  };
  return (
    <Dialog
      title={title}
      description={effect}
      onClose={() => (isSaving ? undefined : onClose())}
      buttons={
        <>
          <Button variant="ghost" disabled={isSaving} onClick={onClose}>
            {say(words.cancel)}
          </Button>
          <Button
            variant="primary"
            busy={isSaving}
            disabled={!change || isSaving}
            onClick={() => (change ? void update(change) : undefined)}
          >
            {say(words.update)}
          </Button>
        </>
      }
    >
      {children(isSaving)}
      {hasFailed ? (
        <p className="mt-3 text-xs text-red-700" role="alert">
          {say(words.notSaved)}
        </p>
      ) : null}
    </Dialog>
  );
}

/** What is chosen is kept apart from what the plan has: the tutor can change that meanwhile. */
export function StudyTimeDialog({ onClose }: { onClose: () => void }) {
  const { say } = useWords();
  const { plan } = usePlan();
  const [chosen, setChosen] = useState<Pick<Settings, 'minutes' | 'weekdays'>>({});
  const { minutes = plan.minutes, weekdays = plan.weekdays } = chosen;
  const hasSameDays =
    weekdays.length === plan.weekdays.length &&
    weekdays.every((day) => plan.weekdays.includes(day));
  const change: Settings = {
    ...(minutes === plan.minutes ? {} : { minutes }),
    ...(hasSameDays ? {} : { weekdays }),
  };
  return (
    <SettingsDialog
      title={say(words.studyTime)}
      effect={say(plan.exam ? words.newDaysBeforeExam : words.newDays)}
      change={Object.keys(change).length > 0 ? change : null}
      onClose={onClose}
    >
      {(isSaving) => (
        <StudyTimeField
          minutes={minutes}
          weekdays={weekdays}
          disabled={isSaving}
          onMinutes={(next) => setChosen((now) => ({ ...now, minutes: next }))}
          onWeekdays={(next) => setChosen((now) => ({ ...now, weekdays: next }))}
        />
      )}
    </SettingsDialog>
  );
}

const MINUTES = [15, 30, 45, 60, 90, 120, 180];
/** Short names fit seven to a row, except where they are whole words, as in Arabic. */
const LONGEST_SHORT_NAME = 4;

/** Left and right go to the choice beside it, as among radio buttons. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (!step) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const at = all.indexOf(document.activeElement as HTMLElement);
  const isTurned =
    event.key.startsWith('Arrow') &&
    ['ArrowLeft', 'ArrowRight'].includes(event.key) &&
    getComputedStyle(event.currentTarget).direction === 'rtl';
  const next = all[(at + (isTurned ? -step : step) + all.length) % all.length];
  next?.focus();
  next?.click();
  event.preventDefault();
}

/** How long on a study day, and on which days. */
function StudyTimeField({
  minutes,
  weekdays,
  disabled,
  onMinutes,
  onWeekdays,
}: {
  minutes: number;
  weekdays: readonly number[];
  disabled: boolean;
  onMinutes: (minutes: number) => void;
  onWeekdays: (weekdays: number[]) => void;
}) {
  const { say } = useWords();
  const format = useFormat();
  // A time of the tutor's own, such as 50 minutes, can be chosen back.
  const [first] = useState(minutes);
  const choices = [...new Set([...MINUTES, first, minutes])].toSorted((a, b) => a - b);
  const isShort = format.week.every((d) => format.weekday(d).length <= LONGEST_SHORT_NAME);
  return (
    <div className="@container pt-1 pb-2">
      <div
        role="radiogroup"
        aria-label={say(words.timePerDay)}
        onKeyDown={moveFocus}
        className="-mx-2 flex flex-wrap gap-x-1.5 gap-y-1"
      >
        {choices.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            tabIndex={m === minutes ? 0 : -1}
            aria-checked={m === minutes}
            disabled={disabled}
            onClick={() => onMinutes(m)}
            className="study-plan-time"
          >
            {format.duration(m)}
          </button>
        ))}
      </div>
      <div
        role="group"
        aria-label={say(words.days)}
        className="mt-3 grid max-w-72 grid-cols-7 gap-1"
      >
        {format.week.map((d) => {
          const on = weekdays.includes(d);
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              aria-label={format.weekday(d, 'long')}
              // The last day can't be taken away.
              disabled={disabled || (on && weekdays.length === 1)}
              onClick={() =>
                onWeekdays(on ? weekdays.filter((day) => day !== d) : [...weekdays, d])
              }
              className={`h-9 cursor-pointer rounded-control text-2xs transition-colors @min-[15rem]:text-xs motion-reduce:transition-none disabled:cursor-default ${
                on
                  ? 'bg-chosen font-medium text-chosen-words hover:bg-chosen-over'
                  : 'text-stone-500 line-through hover:bg-tint hover:text-tint-words'
              }`}
            >
              {format.weekday(d, isShort ? 'short' : 'narrow').replace('.', '')}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ExamDialog({ onClose }: { onClose: () => void }) {
  const { say } = useWords();
  const { plan, now } = usePlan();
  const { today } = now;
  /** Null is no exam; undefined while they chose nothing. */
  const [chosen, setChosen] = useState<string | null>();
  const exam = chosen === undefined ? plan.exam : chosen;
  // A day that was still to come when it was picked can have come since.
  const isPossible = exam === null || exam > today;
  return (
    <SettingsDialog
      title={say(words.examDate)}
      effect={say(chosen === null ? words.newDays : words.newDaysBeforeIt)}
      change={exam === plan.exam || !isPossible ? null : { exam }}
      onClose={onClose}
    >
      {(isSaving) => (
        <div className="flex flex-col items-center gap-1">
          <PickDay
            value={exam}
            min={addDays(today, 1)}
            label={say(words.examDate)}
            onPick={(day) => (isSaving ? undefined : setChosen(day))}
          />
          {plan.exam ? (
            <Button
              variant="ghost"
              aria-pressed={exam === null}
              disabled={isSaving}
              onClick={() => setChosen(null)}
            >
              {say(words.noExam)}
            </Button>
          ) : null}
        </div>
      )}
    </SettingsDialog>
  );
}
