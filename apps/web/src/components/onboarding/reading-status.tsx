import { isUnspoken } from '@fairuz/contracts';
import { ph } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import { useEffect, useEffectEvent, useState } from 'react';
import { isolate } from '../../lib/isolate.ts';
import { stepTarget } from '../../lib/tool-labels.ts';
import { followingInto, useFollowingFiles } from '../../state/following-files.ts';
import { useNewProject } from '../../state/new-project.ts';
import { useResourcesData, useThreadDetailData } from '../../state/use-workbench-data.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { useLiveSteps } from '../chat/use-live-steps.ts';

/** Whether the tutor has begun to speak in the setup. Until then there is no talk to make room for. */
export function useHasSpoken(): boolean {
  const { threadId } = useNewProject();
  const { messages } = useThreadDetailData(threadId ?? undefined);
  const isSpeaking = useWorkbenchStore((s) =>
    Boolean(threadId && s.streamingTurns[threadId]?.text),
  );
  const speaks = isSpeaking || messages.some((message) => !isUnspoken(message));
  // The end of a reply is heard before the reply that was saved with it.
  const [spokenIn, setSpokenIn] = useState<string | null>(null);
  if (speaks && spokenIn !== threadId) setSpokenIn(threadId);
  return threadId !== null && (speaks || spokenIn === threadId);
}

/** What the tutor is doing before it speaks, one thing at a time. The mark above says who. */
export function ReadingStatus({
  onFailed,
}: {
  /** The project opens on the chat, which says what went wrong and can try again. */
  onFailed: () => void;
}) {
  const { projectId, threadId, reading, started } = useNewProject();
  const { resources } = useResourcesData(projectId ?? undefined);
  const isComing = useFollowingFiles((s) => followingInto(projectId)(s).length > 0);
  const turn = useWorkbenchStore((s) => (threadId ? s.streamingTurns[threadId] : undefined));
  const error = useWorkbenchStore((s) => (threadId ? s.threadErrors[threadId] : undefined));
  const { liveSteps } = useLiveSteps(turn);
  // The file it has open. Which tool it uses for that says nothing to anyone here.
  const file = liveSteps
    .flatMap((step) => {
      const target = stepTarget(step);
      return resources.filter(({ id }) => target?.kind === 'pdf' && target.id === id);
    })
    .at(-1);
  const count = resources.length;

  const failed = useEffectEvent(onFailed);
  useEffect(() => {
    if (error) failed();
  }, [error]);

  return (
    <p role="status" className="reading-status">
      <span key={file?.id ?? ''}>
        {file ? (
          <Trans comment="Shown while the tutor looks into a file">
            Reading “{ph({ title: isolate(file.title) })}”…
          </Trans>
        ) : !started && (reading || isComing) ? (
          <Trans>Adding your files…</Trans>
        ) : count > 0 ? (
          <Plural value={count} one="Looking at your file…" other="Looking at your files…" />
        ) : (
          <Trans comment="Shown while the tutor works on a reply">Thinking</Trans>
        )}
      </span>
    </p>
  );
}
