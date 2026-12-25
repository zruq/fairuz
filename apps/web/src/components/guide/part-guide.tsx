import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { isPartUnderWay, kindOfStep, quizOfPart } from '@fairuz/contracts';
import { useEffect, useEffectEvent, useRef } from 'react';
import { isolate } from '../../lib/isolate.ts';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';
import { getProjectTabs } from '../../state/workbench-tabs.ts';
import { useDayFormat } from '../../lib/day-format.ts';
import { Opens, StepDots, StepText } from './step-parts.tsx';
import { Button } from '../ui/button.tsx';
import { GuideBar } from './guide-bar.tsx';
import { putWorkAside, useKeepWork } from './last-work.ts';
import { isStepOnScreen } from './step-tabs.ts';
import { RETRY_MS, useGreetingWaiting } from './use-greeting.ts';
import { type CurrentWork, useWayOn } from './use-way-on.ts';

/**
 * Above the page while something is worked on with the tutor: the tutor, what to do now, and the
 * way on. Hidden, its button moves to the chat of the work.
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

function Guide({ work }: { work: CurrentWork }) {
  const { t } = useLingui();
  const format = useDayFormat();
  const { steps, at, step, isFinished, place, way, go, search, isReplying, actions } = work;
  const hide = useLayoutPreferences((s) => s.setPlanGuide);
  const next = way?.kind === 'start' ? way.next : null;
  if (!step && !next) return null;
  return (
    <GuideBar
      label={t({ message: 'With Fairuz', context: 'study plan step' })}
      isWorking={isReplying}
      textKey={step ? `${at}` : 'done'}
      steps={
        step
          ? steps.map((s) => ({
              key: s.id,
              label: <StepText>{s.text}</StepText>,
              about: <Opens step={s} />,
              isDone: place.finished.includes(s.id),
            }))
          : []
      }
      at={at}
      allLabel={t`All steps`}
      placeLabel={t`Step ${ph({ step: at + 1 })} of ${ph({ total: steps.length })}. Show all steps`}
      onGoTo={(index) => actions.open(work, { stepId: steps[index]!.id })}
      busy={actions.busy}
      actions={
        <>
          {search ? <Button onClick={search.run}>{search.label}</Button> : null}
          {go ? (
            <Button
              variant={next || isFinished ? 'primary' : 'secondary'}
              disabled={go.disabled}
              focusableWhenDisabled
              onClick={go.run}
            >
              {go.label}
            </Button>
          ) : null}
        </>
      }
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
    >
      {step ? (
        <StepText>{step.text}</StepText>
      ) : next ? (
        <Trans comment="After a study plan item is done; {title} is the next one and {duration} e.g. “20 min”">
          <span className="font-normal text-stone-600">Next:</span>{' '}
          {ph({ title: isolate(next.title) })}{' '}
          <span className="font-normal whitespace-nowrap text-stone-600 tabular-nums">
            · {ph({ duration: format.duration(next.minutes) })}
          </span>
        </Trans>
      ) : null}
    </GuideBar>
  );
}

/** In the head of the chat of the work while the steps are hidden: where they are, and a way back. */
export function ShowGuide({ threadId }: { threadId: string | undefined }) {
  const { t } = useLingui();
  const work = useWayOn();
  const isShown = useLayoutPreferences((s) => s.planGuide);
  const show = useLayoutPreferences((s) => s.setPlanGuide);
  if (isShown || !work?.step || work.threadId !== threadId) return null;
  const { steps, at } = work;
  return (
    <Button variant="ghost" title={t`Show the steps above the page`} onClick={() => show(true)}>
      {steps.length > 1 ? (
        <span className="flex items-center gap-1">
          <StepDots count={steps.length} at={at} />
          <span className="whitespace-nowrap">
            {t`Step ${ph({ step: at + 1 })} of ${ph({ total: steps.length })}`}
          </span>
        </span>
      ) : (
        <Trans>Show the step</Trans>
      )}
    </Button>
  );
}
