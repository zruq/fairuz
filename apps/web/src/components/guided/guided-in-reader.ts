import { useLingui } from '@lingui/react/macro';
import { isRead, type PartEnd, placeIn } from '@fairuz/contracts';
import { useEffect, useEffectEvent, useState } from 'react';
import { type PartStart, useReaderFocus } from '../../state/reader-focus.ts';
import { ReadingFollower } from './part-end.ts';
import { noteStay, useReadingActions, useReadingWork } from './use-guided-reading.ts';

/** What a reader shows of something read together in its file. */
export interface GuidedInReader {
  /** Another one for each part, and when a question was asked or answered. */
  key: string;
  /** Where the part they are at ends, and where the one before it did. */
  end: PartEnd;
  before: PartEnd | null;
  /** They are being taken on. */
  isBusy: boolean;
  /** What a press on the tutor's mark there does. */
  label: string;
  onGoOn: () => void;
  /** They read on past the end without pressing anything. False when that changes nothing now. */
  onReadPast: () => boolean;
  /** Whether they are in the part, or went back to read what is before it. */
  onLook: (isInPart: boolean) => void;
}

const footOfPage = (pageNum: number): PartEnd => ({ pageNum, spot: null, quote: '', at: null });

export function useGuidedInReader(resourceId: string): GuidedInReader | null {
  const { t } = useLingui();
  const actions = useReadingActions();
  const work = useReadingWork(actions);
  if (!work || work.reading.resourceId !== resourceId || isRead(work.reading)) return null;
  const { reading, part, go, isAwayNow } = work;
  const { threadId, parts, at, stage } = reading;
  const before = parts[at - 1];
  return {
    key: `${threadId} ${placeIn(reading)} ${stage}`,
    end: part.end ?? footOfPage(part.to),
    before: before ? (before.end ?? footOfPage(before.to)) : null,
    isBusy: actions.busy,
    label:
      go?.label ??
      t({ message: 'Next', comment: 'Goes to the next part of what is read together' }),
    onGoOn: () => go?.run(),
    onReadPast: () => {
      // After a while away they first say that they go on, and a question waits for them.
      if (stage === 'asked' || at === parts.length - 1 || actions.busy || isAwayNow()) return false;
      actions.move(reading, 'past');
      return true;
    },
    onLook: (isInPart) => noteStay(threadId, isInPart),
  };
}

/** Where a reader is asked to go, for its own file. */
export const usePartStart = (resourceId: string): PartStart | null =>
  useReaderFocus((s) => (s.part?.resourceId === resourceId ? s.part : null));

/** Follows the learner past the end of a part: to be called on each scroll. */
export function useReadPast(
  guided: GuidedInReader | null,
  {
    isPast,
    isByHand,
  }: {
    /** Whether the end of a part is out of view at the top. Null while that is not known. */
    isPast: (end: PartEnd) => boolean | null;
    /** The learner moved the view, and not a link, a search or the reader itself. */
    isByHand: () => boolean;
  },
): () => void {
  const [follower] = useState(() => new ReadingFollower());
  const look = () => {
    if (!guided) return;
    guided.onLook(!guided.before || isPast(guided.before) !== false);
    const passes = follower.scrolled(guided.key, isPast(guided.end), isByHand());
    if (passes && guided.onReadPast()) follower.goesOn(guided.key);
  };
  const { key, isBusy } = guided ?? {};
  const arrive = useEffectEvent(() => {
    if (guided && follower.arrivedAt(guided.key, isPast(guided.end))) look();
  });
  // Not while a move is being made: the next one would not count.
  useEffect(() => {
    if (key && !isBusy) arrive();
  }, [key, isBusy]);
  return look;
}
