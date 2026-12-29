import { Button, Icon, Markdown, useWords } from 'fairuz';
import { StartWork, WorkSheets } from 'fairuz/next';
import { type MouseEvent, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useFormat } from './format';
import { Tick } from './icons';
import { AnotherDay, Opens, TopicPurpose, Uses } from './parts';
import {
  isUnderWay,
  partOfItem,
  type PlanAtWork,
  type PlanItem,
  type PlanItemAtWork,
  stepAt,
} from './plan';
import { usePlan } from './plan-context';
import * as words from './words';

const SMALL_WIDTH = 38;

/** A thing to do, in its day: a row, and the open one a card with its sheets and steps. */
export function ItemView({
  item,
  isFar = false,
}: {
  item: PlanItemAtWork;
  /** Weeks away, or long ago: one line is enough. */
  isFar?: boolean;
}) {
  const { openId } = usePlan();
  if (item.id === openId) return <Card item={item} />;
  return isFar ? <FarRow item={item} /> : <Row item={item} />;
}

/** As its steps will be, also where the tutor has still to say how to go about it. */
const sheetsOf = (plan: PlanAtWork, item: PlanItem) => ({
  ...partOfItem(plan, item),
  isLaidOut: true,
});

function Card({ item }: { item: PlanItemAtWork }) {
  const { say } = useWords();
  const { item: own, plan, sheetWidth, edit, pickedAt } = usePlan();
  const format = useFormat();
  const [pointed, setPointed] = useState<string | undefined>();
  const box = useRef<HTMLElement | null>(null);
  const settle = useEffectEvent(() => {
    const card = box.current;
    if (!card || pickedAt === null) return;
    card.focus({ preventScroll: true });
    // The one that was open above it is a row again: the card stays where the click was.
    let scroller = card.parentElement;
    while (scroller && scroller.scrollHeight <= scroller.clientHeight) {
      scroller = scroller.parentElement;
    }
    scroller?.scrollBy({ top: card.getBoundingClientRect().top - pickedAt });
    card.scrollIntoView({ block: 'nearest' });
  });
  useLayoutEffect(() => settle(), []);

  const at = stepAt(item);
  const isGoing = isUnderWay(item);
  const isDone = item.doneOn !== null && !isGoing;
  const topic = plan.topics.find((x) => x.id === item.topicId) ?? null;
  const work = { itemId: own.id, partId: item.id };
  const placeOf = (i: number) => {
    if (isDone) return 'behind';
    if (!isGoing) return 'ahead';
    return i < at ? 'behind' : i === at ? 'here' : 'ahead';
  };
  return (
    <article
      ref={box}
      tabIndex={-1}
      aria-label={item.title}
      className="study-plan-card my-1 flex gap-5 p-4 outline-none @2xl:gap-7"
    >
      {sheetWidth > 0 ? (
        <WorkSheets
          itemId={own.id}
          part={sheetsOf(plan, item)}
          stepId={pointed}
          width={sheetWidth}
        />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 dir="auto" className="text-lg leading-snug font-semibold text-balance text-stone-950">
          {item.title}
        </h3>
        {item.why || topic?.question || topic?.outcome ? (
          <div className="study-plan-why mt-1.5 flex items-start gap-2">
            <Icon name="tutor" size={20} className="mt-0.5 shrink-0 text-stone-800" />
            <div className="min-w-0 max-w-prose text-sm leading-relaxed text-stone-700">
              {item.why ? (
                <div dir="auto">
                  <Markdown>{item.why}</Markdown>
                </div>
              ) : topic ? (
                <TopicPurpose topic={topic} />
              ) : null}
            </div>
          </div>
        ) : null}
        {item.steps.length > 0 ? (
          <ol className="-mx-2.5 mt-2.5" onPointerLeave={() => setPointed(undefined)}>
            {item.steps.map((step, i) => (
              // By the first words in it, which are the step.
              <li key={step.id} dir="auto">
                <StartWork
                  {...work}
                  stepId={step.id}
                  variant="ghost"
                  // A step of what is done is only looked at again.
                  title={
                    (isGoing && i === at) || (isDone && item.work)
                      ? undefined
                      : say(words.startHere)
                  }
                  aria-current={isGoing && i === at ? 'step' : undefined}
                  onPointerEnter={() => setPointed(step.id)}
                  onFocus={() => setPointed(step.id)}
                  onBlur={() => setPointed(undefined)}
                  className="study-plan-step"
                >
                  {item.steps.length > 1 ? (
                    <span aria-hidden className="study-plan-nuqta" data-at={placeOf(i)} />
                  ) : null}
                  <span className="flex min-w-0 flex-1 flex-col @xs:flex-row @xs:items-baseline @xs:gap-3">
                    <span className="min-w-0 flex-1 text-pretty">
                      <Markdown inline>{step.text}</Markdown>
                    </span>
                    <Opens item={item} step={step} />
                  </span>
                </StartWork>
              </li>
            ))}
          </ol>
        ) : (
          <div className="mt-2">
            <Uses item={item} />
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <StartWork {...work} variant={isDone ? 'secondary' : 'primary'} again={isDone}>
            {isDone ? say(words.again) : undefined}
          </StartWork>
          <span className="px-1.5 text-xs text-stone-600 tabular-nums">
            {format.duration(item.minutes)}
          </span>
          <Button
            variant="ghost"
            onClick={() => edit({ kind: 'done', itemId: item.id, done: item.doneOn === null })}
          >
            {say(item.doneOn ? words.notDoneYet : words.markDone)}
          </Button>
          {item.doneOn ? null : <AnotherDay item={item} />}
        </div>
        {item.movedFrom && !item.doneOn ? (
          <p className="mt-2 text-xs text-stone-600">
            {say(words.movedFrom, { day: format.day(item.movedFrom) })}
          </p>
        ) : null}
      </div>
    </article>
  );
}

function useRow(item: PlanItemAtWork) {
  const { pick } = usePlan();
  return {
    type: 'button',
    'aria-expanded': false,
    onClick: (e: MouseEvent<HTMLElement>) =>
      pick(item, e.currentTarget.getBoundingClientRect().top),
  } as const;
}

function Row({ item }: { item: PlanItemAtWork }) {
  const { say, direction } = useWords();
  const { item: own, plan } = usePlan();
  const format = useFormat();
  const row = useRow(item);
  return (
    <button
      {...row}
      // By the title.
      dir="auto"
      className="flex w-full cursor-pointer items-center gap-3.5 rounded-control px-3 py-1.5 text-start hover:bg-tint"
    >
      {/* With one of its own, its words don't count for the row. */}
      <span dir={direction} className="flex w-12 shrink-0 @max-2xs:hidden">
        <WorkSheets itemId={own.id} part={sheetsOf(plan, item)} width={SMALL_WIDTH} />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block text-sm ${item.doneOn ? 'text-stone-600' : 'font-medium text-stone-950'}`}
        >
          {item.title}
        </span>
        <Uses item={item} />
      </span>
      {item.doneOn ? (
        <Tick label={say(words.done)} className="w-6 shrink-0" />
      ) : (
        <bdi className="shrink-0 text-xs text-stone-600 tabular-nums">
          {format.duration(item.minutes)}
        </bdi>
      )}
    </button>
  );
}

function FarRow({ item }: { item: PlanItemAtWork }) {
  const { say } = useWords();
  const format = useFormat();
  const row = useRow(item);
  return (
    <button
      {...row}
      dir="auto"
      className={`flex w-full cursor-pointer items-baseline gap-3 rounded-control px-3 py-1 text-start text-sm hover:bg-tint ${item.doneOn ? 'text-stone-600' : 'text-stone-800'}`}
    >
      <span className="min-w-0 flex-1">{item.title}</span>
      {item.doneOn ? (
        <Tick label={say(words.done)} className="w-4 shrink-0 self-center" />
      ) : (
        <bdi className="shrink-0 text-xs text-stone-600 tabular-nums">
          {format.duration(item.minutes)}
        </bdi>
      )}
    </button>
  );
}
