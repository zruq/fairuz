import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  BookIcon,
  CheckIcon,
  ChevronRightIcon,
  ExpandIcon,
  NoteIcon,
  PenIcon,
  PlayIcon,
  QuizIcon,
  SearchIcon,
  SkipIcon,
  TutorChecksIcon,
} from '../ui/icons.tsx';
import { Button } from '../ui/button.tsx';
import type { TextDirection } from '../../i18n/i18n.ts';
import { RunningText } from '../ui/running-text.tsx';
import { type GuideProps, StepsMenu } from './guide-bar.tsx';
import { StepDots } from './step-parts.tsx';
import type { WaySign } from './use-way-on.ts';
import './guide-shelf.css';

/** More dots than these are no picture of anything. */
const MOST_DOTS = 8;

const SIGNS: Record<WaySign, ReactNode> = {
  read: <BookIcon size={16} />,
  note: <NoteIcon size={16} />,
  quiz: <QuizIcon size={16} />,
  drawing: <PenIcon size={16} />,
  item: <ExpandIcon size={16} />,
  search: <SearchIcon size={16} />,
  check: <TutorChecksIcon size={16} />,
  next: <ChevronRightIcon size={16} />,
  skip: <SkipIcon size={16} />,
  done: <CheckIcon size={16} />,
  start: <PlayIcon size={16} />,
};

/** These point onward, and so after the word. */
const POINTS_ON: readonly WaySign[] = ['next', 'skip'];

/** The way on, in the bar and on the shelf, where with little room only its sign is left. */
export function WayButton({
  sign,
  icon = SIGNS[sign],
  label,
  pages = null,
  isShelf,
  isMain = false,
  disabled = false,
  onClick,
}: {
  sign: WaySign;
  icon?: ReactNode;
  label: string;
  /** Said under the pointer, where there is no room for them. */
  pages?: string | null;
  isShelf: boolean;
  /** What to do next, as when the step is finished. */
  isMain?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { t } = useLingui();
  const title =
    pages === null
      ? label
      : t({ message: `Open ${ph({ pages })}`, comment: '{pages} is e.g. “pp. 12–18”' });
  return (
    <Button
      variant={isMain ? 'primary' : isShelf ? 'ghost' : 'secondary'}
      {...(POINTS_ON.includes(sign) ? { more: icon } : { icon })}
      disabled={disabled}
      focusableWhenDisabled
      onClick={onClick}
      {...(isShelf ? { 'aria-label': label, title, className: 'guide-shelf-button' } : {})}
    >
      {label}
    </Button>
  );
}

/** The step that each chat had last. */
const shownLast = new Map<string, string>();

/** Whether a chat has not shown this step yet: coming back to a chat does not make its step new. */
function useIsNew(threadId: string, step: string): boolean {
  const [isNew] = useState(() => shownLast.get(threadId) !== step);
  useEffect(() => void shownLast.set(threadId, step), [threadId, step]);
  return isNew;
}

/** What to do now. Mounted anew for each step. */
function ShelfWords({
  threadId,
  step,
  dir,
  pages,
  children,
}: {
  threadId: string;
  step: string;
  dir: TextDirection | undefined;
  pages: string | null;
  children: ReactNode;
}) {
  const isNew = useIsNew(threadId, step);
  return (
    <div className="work-in flex items-baseline gap-2">
      <div className="min-w-0">
        <RunningText dir={dir} isNew={isNew}>
          {children}
        </RunningText>
      </div>
      {pages ? (
        <span className="guide-shelf-pages shrink-0 font-normal text-stone-500 tabular-nums">
          {pages}
        </span>
      ) : null}
    </div>
  );
}

/**
 * On the message box of a chat, while the bar above the page is hidden: what to do now, and the way
 * on.
 */
export function GuideShelf({
  threadId,
  label,
  textKey,
  dir,
  pages = null,
  children,
  steps,
  at,
  allLabel,
  placeLabel,
  shortPlace,
  toBar,
  onGoTo,
  busy = false,
  actions,
}: GuideProps & {
  /** The chat it is on. */
  threadId: string;
  /** The way that the words of the step run. */
  dir?: TextDirection | undefined;
  /** To read, until they are open: then they say so themselves. */
  pages?: string | null;
  /** Where they are, instead of too many dots. */
  shortPlace: string;
  /** Says that the bar comes back above the page. Null while it can't. */
  toBar: string | null;
}) {
  const shelf = useRef<HTMLElement | null>(null);
  const several = steps.length > 1;
  return (
    <section ref={shelf} aria-label={label} data-running-row className="guide-shelf">
      {several ? (
        <StepsMenu
          steps={steps}
          at={at}
          allLabel={allLabel}
          placeLabel={placeLabel}
          onGoTo={onGoTo}
          busy={busy}
          shelf={shelf}
          toBar={toBar}
          className="guide-shelf-steps"
        >
          {steps.length > MOST_DOTS ? (
            <span className="px-1">{shortPlace}</span>
          ) : (
            <StepDots count={steps.length} at={at} />
          )}
          <span className="guide-shelf-place">{at + 1}</span>
        </StepsMenu>
      ) : null}
      <div role="status" className="min-w-0 flex-1 font-medium text-stone-950">
        <ShelfWords key={textKey} threadId={threadId} step={textKey} dir={dir} pages={pages}>
          {children}
        </ShelfWords>
      </div>
      <div className="flex shrink-0 gap-1">{actions}</div>
    </section>
  );
}
