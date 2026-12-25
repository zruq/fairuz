import { isPartUnderWay } from '@fairuz/contracts';
import type { BegunPart } from '../../state/work-places.ts';

export interface WorkedOn extends BegunPart {
  threadId: string;
  isChatOnScreen: boolean;
}

/**
 * What the learner works on: something under way whose chat is on screen, or else what they were
 * last at, which another chat does not end. What is done only shows with its own chat.
 */
export function workedOn(
  parts: readonly BegunPart[],
  chatsOnScreen: readonly string[],
  lastChat: string | null,
): WorkedOn | null {
  const find = (threadId: string, isChatOnScreen: boolean): WorkedOn[] => {
    const found = parts.find(({ place }) => place.threadId === threadId);
    return found ? [{ ...found, threadId, isChatOnScreen }] : [];
  };
  const onScreen = chatsOnScreen.flatMap((id) => find(id, true));
  const last = lastChat ? find(lastChat, false) : [];
  return (
    [...onScreen, ...last].find(({ part, place }) => isPartUnderWay(part, place)) ??
    onScreen[0] ??
    null
  );
}
