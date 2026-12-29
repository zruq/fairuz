import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { isPartUnderWay, kindOfStep, quizOfPart } from '@fairuz/contracts';
import { useEffect, useEffectEvent, useRef } from 'react';
import { isolate } from '../../lib/isolate.ts';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';
import { getProjectTabs } from '../../state/workbench-tabs.ts';
import { useDayFormat } from '../../lib/day-format.ts';
import { usePages } from '../../lib/pages-text.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { ItemSign, Opens, StepText } from './step-parts.tsx';
import { GuideBar } from './guide-bar.tsx';
import { GuideShelf, WayButton } from './guide-shelf.tsx';
import { putWorkAside, useKeepWork } from './last-work.ts';
import { isStepOnScreen } from './step-tabs.ts';
import { RETRY_MS, useGreetingWaiting } from './use-greeting.ts';
import { type CurrentWork, useWayOnOfChat } from './use-way-on.ts';

/**
 * Above the page while something is worked on with the tutor: the tutor, what to do now, and the
 * way on. Hidden, it moves to the chat of the work.
 */
export function PartGuide({ work }: { work: CurrentWork }) {
  const isShown = useLayoutPreferences((s) => s.planGuide);
  useKeepWork(work.projectId, isPartUnderWay(work.part, work.place) ? work.threadId : null);
  return (
    <>
      {/* It never takes the place of another chat by itself. */}
      {work.isChatOnScreen ? <Follow work={work} /> : null}
      {isShown && !work.isInSource ? <Guide key={work.partId} work={work} /> : null}
    </>
  );
}

/** On the message box of its chat, while the bar is hidden. */
export function PartShelf({ threadId }: { threadId: string | undefined }) {
  const work = useWayOnOfChat(threadId);
  const isShown = useLayoutPreferences((s) => s.planGuide);
  if (isShown || !work) return null;
  return <Guide key={work.partId} work={work} isShelf />;
}

/** What the tutor does to the work while they are at it comes to the screen by itself. */
function Follow({ work }: { work: CurrentWork }) {
  const { part, place, threadId, step, isReplying, actions } = work;
  const tries = useGreetingWaiting(threadId);
  const greet = useEffectEvent(() => actions.greet(work));
  const isTime = tries !== null && !isReplying && step !== null && actions.hasTutor;
  useEffect(() => {
    if (!isTime) return;
    const timer = window.setTimeout(greet, tries ? RETRY_MS : 0);
    return () => window.clearTimeout(timer);
  }, [isTime, tries]);

  const now = {
    id: part.id,
    isLaidOut: part.isLaidOut,
    // By what it opens as well: one can be another now under the same id.
    step: step && `${step.id} ${kindOfStep(step)}`,
    quiz: step && kindOfStep(step) === 'quiz' ? quizOfPart(part, place) : null,
    stepId: step && step.id,
    item: step?.doneIn && 'itemId' in step.doneIn ? step.doneIn.itemId : null,
  };
  const before = useRef(now);
  const follow = useEffectEvent((was: typeof now) => {
    if (was.id !== now.id || !step) return;
    // The tutor laid out the steps: the first one opens.
    if (!was.isLaidOut && now.isLaidOut) {
      const tabs = getProjectTabs(work.projectId);
      // A plugin can do that by itself too, and only a click has the tutor speak.
      const isQuiet = work.source.kind === 'plugin_item';
      if (work.at === 0 && !(tabs && isStepOnScreen(tabs, work, actions.onPaper))) {
        actions.open(work, { isQuiet });
      }
      return;
    }
    // It made the quiz they were waiting for, or something else to do the step in.
    const hasQuiz = was.step === now.step && now.quiz && was.quiz !== now.quiz;
    const hasItem = was.stepId === now.stepId && now.item && was.item !== now.item;
    if (hasQuiz || hasItem) actions.show(work);
  });
  useEffect(() => {
    const was = before.current;
    before.current = now;
    follow(was);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [now.id, now.isLaidOut, now.step, now.quiz, now.item]);
  return null;
}

function Guide({ work, isShelf = false }: { work: CurrentWork; isShelf?: boolean }) {
  const { t } = useLingui();
  const pagesText = usePages();
  const format = useDayFormat();
  const { part, steps, at, step, isFinished, place, way, go, search, isReplying, actions } = work;
  const hide = useLayoutPreferences((s) => s.setPlanGuide);
  const next = way?.kind === 'start' ? way.next : null;
  if (!step && !next) return null;
  const guide = {
    label: t({ message: 'With Fairuz', context: 'study plan step' }),
    textKey: `${part.id} ${step?.id ?? 'done'}`,
    steps: step
      ? steps.map((s) => ({
          key: s.id,
          label: <StepText>{s.text}</StepText>,
          about: <Opens step={s} />,
          isDone: place.finished.includes(s.id),
        }))
      : [],
    at,
    allLabel: t`All steps`,
    placeLabel: t`Step ${ph({ step: at + 1 })} of ${ph({ total: steps.length })}. Show all steps`,
    onGoTo: (index: number) => actions.open(work, { stepId: steps[index]!.id }),
    busy: actions.busy,
    actions: (
      <>
        {search ? (
          <WayButton
            isShelf={isShelf}
            sign={search.sign}
            label={search.label}
            onClick={search.run}
          />
        ) : null}
        {go ? (
          <WayButton
            isShelf={isShelf}
            isMain={next !== null || isFinished}
            sign={go.sign}
            icon={
              go.sign === 'item' && step?.doneIn && 'itemId' in step.doneIn ? (
                <ItemSign itemId={step.doneIn.itemId} />
              ) : undefined
            }
            label={go.label}
            pages={go.sign === 'read' && step?.pages ? pagesText(step.pages) : null}
            disabled={go.disabled}
            onClick={go.run}
          />
        ) : null}
      </>
    ),
    children: step ? (
      <StepText>{step.text}</StepText>
    ) : next ? (
      <Trans comment="After a study plan item is done; {title} is the next one and {duration} e.g. “20 min”">
        <span className="font-normal text-stone-600">Next:</span>{' '}
        {ph({ title: isolate(next.title) })}{' '}
        <span className="font-normal whitespace-nowrap text-stone-600 tabular-nums">
          · {ph({ duration: format.duration(next.minutes) })}
        </span>
      </Trans>
    ) : null,
  };
  if (isShelf) {
    const shortPlace = t`Step ${ph({ step: at + 1 })} of ${ph({ total: steps.length })}`;
    return (
      <GuideShelf
        {...guide}
        threadId={work.threadId}
        shortPlace={shortPlace}
        // The bar stays away while the plan itself is before them.
        toBar={work.isInSource ? null : t`Show the steps above the page`}
        dir={step ? directionOfText(step.text) : undefined}
        pages={step?.pages && way?.kind === 'open' ? pagesText(step.pages) : null}
      />
    );
  }
  return (
    <GuideBar
      {...guide}
      isWorking={isReplying}
      // Hidden, the steps are a click away in the chat of the item. With another chat there, it is
      // this item they are done with for now.
      closeLabel={
        work.isChatOnScreen
          ? t`Hide the steps`
          : t({
              message: 'Put aside for now',
              comment: 'Leaves a study plan item to go on with later',
            })
      }
      onClose={() => (work.isChatOnScreen ? hide(false) : putWorkAside(work.projectId))}
    />
  );
}
