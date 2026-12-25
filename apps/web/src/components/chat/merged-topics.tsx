import { Trans } from '@lingui/react/macro';
import { type MergedTopic, mergesOf, type MessageStep } from '@fairuz/contracts';
import { useState } from 'react';
import {
  useMergeTopicsMutation,
  useSeparateTopicMutation,
  useTopicsData,
} from '../../state/use-workbench-data.ts';
import { useQuizzesTaken } from './use-quizzes-taken.ts';

/**
 * The topics a reply merged, each with a way to take that back, in the flow of a
 * `TUTOR_REPLY`. They wait until the quizzes that the reply saved were handed in as a whole after
 * it: a topic can give their answers away.
 */
export function MergedTopics({
  projectId,
  steps,
  savedAt,
  quizIds,
}: {
  projectId: string;
  steps: readonly MessageStep[];
  savedAt: string;
  /** Null while it is not known which of its items are quizzes. */
  quizIds: readonly string[] | null;
}) {
  const merges = mergesOf(steps);
  const isTaken = useQuizzesTaken(projectId, {
    quizIds: merges.length > 0 ? quizIds : [],
    savedAt,
  });
  if (!isTaken) return null;
  return merges.map((merged) => (
    <MergedRow key={merged.topicId} projectId={projectId} merged={merged} />
  ));
}

function MergedRow({ projectId, merged }: { projectId: string; merged: MergedTopic }) {
  const { topicId, name, intoId, into } = merged;
  const { topics } = useTopicsData(projectId);
  const merge = useMergeTopicsMutation(projectId);
  const separate = useSeparateTopicMutation(projectId);
  /** Taken apart here, so it can be merged again here. */
  const [undone, setUndone] = useState(false);
  const isMerged = topics.some(({ otherNames }) =>
    otherNames.some(({ id, sameAs }) => id === topicId && sameAs === intoId),
  );
  const isApart = topics.some(({ id }) => id === topicId);
  if (!isMerged && !(undone && isApart)) return null;
  return (
    <p role="status" className="text-xs text-stone-600">
      {isMerged ? (
        <Trans comment="The tutor found two names for one topic of the quizzes">
          “<bdi>{name}</bdi>” now counts as “<bdi>{into}</bdi>”.
        </Trans>
      ) : (
        <Trans comment="After Undo: the two names of a topic count apart again">
          “<bdi>{name}</bdi>” is a topic of its own again.
        </Trans>
      )}{' '}
      <button
        type="button"
        disabled={merge.isPending || separate.isPending}
        onClick={() =>
          isMerged
            ? separate.mutate({ topicId }, { onSuccess: () => setUndone(true) })
            : merge.mutate({ topicId, intoId })
        }
        className="cursor-pointer rounded-xs font-medium text-indigo-700 hover:underline"
      >
        <Trans>Undo</Trans>
      </button>
    </p>
  );
}
