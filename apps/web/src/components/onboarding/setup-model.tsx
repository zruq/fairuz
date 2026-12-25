import { useEffect } from 'react';
import { useChatAi } from '../../state/chat-ai.ts';
import { useNewProject } from '../../state/new-project.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import { ModelSelector } from '../composer/model-selector.tsx';

/**
 * Under the mark, the model that sets the project up. Another one can be picked at any time: until
 * the tutor has said something it reads again with that, and from then on its next reply is by it.
 * What the learner does next, in a chat of its own, begins with it too. Settings stay as they are.
 */
export function SetupModel({
  hasSpoken,
  onChoosing,
  onStop,
}: {
  hasSpoken: boolean;
  /** The picker is open: they may still pick another one. */
  onChoosing: (isChoosing: boolean) => void;
  /** What the tutor reads with now is not what they want. */
  onStop: () => void;
}) {
  const { projectId, threadId, opening } = useNewProject();
  const setup = useChatAi({ threadId, projectId });
  const next = useChatAi({ threadId: null, projectId });
  const isReplying = useWorkbenchStore(
    ({ streamingTurns, sendingChats }) =>
      threadId !== null && (threadId in streamingTurns || threadId in sendingChats),
  );
  useEffect(() => () => onChoosing(false), [onChoosing]);
  if (!setup.ai) return null;
  return (
    <ModelSelector
      variant="button"
      ignoresSame
      ai={setup.ai}
      disabled={opening || (hasSpoken && isReplying)}
      onOpenChange={onChoosing}
      onChoose={(picked) => {
        if (threadId && hasSpoken) {
          setup.choose(picked, () => next.choose(picked));
          return;
        }
        next.choose(picked);
        onStop();
      }}
    />
  );
}
