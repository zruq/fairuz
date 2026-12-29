import { useLingui } from '@lingui/react/macro';
import {
  isPartUnderWay,
  kindOfStep,
  stepIndexOf,
  type WorkRef,
  type WorkStep,
} from '@fairuz/contracts';
import { useSearch } from '@tanstack/react-router';
import { itemKind } from '../../plugins/plugins.ts';
import { useOpenItemsData } from '../../state/plugin-items.ts';
import { requestSearch } from '../../state/search-request.ts';
import { focusedTab, tabKey, useProjectTabs } from '../../state/workbench-tabs.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { useIsPart } from '../days/item-source.tsx';
import { useDaySources } from '../days/use-day-sources.ts';
import type { WorkedOn } from './current-work.ts';
import { isSecondPress } from './second-press.ts';
import { isAnyOfStepOpen, isInChat, isStepOnScreen, tabOfSource } from './step-tabs.ts';
import { useCurrentWork, useCurrentWorkOfChat, useWork, type WorkActions } from './use-work.ts';
import { type WayOn, wayOn } from './way-on.ts';

/** What a button opens or does, for its picture where there is no room for words. */
export type WaySign =
  | 'read'
  | 'note'
  | 'quiz'
  | 'drawing'
  | 'item'
  | 'search'
  | 'check'
  | 'next'
  | 'skip'
  | 'done'
  | 'start';

/** A button that does something for the work. */
export interface GuideAction {
  label: string;
  sign: WaySign;
  disabled: boolean;
  run: () => void;
}

/** What to go on with once something is done. */
export interface NextPart {
  ref: WorkRef;
  title: string;
  minutes: number;
}

export interface CurrentWork extends WorkedOn {
  steps: readonly WorkStep[];
  /** The step they are at, from 0. */
  at: number;
  /** Null once it is done. */
  step: WorkStep | null;
  /** What that is done in said that they are done with it. */
  isFinished: boolean;
  isReplying: boolean;
  /** What it is a part of is before them, which has its own way to go on. */
  isInSource: boolean;
  /** Its chat is on screen, or something of the step. */
  isBeforeThem: boolean;
  way: WayOn<NextPart> | null;
  go: GuideAction | null;
  /** Looks up what the step says to look up. */
  search: GuideAction | null;
  actions: WorkActions;
}

/** Where the learner is with what they work on, and the way on from there. For the bar, which is one. */
export const useWayOn = (): CurrentWork | null => useWayOnIn(useCurrentWork());

/** The same for what stands in a chat. */
export const useWayOnOfChat = (threadId: string | undefined): CurrentWork | null =>
  useWayOnIn(useCurrentWorkOfChat(threadId));

function useWayOnIn(current: WorkedOn | null): CurrentWork | null {
  const { t } = useLingui();
  const actions = useWork();
  const after = useNextAfter();
  const isTickedByQuiz = useIsTickedByQuiz();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const tabs = useProjectTabs(projectId);
  const threadId = current?.threadId ?? '';
  const isReplying = useWorkbenchStore((s) =>
    Boolean(s.streamingTurns[threadId] ?? s.sendingChats[threadId]),
  );
  if (!current) return null;
  const { source, part, place, isChatOnScreen } = current;
  const isOnScreen =
    isStepOnScreen(tabs, current, actions.onPaper) && (isChatOnScreen || !isInChat(current));
  const going = isPartUnderWay(part, place);
  const way = wayOn({
    part,
    place,
    next: going ? null : after(current),
    isOnScreen,
    isReplying,
    // Once its plugin has taken in how it went, and that did not tick it off, it is theirs to do.
    isTickedByQuiz: place.countedRunId === null && isTickedByQuiz(source.id),
  });
  const front = focusedTab(tabs);
  const isSourceInFront = front !== null && tabKey(front) === tabKey(tabOfSource(source));
  const at = stepIndexOf(part, place);
  const step = going ? part.steps[at]! : null;

  /** What has a name of its own to open. A quiz that is still to be made is only a chat. */
  const opens = (() => {
    if (way?.kind !== 'open' || !step || isInChat(current)) return null;
    const kind = kindOfStep(step);
    if (kind === 'read') return step.pages ? kind : null;
    return kind === 'note' || kind === 'quiz' ? kind : null;
  })();
  const openSign = opens ?? (step && kindOfStep(step) === 'drawing' ? 'drawing' : 'item');
  const openLabel = () => {
    switch (opens) {
      case 'read':
        return step!.pages!.to > step!.pages!.from ? t`Open the pages` : t`Open the page`;
      case 'note':
        return t`Open the note`;
      case 'quiz':
        return t`Open the quiz`;
      default:
        return way?.kind === 'open' && way.isNew
          ? t({ message: 'Open it', comment: 'Opens what a study plan step is done in' })
          : t({ message: 'Go back to it', comment: 'Opens what a study plan step is done in' });
    }
  };
  const labels = {
    check: t({ message: 'Check my answer', comment: 'Message to the tutor, and its button' }),
    next: t({ message: 'Next', comment: 'Goes to the next step of a study plan item' }),
    done: t({ message: 'Done', comment: 'Ticks off a study plan item' }),
    start: t({ message: 'Start', context: 'study plan item' }),
  };
  const run = () => {
    // The work has the bar again after what was read together in it.
    if (isSecondPress()) return undefined;
    switch (way?.kind) {
      case 'open':
        return actions.open(current);
      case 'check':
        return void actions.check(current).catch(() => undefined);
      case 'next':
        return actions.open(current, { stepId: way.stepId });
      case 'done':
        return void actions.finish(current).catch(() => undefined);
      case 'start':
        return actions.open(way.next.ref);
      default:
        return undefined;
    }
  };
  return {
    ...current,
    steps: part.steps,
    at,
    step,
    isFinished: step !== null && place.finished.includes(step.id),
    isReplying,
    isInSource: isSourceInFront && !(going && isOnScreen),
    isBeforeThem: isChatOnScreen || isAnyOfStepOpen(tabs, current, actions.onPaper),
    way,
    go: way && {
      label: way.kind === 'open' ? openLabel() : labels[way.kind],
      sign: way.kind === 'open' ? openSign : way.kind,
      disabled:
        actions.busy ||
        (way.kind === 'check' && isReplying) ||
        // Both are something to tell the tutor.
        ((way.kind === 'check' || way.kind === 'done') && actions.isLookingForTutor),
      run,
    },
    search:
      step?.searchFor && kindOfStep(step) === 'search'
        ? {
            label: t({ message: 'Search', context: 'study plan step' }),
            sign: 'search',
            disabled: false,
            run: () => requestSearch(step.searchFor!),
          }
        : null,
    actions,
  };
}

/** Whether the plugin of an item takes in how a quiz of it went. */
function useIsTickedByQuiz(): (itemId: string) => boolean {
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { items } = useOpenItemsData(projectId);
  return (itemId) => {
    const item = items.find(({ id }) => id === itemId);
    return Boolean(item && itemKind(item)?.next?.work?.quizTaken);
  };
}

/** What comes after something that was just done: what else of the same is left for today. */
function useNextAfter(): (work: WorkedOn) => NextPart | null {
  const { sources, now } = useDaySources();
  const isPart = useIsPart();
  return ({ source, partId }) => {
    const entries = sources.find(({ id }) => id === source.id)?.entries ?? [];
    const done = entries.find(({ id }) => id === partId);
    // One that was done on another day is only being looked at again.
    if (!done?.isDone || done.day !== now.today) return null;
    const next = entries.find(
      ({ id, day, isDone, isDeadline }) =>
        day === now.today && !isDone && !isDeadline && isPart(source.id, id),
    );
    return next
      ? { ref: { source, partId: next.id }, title: next.title, minutes: next.minutes }
      : null;
  };
}
