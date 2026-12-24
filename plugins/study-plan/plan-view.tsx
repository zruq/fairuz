import type { Item, ItemViewProps } from 'fairuz';
import { keepDayFree, useNow, useWork } from 'fairuz/next';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import * as byLearner from './by-learner';
import { planNow } from './edit-plan';
import { useFinalReview } from './final-review';
import {
  isPlanOver,
  isUnderWay,
  nextItem,
  type Plan,
  planAtWork,
  type PlanEdit,
  viewPlan,
} from './plan';
import { PlanContext, type PlanContextValue } from './plan-context';
import { LeftOut, PastDays, PlanDays, Unplaced } from './plan-days';
import { AheadNote, ChangeNote, DoesNotFit, GoToDay } from './plan-header';
import { type Changing, ExamDialog, PlanFacts, StudyTimeDialog } from './plan-settings';
import { PlanTopics } from './plan-topics';
import './study-plan.css';

/** How long the day they went to stands out. */
const GONE_TO = { duration: 1600, easing: 'ease-in' } as const;

/** By the width of the plan: no room for sheets in the card, or for small or large ones. */
const sheetWidthIn = (width: number) => (width < 520 ? 0 : width < 720 ? 112 : 168);

const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A study plan, day by day up to the exam. */
export function PlanView({ item, data, onReady, header, subtitle }: ItemViewProps<Plan>) {
  const [saved, setSaved] = useState(data);
  useLayoutEffect(() => {
    onReady({
      // What lies open and where they are stays.
      show: (after) => {
        setSaved(after);
        return after;
      },
      // A change of the tutor's can have kept days free, and Fairuz's own Undo knows nothing of those.
      next: { handlesTutorChange: true },
    });
    return () => onReady(null);
  }, [onReady]);
  // Which part is open, and what its button does, depend on where they are with it.
  const progress = useWork(item.id);
  if (!saved || !progress) return null;
  return <OpenPlan {...{ item, saved, progress, header, subtitle }} />;
}

function OpenPlan({
  item,
  saved,
  progress,
  header,
  subtitle,
}: Pick<ItemViewProps, 'header' | 'subtitle'> & {
  item: Item;
  saved: Plan;
  progress: NonNullable<ReturnType<typeof useWork>>;
}) {
  const now = useNow();
  const { today } = now;
  const plan = useMemo(() => planAtWork(planNow(saved, now), progress), [saved, now, progress]);
  const view = useMemo(() => viewPlan(plan, now), [plan, now]);

  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const days = useMemo(() => {
    const all = new Set([...view.past, ...view.days].map(({ day }) => day));
    if (plan.exam && plan.exam > today) all.add(plan.exam);
    return all;
  }, [view, plan.exam, today]);

  // The part they work on is the open one, until they open another or begin one.
  const ahead = view.days.flatMap((d) => d.items);
  const working = plan.items.find((i) => isUnderWay(i)) ?? null;
  const workingId = working?.id ?? null;
  const [lastPick, setPicked] = useState<{
    id: string;
    at: number | null;
    during: string | null;
  } | null>(null);
  const isPickThere =
    lastPick?.during === workingId && plan.items.some((i) => i.id === lastPick.id);
  const picked = isPickThere ? lastPick : null;
  const openId = picked?.id ?? (working ?? nextItem(plan) ?? ahead[0])?.id ?? null;

  const review = useFinalReview(item.id, plan, now);
  const [changing, setChanging] = useState<Changing | null>(null);
  const [isPastOpen, setIsPastOpen] = useState(false);
  function goToDay(day: string) {
    // What was done before today is folded away until it is asked for.
    if (day < today) flushSync(() => setIsPastOpen(true));
    const row = box.current?.querySelector<HTMLElement>(`[data-day="${day}"]`) ?? null;
    if (!row) return null;
    // It gets the keyboard, which goes on from there.
    row.tabIndex = -1;
    row.scrollIntoView({ behavior: isStill() ? 'auto' : 'smooth', block: 'start' });
    // Near the end of the plan it does not get to the top.
    row.animate([{ backgroundColor: 'var(--color-chosen-wide)' }, {}], GONE_TO);
    return row;
  }

  const save = async (edit: PlanEdit) => {
    // Ticking it off does not open the next one in its place.
    if (edit.kind === 'done') setPicked({ id: edit.itemId, at: null, during: workingId });
    await byLearner.edit(item, edit);
  };
  const value: PlanContextValue = {
    item,
    plan,
    view,
    now,
    openId,
    save,
    pickedAt: picked?.at ?? null,
    sheetWidth: sheetWidthIn(width),
    pick: ({ id }, at) =>
      setPicked({
        id,
        at,
        during: workingId,
      }),
    // Not caught, here and with Undo: Fairuz then tells them that it could not be saved.
    edit: (edit) => void save(edit),
    studyOn: (day) => void keepDayFree(day, false).catch(() => undefined),
  };

  return (
    <PlanContext value={value}>
      {header
        ? createPortal(
            <>
              <PlanFacts onChange={setChanging} />
              {days.size > 1 ? <GoToDay plan={box} days={days} onGo={goToDay} /> : null}
            </>,
            header,
          )
        : null}
      {subtitle && (plan.scope || plan.goal)
        ? createPortal(
            <bdi title={plan.goal || undefined}>{plan.scope || plan.goal}</bdi>,
            subtitle,
          )
        : null}
      <div ref={box} className="study-plan @container">
        {changing === 'time' ? <StudyTimeDialog onClose={() => setChanging(null)} /> : null}
        {changing === 'exam' ? <ExamDialog onClose={() => setChanging(null)} /> : null}
        <DoesNotFit />
        <div role="status">
          {plan.change ? (
            <ChangeNote
              change={plan.change}
              undo={() => void byLearner.undo(item, plan.change)}
              review={isPlanOver(plan, today) ? null : review}
            />
          ) : null}
          <AheadNote />
        </div>
        <PlanDays />
        <Unplaced />
        <LeftOut />
        <PlanTopics />
        <PastDays isOpen={isPastOpen} onOpenChange={setIsPastOpen} />
      </div>
    </PlanContext>
  );
}
