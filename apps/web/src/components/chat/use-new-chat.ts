import { PLUGIN_REPORTS_PER_MESSAGE, type PluginReport, type QuizRef } from '@fairuz/contracts';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { sideChatSearch } from '../../lib/tab-location.ts';
import { settingsAt } from '../../lib/workbench-search.ts';
import { isBefore, showChat } from '../../plugins/api/going.ts';
import { newsWaiting, reportsOnScreen, resolveActiveView } from '../../state/active-view.ts';
import { useAiFor } from '../../state/chat-ai.ts';
import { useSendMessageMutation } from '../../state/use-workbench-data.ts';
import { forgetPicked, newChatKey, pickedInNewChat } from '../../state/workbench-store.ts';

interface NewChatOptions {
  /** The study aid this message starts. */
  skillId?: string;
  /** The quiz result this message is about. */
  quizRef?: QuizRef;
  /** A chat that is already there, instead of a new one. */
  threadId?: string;
  /** What waits in that chat for a message of the learner's own. */
  heldCaptureIds?: string[];
  /** What a plugin said had just happened. */
  happened?: readonly PluginReport[];
  onSent?: () => void;
  /** What the chat is called when it begins with a result and no words. */
  title?: string;
  /** When it is not the open one. */
  projectId?: string;
}

/** Starts a new chat beside the reader with a message, sent at once, or goes on with one. */
export function useNewChat() {
  const navigate = useNavigate();
  const openProjectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const aiFor = useAiFor();
  const send = useSendMessageMutation();
  /** Whether the server has it in the end. When not, the chat says why. */
  async function begin(
    content: string,
    {
      skillId,
      quizRef,
      threadId,
      heldCaptureIds,
      happened = [],
      onSent,
      title,
      projectId = openProjectId,
    }: NewChatOptions = {},
  ): Promise<boolean> {
    if (!projectId) return false;
    const ai = aiFor(threadId, projectId);
    if (!ai) {
      void navigate({ ...settingsAt('ai'), search: (prev) => prev });
      return false;
    }
    const picked = pickedInNewChat(projectId);
    // A line that something was finished names that alone.
    const waiting = content ? newsWaiting(threadId ?? newChatKey(projectId), projectId) : [];
    const others = waiting.filter(({ id }) => !happened.some((told) => told.id === id));
    let isSent = false;
    const sending = send.mutateAsync({
      content,
      projectId,
      activeThreadId: threadId,
      ai,
      activeView: resolveActiveView(projectId),
      skillId,
      quizRef,
      heldCaptureIds,
      reports: [...reportsOnScreen(projectId), ...others, ...happened].slice(
        -PLUGIN_REPORTS_PER_MESSAGE,
      ),
      onThreadCreated: (id) => {
        if (picked) forgetPicked(projectId);
        if (!isBefore(projectId)) {
          void showChat(projectId, id);
          return;
        }
        void navigate({
          to: '.',
          search: (prev) => ({ ...prev, ...sideChatSearch({ kind: 'chat', id }) }),
        });
      },
      onSent: () => {
        isSent = true;
        onSent?.();
      },
      title,
    });
    return sending.then(
      () => isSent,
      () => isSent,
    );
  }
  return {
    busy: send.isPending,
    begin,
    start: (content: string, options?: NewChatOptions) => void begin(content, options),
  };
}
