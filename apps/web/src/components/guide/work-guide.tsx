import { useLingui } from '@lingui/react/macro';
import { isPartUnderWay, isRead } from '@fairuz/contracts';
import { useSearch } from '@tanstack/react-router';
import { useRenewedParts } from '../../plugins/items/renew-parts.ts';
import { ReadingBar, ReadingShelf, Speaks } from '../guided/reading-bar.tsx';
import {
  isReadingOn,
  useReadingActions,
  useReadingOfChat,
  useReadingWork,
} from '../guided/use-guided-reading.ts';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';
import { useWorkTime } from '../../state/reading-time.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { SignpostIcon } from '../ui/icons.tsx';
import { MenuItem } from '../ui/menu.tsx';
import { PartGuide, PartShelf } from './part-guide.tsx';
import { useWayOn, useWayOnOfChat } from './use-way-on.ts';
import { useWorkOfChat } from './use-work.ts';

/**
 * Above the page: what the learner is at with the tutor. What they read together goes first, also
 * where that is the reading of an item of their plan: once it is read, the item goes on, or the next
 * one comes. One whose chat is not on screen gives way to one whose chat is.
 */
export function WorkGuide() {
  useRenewedParts(useSearch({ from: '__root__', select: (s) => s.projectId }));
  const actions = useReadingActions();
  const reading = useReadingWork(actions);
  const work = useWayOn();
  const isItemOn = work !== null && isPartUnderWay(work.part, work.place);
  // Also while they read together in it. What only waits beside something else does not count.
  const client = useWorkbenchStore((s) =>
    s.connection.status === 'connected' ? s.rpcClient : null,
  );
  useWorkTime(client, isItemOn && work.isBeforeThem ? { ...work, round: work.place.round } : null);
  const isReadingFirst =
    reading !== null &&
    (isRead(reading.reading)
      ? !isItemOn && work?.threadId !== reading.reading.threadId
      : reading.isChatOnScreen || !(isItemOn && work.isChatOnScreen));
  return (
    <>
      {/* Also when the item has the bar again: the tutor closes what was read. It never takes the
          place of another chat by itself. */}
      {reading?.isChatOnScreen ? (
        <Speaks key={reading.reading.threadId} work={reading} actions={actions} />
      ) : null}
      {isReadingFirst ? (
        <ReadingBar work={reading} actions={actions} />
      ) : work ? (
        <PartGuide work={work} />
      ) : null}
    </>
  );
}

/** On the message box of a chat, while the bar above the page is hidden. */
export function WorkShelf({ threadId }: { threadId: string | undefined }) {
  const isReading = isReadingOn(useReadingOfChat(threadId));
  const work = useWorkOfChat(threadId);
  // Once it is read, what it is part of goes on.
  return isReading || !work ? (
    <ReadingShelf threadId={threadId} />
  ) : (
    <PartShelf threadId={threadId} />
  );
}

/** In the menu of such a chat: brings the bar back. */
export function ShowWorkGuideItem({ threadId }: { threadId: string | undefined }) {
  const { t } = useLingui();
  const isReading = isReadingOn(useReadingOfChat(threadId));
  const work = useWayOnOfChat(threadId);
  const isShown = useLayoutPreferences((s) => s.planGuide);
  const show = useLayoutPreferences((s) => s.setPlanGuide);
  // The bar stays away while the plan itself is before them.
  const isItemOn = work !== null && work.step !== null && !work.isInSource;
  if (isShown || !(isReading || isItemOn)) return null;
  return (
    <MenuItem onClick={() => show(true)}>
      <SignpostIcon size={14} />
      {isReading
        ? t({ message: 'Show the parts above the page', comment: 'Of what is read together' })
        : t`Show the steps above the page`}
    </MenuItem>
  );
}
