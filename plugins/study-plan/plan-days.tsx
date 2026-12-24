import { useWords } from 'fairuz';
import { addDays } from './days';
import { useFormat } from './format';
import { ChevronIcon } from './icons';
import { ItemMenu, LINK } from './parts';
import {
  hasNoDays,
  isPlanOver,
  minutesOf,
  type PlanDayView,
  type PlanItemAtWork,
  type PlanTopicGroup,
  whyNoDay,
} from './plan';
import { ItemView } from './plan-card';
import { usePlan } from './plan-context';
import * as words from './words';

/** Scrolled to from the line at the top of the plan. */
export const UNPLACED_ID = 'plan-does-not-fit';

/** A day and what is on it; the day stands above it where there is little room. */
const DAY = '@md:grid @md:grid-cols-[5.25rem_minmax(0,1fr)] gap-x-3 py-2 ps-2.5 pe-2.5 @md:ps-5.5';

/** One list from today to the exam: two weeks to look at, and what comes later in short. */
export function PlanDays() {
  const { say } = useWords();
  const { plan, view, now } = usePlan();
  const { today } = now;
  const format = useFormat();
  const tomorrow = addDays(today, 1);
  const far = addDays(format.weekStart(today), 14);
  const { exam } = plan;
  // The day of the exam is there even with nothing else on it.
  const days: PlanDayView<PlanItemAtWork>[] =
    exam && exam > today && !view.days.some((d) => d.day === exam)
      ? [...view.days, { day: exam, items: [], minutes: 0, off: false }].toSorted((a, b) =>
          a.day.localeCompare(b.day),
        )
      : view.days;
  return (
    <div className="item-rows">
      {days.map((day) => {
        const { items } = day;
        const isFar = day.day >= far;
        const left = minutesOf(items.filter((i) => !i.doneOn));
        return (
          <section key={day.day} data-day={day.day} className={DAY}>
            <h2 className={`px-3 text-sm @md:px-0 ${isFar ? 'pt-1' : 'pt-2.5'}`}>
              <span
                className={`block ${day.day === today ? 'font-semibold text-indigo-600' : isFar ? 'text-stone-700' : 'font-semibold text-stone-950'}`}
              >
                {day.day === today
                  ? say(words.today)
                  : day.day === tomorrow
                    ? say(words.tomorrow)
                    : format.day(day.day)}
              </span>
              {items.length > 1 && !isFar ? (
                <span className="block text-xs text-stone-600 tabular-nums">
                  {left > 0 ? format.duration(left) : say(words.done)}
                </span>
              ) : null}
            </h2>
            <div className="min-w-0">
              {items.length > 0 ? (
                <ul className={isFar ? '' : 'space-y-0.5'}>
                  {items.map((item) => (
                    <li key={item.id}>
                      <ItemView item={item} isFar={isFar} />
                    </li>
                  ))}
                </ul>
              ) : null}
              {day.day === exam ? (
                <p
                  className={`px-3 text-sm font-semibold text-stone-950 ${isFar ? 'py-1' : 'py-2.5'}`}
                >
                  {say(words.exam)}
                </p>
              ) : items.length === 0 || day.off ? (
                <div className={`px-3 ${isFar ? 'py-1' : items.length > 0 ? 'pb-2.5' : 'py-2.5'}`}>
                  {day.off ? <FreeDay day={day.day} /> : <EmptyDay />}
                </div>
              ) : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Nothing is on it but what the learner put there themselves. */
function FreeDay({ day }: { day: string }) {
  const { say } = useWords();
  const { studyOn } = usePlan();
  return (
    <p className="text-sm text-stone-600">
      {say(words.keptFree)}{' '}
      <button type="button" className={`${LINK} ms-2 text-xs`} onClick={() => studyOn(day)}>
        {say(words.useDay)}
      </button>
    </p>
  );
}

function EmptyDay() {
  const { say } = useWords();
  const { plan, now } = usePlan();
  const format = useFormat();
  return (
    <p className="text-sm text-stone-600">
      {plan.exam && isPlanOver(plan, now.today)
        ? say(words.examWas, { day: format.longDay(plan.exam) })
        : plan.items.length > 0 && plan.items.every((i) => i.doneOn || i.leftOut)
          ? say(words.allDone)
          : say(words.nothing)}
    </p>
  );
}

/** What has no day, by topic, and why; once the exam is behind, what was not done. */
export function Unplaced() {
  const { say } = useWords();
  const { plan, view, now } = usePlan();
  const format = useFormat();
  if (view.unplaced.length === 0) return null;
  const over = isPlanOver(plan, now.today);
  const reason = ({ items, minutes }: PlanTopicGroup) => {
    const why = whyNoDay(plan, items, now);
    const needed = format.duration(minutes);
    switch (why.kind) {
      case 'too_far':
        return say(words.tooFar);
      case 'no_days_left':
        return say(words.noDaysLeft);
      case 'full':
        return say(words.full, { needed });
      case 'too_little':
        return say(words.tooLittle, { needed, free: format.duration(why.free) });
      case 'too_long': {
        const most = format.duration(why.most);
        return items.length > 1
          ? say(words.longestTooLong, { longest: format.duration(why.longest), most })
          : say(words.tooLong, { needed, most });
      }
      case 'repeat':
        return say(words.repeat);
      case 'order':
        return say(words.order, { needed });
    }
  };
  const why = (group: PlanTopicGroup) => {
    const { priority } = group.topic ?? {};
    const more = { extra: say(words.isExtra), useful: say(words.isUseful), core: '' };
    return `${reason(group)} ${priority ? more[priority] : ''}`.trim();
  };
  return (
    <section id={UNPLACED_ID}>
      <h2 className="item-band">
        {say(over ? words.notDone : plan.exam ? words.noRoom : words.noDay)}
      </h2>
      <ul className="item-rows">
        {view.unplaced.map((group) => {
          const { topic, items } = group;
          const name = topic?.title ?? format.names(items.map((i) => i.title));
          return (
            <li key={topic?.id ?? items[0]?.id} className="flex items-start gap-1 px-2.5 py-1.5">
              <div className="min-w-0 flex-1">
                {topic && items.length > 1 ? (
                  <h3 className="px-3 pt-1 text-sm font-medium text-stone-950">
                    <bdi>{topic.title}</bdi>
                  </h3>
                ) : null}
                <ul>
                  {items.map((item) => (
                    <li key={item.id}>
                      <ItemView item={item} isFar />
                    </li>
                  ))}
                </ul>
                {over || (!plan.exam && hasNoDays(plan)) ? null : (
                  <p className="max-w-prose px-3 pb-1 text-xs text-stone-600">{why(group)}</p>
                )}
              </div>
              {over ? null : <ItemMenu items={items} name={name} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function LeftOut() {
  const { say } = useWords();
  const { view, edit } = usePlan();
  const format = useFormat();
  if (view.leftOut.length === 0) return null;
  return (
    <p className="item-line text-sm text-stone-600">
      {say(words.leftOut, { items: format.names(view.leftOut.map((i) => i.title)) })}{' '}
      <button
        type="button"
        className={LINK}
        onClick={() => edit({ kind: 'put_back', itemIds: view.leftOut.map((i) => i.id) })}
      >
        {say(words.putBack)}
      </button>
    </p>
  );
}

/** What was done before today. */
export function PastDays({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const { say } = useWords();
  const { view } = usePlan();
  const format = useFormat();
  if (view.past.length === 0) return null;
  return (
    <section>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => onOpenChange(!isOpen)}
        className="item-band flex w-full cursor-pointer items-center gap-1.5 -outline-offset-2 hover:text-indigo-800"
      >
        {say(words.earlier)}
        <Chevron open={isOpen} />
      </button>
      {isOpen ? (
        <div className="item-rows">
          {view.past.toReversed().map((day) => (
            <section key={day.day} data-day={day.day} className={DAY}>
              <h3 className="px-3 pt-1 text-sm text-stone-700 @md:px-0">{format.day(day.day)}</h3>
              <ul className="min-w-0">
                {day.items.map((item) => (
                  <li key={item.id}>
                    <ItemView item={item} isFar />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <ChevronIcon
      size={12}
      className={`shrink-0 text-stone-500 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
    />
  );
}
