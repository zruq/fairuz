import { isPartUnderWay, isRead } from '@fairuz/contracts';
import { useSearch } from '@tanstack/react-router';
import { useRenewedParts } from '../../plugins/items/renew-parts.ts';
import { ReadingBar, Speaks } from '../guided/reading-bar.tsx';
import { ShowReading } from '../guided/reading-in-chat.tsx';
import {
  isReadingOn,
  useReadingActions,
  useReadingOfChat,
  useReadingWork,
} from '../guided/use-guided-reading.ts';
import { useWorkTime } from '../../state/reading-time.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { PartGuide, ShowGuide } from './part-guide.tsx';
import { useWayOn } from './use-way-on.ts';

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

/** With what can be done with a chat, while the bar above the page is hidden: a way back to it. */
export function ShowWorkGuide({ threadId }: { threadId: string | undefined }) {
  // What is read goes before the item of a plan that it is part of.
  const isReading = isReadingOn(useReadingOfChat(threadId));
  return isReading ? <ShowReading threadId={threadId} /> : <ShowGuide threadId={threadId} />;
}
