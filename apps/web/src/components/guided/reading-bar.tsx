import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type GuidedPart, isRead, placeIn } from '@fairuz/contracts';
import { useEffect, useEffectEvent, useRef } from 'react';
import { isolate } from '../../lib/isolate.ts';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';
import { GuideBar } from '../guide/guide-bar.tsx';
import { GuideShelf, WayButton } from '../guide/guide-shelf.tsx';
import { putWorkAside, useKeepWork } from '../guide/last-work.ts';
import { isSecondPress, notePress } from '../guide/second-press.ts';
import { RETRY_MS, useGreetingWaiting } from '../guide/use-greeting.ts';
import { usePages } from '../../lib/pages-text.ts';
import { directionOfText } from '../../lib/text-direction.ts';
import { StepText } from '../guide/step-parts.tsx';
import type { WaySign } from '../guide/use-way-on.ts';
import type { WayInReading } from './current-reading.ts';
import {
  type ReadingActions,
  type ReadingWork,
  usePassedBy,
  useReadingActions,
  useReadingWorkOfChat,
  waitingInReading,
} from './use-guided-reading.ts';

/** Above the page while something is read together with the tutor. */
export function ReadingBar({ work, actions }: { work: ReadingWork; actions: ReadingActions }) {
  const { reading } = work;
  const isShown = useLayoutPreferences((s) => s.planGuide);
  useKeepWork(reading.projectId, isRead(reading) ? null : reading.threadId);
  return isShown ? <Bar work={work} actions={actions} /> : null;
}

/** On the message box of its chat, while the bar is hidden. */
export function ReadingShelf({ threadId }: { threadId: string | undefined }) {
  const actions = useReadingActions();
  const work = useReadingWorkOfChat(threadId, actions);
  const isShown = useLayoutPreferences((s) => s.planGuide);
  if (isShown || !work) return null;
  return <Bar work={work} actions={actions} isShelf />;
}

/** The reply that began it is saved a moment before the tutor is known to have spoken. */
const SETTLE_MS = 200;
/** Someone who only scrolls through is not spoken to at every part. */
const STAYS_MS = 4000;

/** Has the tutor speak where the learner is now, once for each place. For a chat on screen. */
export function Speaks({ work, actions }: { work: ReadingWork; actions: ReadingActions }) {
  const { reading, isReplying, isAway } = work;
  const { threadId, spoken, madeFor } = reading;
  // A chat can begin another reading, which has places of its own.
  const place = `${threadId} ${madeFor} ${placeIn(reading)}`;
  const tries = useGreetingWaiting(waitingInReading(threadId));
  const stay = usePassedBy((s) => s[threadId]);
  /** Asked for, also when it failed: the chat has a way to try that again. */
  const asked = useRef<string | null>(null);
  const greet = useEffectEvent(() => {
    asked.current = place;
    actions.greet(reading);
  });
  const hasSpoken = spoken.includes(placeIn(reading));
  // One that waits was asked for with a press: “Go on” just after the app has opened, say.
  const isWaiting = tries !== null;
  const isDue =
    actions.hasTutor &&
    !isReplying &&
    // Not for someone who only had a look at the part, and went back.
    (isWaiting || (!hasSpoken && !isAway && stay !== 'back'));
  useEffect(() => {
    // Parts can be added to a reading that was closed, and it ends once more.
    if (hasSpoken) asked.current = null;
  }, [hasSpoken]);
  useEffect(() => {
    if (!isDue) return;
    if (tries === null && asked.current === place) return;
    const timer = window.setTimeout(greet, tries ? RETRY_MS : stay ? STAYS_MS : SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [isDue, tries, stay, place]);
  return null;
}

const SIGN_OF: Record<WayInReading, WaySign> = {
  open: 'read',
  resume: 'start',
  next: 'next',
  skip: 'skip',
  done: 'done',
  start: 'start',
};

const QUIET = 'font-normal text-stone-600';

function Bar({
  work,
  actions,
  isShelf = false,
}: {
  work: ReadingWork;
  actions: ReadingActions;
  isShelf?: boolean;
}) {
  const { t } = useLingui();
  const pagesText = usePages();
  const hide = useLayoutPreferences((s) => s.setPlanGuide);
  const { reading, part, isReplying, way, go, isChatOnScreen } = work;
  const { at, stage, parts, next, resourceId, projectId } = reading;
  const isOver = isRead(reading);
  if (isOver && !next) return null;
  const pages = ({ from, to }: Pick<GuidedPart, 'from' | 'to'>) =>
    pagesText({ resourceId, from, to });
  const following = isOver
    ? next && { title: next.title, pages: pages({ from: next.page, to: next.page }) }
    : // With the book away the button brings back the part they are at.
      stage === 'answered' && way !== 'open' && parts[at + 1]
      ? { title: parts[at + 1]!.title, pages: pages(parts[at + 1]!) }
      : null;

  const guide = {
    label: t({ message: 'Reading with Fairuz', comment: 'Bar above the page' }),
    textKey: placeIn(reading) + stage,
    steps: isOver
      ? []
      : parts.map((one, i) => ({
          key: `${i}`,
          label: <StepText>{one.title}</StepText>,
          about: (
            <span className="mt-0.5 block text-xs font-normal text-stone-500 tabular-nums">
              {pages(one)}
            </span>
          ),
        })),
    at,
    allLabel: t({ message: 'All parts', comment: 'Of what is read together' }),
    placeLabel: t({
      message: `Part ${ph({ part: at + 1 })} of ${ph({ total: parts.length })}. Show all parts`,
      comment: 'Of what is read together',
    }),
    onGoTo: (index: number) => {
      if (isSecondPress()) return;
      notePress();
      actions.move(reading, { part: index });
    },
    busy: actions.busy,
    actions:
      go && way ? (
        <WayButton
          isShelf={isShelf}
          isMain={way === 'start'}
          sign={SIGN_OF[way]}
          label={go.label}
          pages={way === 'open' ? pages(part) : null}
          disabled={go.disabled}
          onClick={go.run}
        />
      ) : null,
    children: following ? (
      <Trans comment="What comes after a part, or a chapter, that was read; {pages} is e.g. “p. 98”">
        <span className={QUIET}>Next:</span> {ph({ title: isolate(following.title) })}{' '}
        <span className={`${QUIET} whitespace-nowrap tabular-nums`}>
          · {ph({ pages: following.pages })}
        </span>
      </Trans>
    ) : stage === 'asked' ? (
      <Trans comment="Above the page: the tutor asks something in the chat at the end of a part">
        One question before you go on
      </Trans>
    ) : isShelf ? (
      <StepText>{part.lookFor}</StepText>
    ) : (
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <StepText>{part.lookFor}</StepText>
        <span className={`${QUIET} whitespace-nowrap tabular-nums`}>· {pages(part)}</span>
      </div>
    ),
  };
  if (isShelf) {
    const shortPlace = t({
      message: `Part ${ph({ part: at + 1 })} of ${ph({ total: parts.length })}`,
      comment: 'Of what is read together',
    });
    const toBar = t({
      message: 'Show the parts above the page',
      comment: 'Of what is read together',
    });
    return (
      <GuideShelf
        {...guide}
        threadId={reading.threadId}
        shortPlace={shortPlace}
        toBar={toBar}
        dir={following || stage === 'asked' ? undefined : directionOfText(part.lookFor)}
        pages={way === 'open' && !following ? pages(part) : null}
      />
    );
  }
  return (
    <GuideBar
      {...guide}
      isWorking={isReplying}
      closeLabel={
        isChatOnScreen
          ? t({ message: 'Hide', comment: 'Hides the bar above the page' })
          : t({
              message: 'Put aside for now',
              comment: 'Leaves a study plan item to go on with later',
            })
      }
      onClose={() => (isChatOnScreen ? hide(false) : putWorkAside(projectId))}
    />
  );
}
