import { Popover } from '@base-ui/react/popover';
import { Button, useWords } from 'fairuz';
import { mentionOf, PickDay, StartChat } from 'fairuz/next';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { daysAhead } from './ahead';
import { isolate, useFormat } from './format';
import { CalendarIcon, ChevronIcon } from './icons';
import { LINK } from './parts';
import { isPlanOver, namesWithoutDay, type PlanAction, type PlanChange } from './plan';
import { usePlan } from './plan-context';
import { UNPLACED_ID } from './plan-days';
import * as words from './words';

/** What the learner scrolls with. What the page scrolls by itself is not theirs. */
const SCROLLING = ['wheel', 'pointerdown', 'keydown'] as const;
/** From the button down: a row that begins above this is the one they are at. */
const LINE = 36;

/** What scrolls when the plan does. That is the whole tab, which is Fairuz's own. */
function scrollerOf(plan: Element): HTMLElement | null {
  let box = plan.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  return box;
}

/** Says where in the plan the page is, and goes to any of its days. It stays at the top. */
export function GoToDay({
  plan,
  days,
  onGo,
}: {
  /** All of it, with a row for each day. */
  plan: RefObject<HTMLElement | null>;
  /** The days that have a row. */
  days: ReadonlySet<string>;
  /** Returns the row of the day, which gets the keyboard. */
  onGo: (day: string) => HTMLElement | null;
}) {
  const { say } = useWords();
  const { today } = usePlan().now;
  const format = useFormat();
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [at, setAt] = useState(today);
  /** Gone to, and not scrolled away from. The last rows of a plan never get to the top. */
  const goneTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const page = plan.current;
    const scroller = page && scrollerOf(page);
    if (!scroller) return;
    const look = () => {
      // A change of the plan can take the day away, and earlier days can be folded again.
      if (goneTo.current?.isConnected) return;
      // The page is closing, and its size changed on the way.
      if (!button.current) return;
      const line = button.current.getBoundingClientRect().bottom + LINE;
      const rows = [...page.querySelectorAll<HTMLElement>('[data-day]')];
      const row = rows.findLast((r) => r.getBoundingClientRect().top <= line) ?? rows[0];
      setAt(row?.dataset.day ?? today);
    };
    const letGo = () => {
      goneTo.current = null;
    };
    look();
    const watch = new ResizeObserver(look);
    watch.observe(page);
    scroller.addEventListener('scroll', look, { passive: true });
    for (const type of SCROLLING) scroller.addEventListener(type, letGo, { passive: true });
    return () => {
      watch.disconnect();
      scroller.removeEventListener('scroll', look);
      for (const type of SCROLLING) scroller.removeEventListener(type, letGo);
    };
  }, [plan, days, today]);
  const go = (day: string) => {
    goneTo.current = onGo(day);
    setAt(day);
    setIsOpen(false);
  };
  const inOrder = [...days].toSorted();
  const months = [...new Set([...inOrder, at].map((day) => `${day.slice(0, 7)}-01`))];
  return (
    <Popover.Root
      open={isOpen}
      onOpenChange={(next) => {
        if (next) goneTo.current = null;
        setIsOpen(next);
      }}
    >
      <Popover.Trigger
        render={
          <button
            ref={button}
            type="button"
            title={say(words.goToDay)}
            className="item-field study-plan-when"
          />
        }
      >
        <CalendarIcon size={14} className="shrink-0 text-tool" />
        <span>
          {months.map((month) => (
            <span
              key={month}
              data-off={month.slice(0, 7) === at.slice(0, 7) ? undefined : ''}
              className="first-letter:uppercase"
            >
              {format.month(month)}
            </span>
          ))}
        </span>
        <ChevronIcon size={9} className="shrink-0 text-tool" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={6} className="z-50 outline-none">
          <Popover.Popup
            aria-label={say(words.goToDay)}
            finalFocus={() => {
              if (!goneTo.current) return true;
              // The row itself: the first control in it can start a step.
              goneTo.current.focus({ preventScroll: true });
              return false;
            }}
            className="study-plan-popup"
          >
            <div className="w-67 p-2">
              <PickDay
                value={at}
                min={inOrder[0] ?? today}
                max={inOrder.at(-1)}
                days={days}
                label={say(words.goToDay)}
                onPick={go}
              />
              <Button variant="ghost" className="mt-1 w-full" onClick={() => go(today)}>
                {say(words.today)}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** What has no room before the exam, in one line. */
export function DoesNotFit() {
  const { say } = useWords();
  const { plan, view, now } = usePlan();
  const format = useFormat();
  if (!plan.exam || isPlanOver(plan, now.today)) return null;
  const missing = view.unplaced.flatMap((g) => namesWithoutDay(plan, g.items));
  if (missing.length === 0) return null;
  return (
    <p className="item-line text-xs text-stone-600">
      {say(words.doesNotFit, { topics: format.names(missing) })}{' '}
      <button
        type="button"
        onClick={() => document.getElementById(UNPLACED_ID)?.scrollIntoView()}
        className={LINK}
      >
        {say(words.seeWhy)}
      </button>
    </p>
  );
}

/** What a change did, in one sentence for each thing. */
function useActionText(): (action: PlanAction) => string {
  const { say, count } = useWords();
  const format = useFormat();
  const named = (name: string) => ({ name: isolate(name) });
  return (action) => {
    switch (action.kind) {
      case 'exam':
        return action.day
          ? say(words.examIs, { day: format.longDay(action.day) })
          : say(words.noExamDate);
      case 'minutes':
        return say(words.timeIs, { duration: format.duration(action.minutes) });
      case 'weekdays': {
        const days = format.week.filter((d) => action.weekdays.includes(d));
        return say(words.daysAre, {
          days: format.list(days.map((d) => format.weekday(d, 'long'))),
        });
      }
      case 'day_off':
        return say(words.dayFree, { day: format.longDay(action.day) });
      case 'day_on':
        return say(words.dayBack, { day: format.longDay(action.day) });
      case 'moved': {
        const { more, later } = action;
        const what = { ...named(action.name), day: format.longDay(action.day) };
        const where = more > 0 ? count(words.movedWithMore, more, what) : say(words.moved, what);
        return later ? `${where} ${say(words.laterMoved)}` : where;
      }
      case 'left_out':
        return say(words.isLeftOut, named(action.name));
      case 'put_back':
        return say(words.isBack, named(action.name));
      case 'topic_state':
        return say(words.stateIs, {
          topic: isolate(action.name),
          state: say(words.states[action.state]),
        });
      case 'added':
        return say(words.added, named(action.name));
      case 'changed':
        return say(words.changed, named(action.name));
      case 'caught_up':
        if (!action.moved) return say(words.wasLeft);
        return say(action.isLong ? words.wasAWhile : words.caughtUp);
      case 'moved_up':
        return say(words.movedUp);
      case 'redone':
        return say(words.redone);
    }
  };
}

/** What the last change did, with a way back. */
export function ChangeNote({
  change,
  undo,
  review,
}: {
  change: PlanChange;
  undo: () => void;
  /** An exam still asks for one: called once the tutor is asked for it. */
  review: (() => void) | null;
}) {
  const { say } = useWords();
  const { item, edit } = usePlan();
  const format = useFormat();
  const textOf = useActionText();
  // Work cannot go back to days that have passed.
  const canUndo = change.actions.some((a) => a.kind !== 'caught_up');
  const isAsked = change.actions.some((a) => a.kind === 'caught_up' && a.moved && a.isLong);
  return (
    <Notice
      actions={
        <>
          {review ? (
            <span onClickCapture={review}>
              <StartChat
                projectId={item.projectId}
                message={say(words.pleaseAddReview, { plan: mentionOf(item) })}
              >
                {say(words.addReview)}
              </StartChat>
            </span>
          ) : null}
          {isAsked ? (
            <StartChat
              projectId={item.projectId}
              message={say(words.pleaseSuitMe, { plan: mentionOf(item) })}
            >
              {say(words.changeInChat)}
            </StartChat>
          ) : null}
          {canUndo ? <Button onClick={undo}>{say(words.undo)}</Button> : null}
          <Button variant="ghost" onClick={() => edit({ kind: 'dismiss' })}>
            {say(isAsked ? words.suitsMe : words.dismiss)}
          </Button>
        </>
      }
    >
      {change.actions.map(textOf).join(' ')}
      {change.nowOut.length > 0 ? (
        <strong className="font-medium">
          {' '}
          {say(words.noLongerFits, { topics: format.names(change.nowOut) })}
        </strong>
      ) : null}
      {change.nowIn.length > 0
        ? ` ${say(words.fitsAgain, { topics: format.names(change.nowIn) })}`
        : null}
    </Notice>
  );
}

/** They did the work of days ahead, which are empty now: whether what comes after should move up. */
export function AheadNote() {
  const { say, count } = useWords();
  const { plan, now, edit } = usePlan();
  const days = daysAhead(plan, now).length;
  if (days === 0) return null;
  return (
    <Notice
      actions={
        <>
          <Button onClick={() => edit({ kind: 'move_up' })}>{say(words.moveUp)}</Button>
          <Button variant="ghost" onClick={() => edit({ kind: 'stay' })}>
            {say(words.leaveIt)}
          </Button>
        </>
      }
    >
      {count(words.isAhead, days)}
    </Notice>
  );
}

function Notice({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-x-3 bg-chosen-place py-1 ps-5.5 pe-3 text-xs leading-relaxed text-chosen-words">
      {/* The buttons go under it where it would have less room than this. */}
      <p className="min-w-0 flex-[1_1_15rem] py-1">{children}</p>
      <div className="flex flex-wrap gap-0.5">{actions}</div>
    </div>
  );
}
