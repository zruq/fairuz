import { GUIDED_AWAY_MS, type GuidedReading, isRead, partAt, placeIn } from '@fairuz/contracts';

export interface ReadWith {
  reading: GuidedReading;
  isChatOnScreen: boolean;
}

/**
 * What the learner reads with the tutor: one that is under way whose chat is on screen, or
 * else the one they were last at. One that is read only shows with its own chat.
 */
export function readNow(
  readings: readonly GuidedReading[],
  chatsOnScreen: readonly string[],
  lastChat: string | null,
): ReadWith | null {
  const find = (id: string | null, isChatOnScreen: boolean): ReadWith[] => {
    const reading = readings.find(({ threadId }) => threadId === id);
    return reading ? [{ reading, isChatOnScreen }] : [];
  };
  const onScreen = chatsOnScreen.flatMap((id) => find(id, true));
  const all = [...onScreen, ...find(lastChat, false)];
  return all.find(({ reading }) => !isRead(reading)) ?? onScreen[0] ?? null;
}

export type WayInReading =
  /** The book is not on screen. */
  | 'open'
  /** They were away: from the start of the part they are at. */
  | 'resume'
  | 'next'
  /** There is a question they have not said anything to. */
  | 'skip'
  | 'done'
  /** What comes after it in the file. */
  | 'start';

/** The one way on from where the learner is. Null when it is read and nothing comes after it. */
export function wayInReading(
  reading: GuidedReading,
  { isOnScreen, isAway }: { isOnScreen: boolean; isAway: boolean },
): WayInReading | null {
  const { at, stage, parts, spoken, next } = reading;
  if (stage === 'done') return next ? 'start' : null;
  if (!isOnScreen) return 'open';
  if (isAway) return 'resume';
  if (stage === 'asked') return 'skip';
  const isToAsk =
    stage === 'reading' &&
    partAt(reading).question !== '' &&
    !spoken.includes(placeIn({ at, stage: 'asked' }));
  return at === parts.length - 1 && !isToAsk ? 'done' : 'next';
}

/** Nothing was read or said in it for hours. */
export const isAwayFrom = (
  { usedAt }: Pick<GuidedReading, 'usedAt'>,
  chatUsedAt: string | undefined,
  now: number,
): boolean =>
  now - Math.max(Date.parse(usedAt), chatUsedAt ? Date.parse(chatUsedAt) : 0) > GUIDED_AWAY_MS;
