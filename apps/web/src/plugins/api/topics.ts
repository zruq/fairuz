import type { TopicRecord } from 'fairuz/next';
import {
  dayOf,
  MAX_TOPIC_NAMES,
  TopicNameSchema,
  type TopicRecord as SavedRecord,
} from '@fairuz/contracts';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { threadDisplayTitle } from '../../lib/default-titles.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { getReadyRpcClient, useRpcReady } from '../../state/use-workbench-data.ts';

/** What the learner did on ideas that a plugin knows by name. */

const NONE: readonly (TopicRecord | null)[] = [];

/** One that is no name, such as an empty one, would have the server refuse all of them. */
const canBeAsked = (names: readonly string[]) =>
  names.filter((name) => TopicNameSchema.safeParse(name).success).slice(0, MAX_TOPIC_NAMES);

type Known = ReadonlyMap<string, TopicRecord | null>;

const recordFor = (record: SavedRecord): TopicRecord => ({
  name: record.name,
  answers: record.answers.map(({ isRight, answeredAt }) => ({
    isRight,
    day: dayOf(new Date(answeredAt)),
  })),
  mistakes: record.mistakes.map(({ artifactId, title, said }) => ({
    id: artifactId,
    title,
    said,
  })),
  chats: record.chats.map((chat) => ({ id: chat.id, title: threadDisplayTitle(chat) })),
});

export function useTopics(
  projectId: string,
  names: readonly string[],
): readonly (TopicRecord | null)[] {
  const ready = useRpcReady();
  const asked = canBeAsked(names);
  const { data } = useQuery({
    queryKey: queryKeys.topicRecords(projectId, asked),
    queryFn:
      ready && asked.length > 0
        ? async () => {
            const records = await getReadyRpcClient().getTopicRecords(projectId, asked);
            const known: Known = new Map(
              asked.map((name, i) => [name, records[i] ? recordFor(records[i]) : null]),
            );
            return { projectId, known };
          }
        : skipToken,
    // What is known stays on screen while one name more is asked about.
    placeholderData: (before) => (before?.projectId === projectId ? before : undefined),
    meta: { suppressGlobalError: true },
  });
  // A plugin makes the list anew each time it draws.
  const list = JSON.stringify(names);
  return useMemo(
    () =>
      data ? (JSON.parse(list) as string[]).map((name) => data.known.get(name) ?? null) : NONE,
    [data, list],
  );
}
