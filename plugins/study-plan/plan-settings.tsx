import { Button, Dialog, useWords, type Words } from 'fairuz';
import { PickDay, Scale } from 'fairuz/next';
import { type CSSProperties, type ReactNode, useMemo, useState } from 'react';
import { addDays, daysBetween, type Now } from './days';
import { editPlan } from './edit-plan';
import { type Format, useFormat } from './format';
import { FlagIcon, WatchIcon } from './icons';
import { isBehind } from './parts';
import { isPlanOver, namesWithoutDay, type Plan, PLAN_MINUTES_MAX, type PlanEdit } from './plan';
import { usePlan } from './plan-context';
import * as words from './words';

export type Changing = 'time' | 'exam';

/** “1 hr, Monday – Saturday” */
const timeInWords = (
  { minutes, weekdays }: Pick<Plan, 'minutes' | 'weekdays'>,
  say: Words['say'],
  format: Format,
): string => {
  const duration = format.duration(minutes);
  return weekdays.length === 7
    ? say(words.everyDay, { duration })
    : say(words.onDays, { duration, days: format.weekdays(weekdays) });
};

/** The time and the exam a plan is made for. A click changes them, which moves its days. */
export function PlanFacts({ onChange }: { onChange: (what: Changing) => void }) {
  const { say } = useWords();
  const { plan, now } = usePlan();
  const { today } = now;
  const format = useFormat();
  const { exam } = plan;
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
        {timeInWords(plan, say, format)}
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

/** What is left of the plan once `change` is made: its days, and what has none before the exam. */
function outcomeOf(plan: Plan, change: Settings | null, now: Now) {
  const next = change ? editPlan(plan, [{ kind: 'settings', ...change }], now, 'learner') : plan;
  const open = next.items.filter(({ doneOn, leftOut }) => !doneOn && !leftOut);
  const minutes = new Map<string, number>();
  for (const item of open) {
    if (item.date) minutes.set(item.date, (minutes.get(item.date) ?? 0) + item.minutes);
  }
  const longest = Math.max(0, ...minutes.values());
  return {
    /** Those with work on them. */
    days: [...minutes.keys()].toSorted(),
    /** Of one day, when that is more than they have. */
    longest: longest > next.minutes ? longest : null,
    withoutDay: next.exam
      ? namesWithoutDay(
          next,
          open.filter(({ date }) => !date),
        )
      : [],
  };
}

/** What comes of the choice, by the same rule that makes the change. */
function Outcome({ change, effect }: { change: Settings | null; effect: string }) {
  const { say, count } = useWords();
  const format = useFormat();
  const { plan, now } = usePlan();
  const { days, longest, withoutDay } = useMemo(
    () => outcomeOf(plan, change, now),
    [plan, change, now],
  );
  return (
    <div className="study-plan-outcome">
      <div role="status">
        {withoutDay.length > 0 ? (
          <p>{say(words.doesNotFit, { topics: format.names(withoutDay) })}</p>
        ) : days.length > 0 ? (
          <p>
            {count(words.fitsOnDays, days.length)}{' '}
            {days.length > 1 ? say(words.lastOne, { day: format.longDay(days.at(-1)!) }) : null}
          </p>
        ) : null}
        {longest ? <p>{say(words.longerDays, { duration: format.duration(longest) })}</p> : null}
      </div>
      <p>{effect}</p>
    </div>
  );
}

/** Shows what is chosen on its cover, and changes the plan only with the button that says so. */
function SettingsDialog({
  title,
  chosen,
  about,
  change,
  beside,
  onClose,
  children,
}: {
  title: string;
  /** What is chosen now, in a few words, and a little more about it. */
  chosen: string;
  about: string | null;
  /** What is not as the plan has it; null when all of it is. */
  change: Settings | null;
  /** Something tall, such as a month: the rest is beside it, with the buttons at its foot. */
  beside?: (isSaving: boolean) => ReactNode;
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
  const buttons = (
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
  );
  const content = (
    <>
      {children(isSaving)}
      {hasFailed ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {say(words.notSaved)}
        </p>
      ) : null}
    </>
  );
  return (
    <Dialog
      title={title}
      onClose={() => (isSaving ? undefined : onClose())}
      next={{
        cover: (
          <div className="study-plan-chosen">
            <p>{chosen}</p>
            <p>{about}</p>
          </div>
        ),
      }}
      buttons={beside ? undefined : buttons}
    >
      {beside ? (
        <div className="study-plan-beside">
          {beside(isSaving)}
          <div>
            {content}
            <div className="fairuz-end">{buttons}</div>
          </div>
        </div>
      ) : (
        content
      )}
    </Dialog>
  );
}

/** What is chosen is kept apart from what the plan has: the tutor can change that meanwhile. */
export function StudyTimeDialog({ onClose }: { onClose: () => void }) {
  const { say } = useWords();
  const format = useFormat();
  const { plan } = usePlan();
  const [chosen, setChosen] = useState<Pick<Settings, 'minutes' | 'weekdays'>>({});
  const { minutes = plan.minutes, weekdays = plan.weekdays } = chosen;
  const change = useMemo((): Settings | null => {
    const hasSameDays =
      weekdays.length === plan.weekdays.length &&
      weekdays.every((day) => plan.weekdays.includes(day));
    const settings: Settings = {
      ...(minutes === plan.minutes ? {} : { minutes }),
      ...(hasSameDays ? {} : { weekdays }),
    };
    return Object.keys(settings).length > 0 ? settings : null;
  }, [minutes, weekdays, plan.minutes, plan.weekdays]);
  return (
    <SettingsDialog
      title={say(words.studyTime)}
      chosen={timeInWords({ minutes, weekdays }, say, format)}
      about={say(words.perWeek, { duration: format.duration(minutes * weekdays.length) })}
      change={change}
      onClose={onClose}
    >
      {(isSaving) => (
        <div className="study-plan-choices">
          <StudyTimeField
            minutes={minutes}
            weekdays={weekdays}
            disabled={isSaving}
            onMinutes={(next) => setChosen((now) => ({ ...now, minutes: next }))}
            onWeekdays={(next) => setChosen((now) => ({ ...now, weekdays: next }))}
          />
          <span>{say(words.yourPlan)}</span>
          <Outcome
            change={change}
            effect={say(plan.exam ? words.newDaysBeforeExam : words.newDays)}
          />
        </div>
      )}
    </SettingsDialog>
  );
}

/** Up to the most that a plan can have. The more it is, the less a quarter of an hour matters. */
const MINUTES = [
  15,
  30,
  45,
  60,
  75,
  90,
  105,
  120,
  150,
  180,
  210,
  240,
  300,
  360,
  420,
  480,
  540,
  PLAN_MINUTES_MAX,
];
/** Those whose names stand under the scale. */
const NAMED_MINUTES = new Set([15, 60, 120, 240, 360, 480, PLAN_MINUTES_MAX]);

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
  return (
    <>
      <span aria-hidden>{say(words.timePerDay)}</span>
      <div className="study-plan-scale">
        <Scale
          label={say(words.timePerDay)}
          stops={choices.map(format.duration)}
          value={choices.indexOf(minutes)}
          disabled={disabled}
          onChange={(place) => onMinutes(choices[place]!)}
        />
        <div aria-hidden>
          {choices.map((m, place) =>
            NAMED_MINUTES.has(m) ? (
              <span key={m} style={{ '--at': place / (choices.length - 1) } as CSSProperties}>
                {format.duration(m)}
              </span>
            ) : null,
          )}
        </div>
      </div>
      <span aria-hidden>{say(words.days)}</span>
      <div role="group" aria-label={say(words.days)}>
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
              className="study-plan-choice"
            >
              {format.weekday(d).replace('.', '')}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function ExamDialog({ onClose }: { onClose: () => void }) {
  const { say } = useWords();
  const format = useFormat();
  const { plan, now } = usePlan();
  const { today } = now;
  /** Null is no exam; undefined while they chose nothing. */
  const [chosen, setChosen] = useState<string | null>();
  const exam = chosen === undefined ? plan.exam : chosen;
  // A day that was still to come when it was picked can have come since.
  const isPossible = exam === null || exam > today;
  const isSame = exam === plan.exam || !isPossible;
  const change = useMemo(() => (isSame ? null : { exam }), [isSame, exam]);
  return (
    <SettingsDialog
      title={say(words.examDate)}
      chosen={exam ? format.longDay(exam) : say(plan.exam ? words.noExam : words.examDate)}
      about={exam && isPossible ? format.inDays(daysBetween(today, exam)) : null}
      change={change}
      beside={(isSaving) => (
        <PickDay
          value={exam}
          min={addDays(today, 1)}
          label={say(words.examDate)}
          onPick={(day) => (isSaving ? undefined : setChosen(day))}
        />
      )}
      onClose={onClose}
    >
      {(isSaving) => (
        <>
          <span>{say(words.yourPlan)}</span>
          <Outcome
            change={change}
            effect={say(exam === null ? words.newDays : words.newDaysBeforeExam)}
          />
          {plan.exam ? (
            <button
              type="button"
              aria-pressed={exam === null}
              disabled={isSaving}
              onClick={() => setChosen(null)}
              className="study-plan-choice"
            >
              {say(words.noExam)}
            </button>
          ) : null}
        </>
      )}
    </SettingsDialog>
  );
}
