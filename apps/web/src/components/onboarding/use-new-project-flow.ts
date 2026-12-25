import {
  type ProjectStart,
  type Resource,
  type SetupProposal,
  type Thread,
  type ThreadDetailResult,
} from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { bringFiles, forgetFiles, reportNotAdded } from '../../state/following-files.ts';
import { provisionalName, useNewProject } from '../../state/new-project.ts';
import { forgetDraftAi, isSameAi, useAiFor, useChatAi } from '../../state/chat-ai.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { askForSetup, putSetupChat } from '../../state/setup-chat.ts';
import { setSetupHeard, setupChanges, setupChoices, setupDraft } from '../../state/setup-drafts.ts';
import {
  getReadyRpcClient,
  useAcceptSetupMutation,
  useCreateProjectMutation,
  useDeleteProjectMutation,
  useSettingsData,
  useSendMessageMutation,
  useUpdateSettingsMutation,
} from '../../state/use-workbench-data.ts';
import { newChatKey, useWorkbenchStore, workbenchStore } from '../../state/workbench-store.ts';

/** The large mark on the page and the one in the header are one thing: it moves from one to the other. */
async function withRingMovingHome(open: () => Promise<void>): Promise<void> {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still || !document.startViewTransition) return open();
  const transition = document.startViewTransition(open);
  // Skipped, for a hidden window for example. The project opens all the same.
  transition.ready.catch(() => undefined);
  await transition.updateCallbackDone;
}

/** What moves a new project along: it is made, set up by the tutor, and opened or given up. */
export function useNewProjectFlow() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { settings } = useSettingsData();
  const madeId = useNewProject((s) => s.projectId);
  // What is picked during the setup is kept for the new chat of the project, which is the one that
  // comes after it.
  const { ai: firstAi } = useChatAi({ threadId: null, projectId: madeId });
  const aiFor = useAiFor();
  const updateSettings = useUpdateSettingsMutation();
  const createProject = useCreateProjectMutation();
  const deleteProject = useDeleteProjectMutation();
  const acceptSetup = useAcceptSetupMutation();
  const sendMessage = useSendMessageMutation();
  const setGlobalError = useWorkbenchStore((s) => s.setGlobalError);

  /** A project like any other from here on. Its files come in while the learner goes on. */
  async function make(): Promise<boolean> {
    const { opening, projectId, files, setOpening, setNotMade, setMade } = useNewProject.getState();
    if (opening || projectId) return false;
    setOpening(true);
    try {
      const project = await createProject.mutateAsync({
        name: provisionalName(files) || t`New project`,
      });
      setMade(project.id, {
        add: (item) => bringFiles(queryClient, project.id, [item]),
        leaveOut: ({ wrongType, unreadable, isProtected }) =>
          reportNotAdded(project.id, {
            skipped: wrongType,
            unopened: [...unreadable, ...isProtected],
          }),
      });
      return true;
    } catch (err) {
      setNotMade(
        (err instanceof Error && err.message) || t`Couldn’t create the project. Try again.`,
      );
      return false;
    }
  }

  /**
   * Opens it with a chat beside it: this one, or a new one. What is open is the file that comes
   * next, or the last one that came in.
   */
  async function open(threadId?: string, next?: ProjectStart | null): Promise<void> {
    const { projectId, opening, setOpening, leave } = useNewProject.getState();
    if (!projectId || opening) return;
    setOpening(true);
    const files = queryClient.getQueryData<Resource[]>(queryKeys.resources(projectId)) ?? [];
    const chat = threadId ? { threadId } : { draftThread: true };
    const begun = files.find(({ id }) => id === next?.resourceId);
    const file = begun
      ? { resourceId: begun.id, page: Math.min(next?.page ?? 1, begun.pageCount) }
      : { resourceId: files.at(-1)?.id, page: 1 };
    if (settings.onboarding === 'new') updateSettings.mutate({ onboarding: 'reader_tip' });
    await withRingMovingHome(() =>
      navigate({
        to: '/',
        search: { projectId, ...file, ...chat },
      }),
    );
    // A new chat has it from here on, and this one has its own.
    if (threadId) forgetDraftAi(projectId);
    leave();
    // Those that waited for an answer about LibreOffice say now why they are not in.
    bringFiles(queryClient, projectId);
  }

  /**
   * Saves what the tutor proposed, as the learner changed it, and opens the project: on what they
   * picked to do next, which starts in a chat of its own, or on a new chat that offers it.
   */
  async function accept(
    replyId: string,
    proposal: SetupProposal,
    start: ProjectStart | null,
  ): Promise<void> {
    const { projectId, threadId: setupId, opening, setOpening } = useNewProject.getState();
    if (!projectId || opening) return;
    setOpening(true);
    try {
      await acceptSetup.mutateAsync({ projectId, replyId, ...setupChoices(replyId, proposal) });
    } catch {
      // Said at the top of the window. The proposal is still there to accept.
      return;
    } finally {
      setOpening(false);
    }
    // The one that the button names, also when Settings have another one by now.
    const ai = aiFor(setupId);
    if (ai && !isSameAi(ai, aiFor())) {
      workbenchStore.getState().setComposerAi(newChatKey(projectId), ai);
    }
    if (!start || !ai) {
      // On the cover of what Fairuz recommends, where the new chat offers what can be done next.
      const [first] = proposal.starts;
      return open(undefined, first && { ...first, page: null });
    }
    let threadId: string | undefined;
    const sent = sendMessage.mutateAsync({
      content: start.message,
      skillId: start.skillId ?? undefined,
      projectId,
      activeThreadId: undefined,
      ai,
      onThreadCreated: (id) => {
        threadId = id;
        void open(id, start);
      },
    });
    // The chat says why it could not be sent. Without a chat, the new one still offers it.
    await sent.catch(() => (threadId ? undefined : open(undefined, start)));
  }

  /** Has the tutor look at the files and speak first. When that does not start, the project opens. */
  async function startSetup(): Promise<void> {
    const { projectId, started, setStarted, startAgain, setThread } = useNewProject.getState();
    if (!projectId || started || !firstAi) return;
    setStarted();
    const isStillOn = () => useNewProject.getState().projectId === projectId;
    const picked = () => workbenchStore.getState().composerAis[newChatKey(projectId)];
    const pickedBefore = picked();
    // Not while the project is being opened or given up, nor with another model than they want now.
    const isWanted = () => !useNewProject.getState().opening && picked() === pickedBefore;
    try {
      const asked = await askForSetup(projectId, firstAi);
      const { thread } = asked;
      if (!isStillOn()) {
        // Skipped meanwhile.
        await forgetChat(thread);
        return;
      }
      if (!isWanted()) {
        void forgetChat(thread);
        startAgain();
        return;
      }
      putSetupChat(queryClient, asked);
      setThread(thread.id);
    } catch (err) {
      if (!isStillOn()) return;
      if (!isWanted()) {
        startAgain();
        return;
      }
      setGlobalError(err instanceof Error ? err.message : String(err));
      await open();
    }
  }

  /** Files came in after the tutor proposed this: it looks at them, and says what they change. */
  async function reviewSetup(replyId: string, proposal: SetupProposal): Promise<void> {
    const { threadId } = useNewProject.getState();
    const ai = aiFor(threadId);
    if (!threadId || !ai) return;
    const { setSendingChat } = workbenchStore.getState();
    setSendingChat(threadId, true);
    const draft = setupDraft(replyId, proposal);
    try {
      const turnId = await getReadyRpcClient().reviewProjectSetup({
        threadId,
        replyId,
        ...ai,
        changes: setupChanges(replyId, proposal),
      });
      // Without a turn it was told nothing: it knew the files, or has proposed something else since.
      if (turnId) setSetupHeard(replyId, draft);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err));
    } finally {
      setSendingChat(threadId, false);
    }
  }

  /** Stops what the tutor began before it has said anything, so that it can start with another model. */
  function stopReading(): void {
    const { projectId, threadId, startAgain } = useNewProject.getState();
    // One that is still starting sees by itself that it is not wanted.
    if (!projectId || !threadId) return;
    startAgain();
    void forgetChat({ id: threadId, projectId });
  }

  /** Its turn is stopped too. */
  async function forgetChat({ id, projectId }: Pick<Thread, 'id' | 'projectId'>): Promise<void> {
    queryClient.setQueryData<Thread[]>(queryKeys.threads(projectId), (prev) =>
      prev?.filter((thread) => thread.id !== id),
    );
    // Without it, a chat without an answer stays in the list, which does no harm.
    await getReadyRpcClient()
      .deleteThread(id)
      .catch(() => undefined);
  }

  /** Opens the project as it is. What the tutor has not said yet is not waited for. */
  async function skip(): Promise<void> {
    const { projectId, threadId } = useNewProject.getState();
    const threads = projectId
      ? queryClient.getQueryData<Thread[]>(queryKeys.threads(projectId))
      : undefined;
    const thread = threads?.find(({ id }) => id === threadId);
    if (!thread) return open();
    const { messages } = queryClient.getQueryData<ThreadDetailResult>(
      queryKeys.threadDetail(thread.id),
    ) ?? { messages: [] };
    const hasReplied = messages.some(({ role }) => role === 'assistant');
    if (hasReplied) void workbenchStore.getState().cancelTurn(thread.id);
    else {
      useNewProject.getState().setThread(null);
      void forgetChat(thread);
    }
    return open(hasReplied ? thread.id : undefined);
  }

  /** Gives it up: nothing of it is kept, and the learner is back where they were. */
  async function cancel(): Promise<void> {
    const { projectId, startedFrom, opening, setOpening, reset } = useNewProject.getState();
    if (opening) return;
    if (projectId) {
      setOpening(true);
      try {
        await deleteProject.mutateAsync(projectId);
      } catch (err) {
        setOpening(false);
        setGlobalError(err instanceof Error ? err.message : String(err));
        return;
      }
      // Only now: when it could not be deleted, its files are still wanted.
      forgetFiles(projectId);
      forgetDraftAi(projectId);
    }
    reset();
    if (startedFrom) await navigate({ to: '/', search: { projectId: startedFrom } });
  }

  return { make, open, accept, startSetup, stopReading, reviewSetup, skip, cancel };
}
