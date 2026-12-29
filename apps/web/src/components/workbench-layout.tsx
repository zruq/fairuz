import type { Resource } from '@fairuz/contracts';
import { isFullPage } from '../lib/workbench-search.ts';
import { Trans } from '@lingui/react/macro';
import { useQueryClient } from '@tanstack/react-query';
import { Outlet, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  useMarkProjectOpenedMutation,
  usePageLabelsSync,
  useProjectsData,
  useThreadsData,
} from '../state/use-workbench-data.ts';
import type { Incoming } from '../lib/incoming-files.ts';
import { letterOf } from '../lib/shortcuts.ts';
import { useShownPath } from '../lib/shown-location.ts';
import { chatDisplayTitle } from '../lib/side-chat.ts';
import { endSetup } from '../state/end-setup.ts';
import { chatToOpen } from '../state/load-project.ts';
import { takeNotAdded, useFollowingFiles } from '../state/following-files.ts';
import { useNewProject } from '../state/new-project.ts';
import { useWaitingFiles } from '../state/opened-files.ts';
import { TurnedOffLine } from '../plugins/added/turned-off.tsx';
import { WordsActions } from '../plugins/words-actions.tsx';
import { useAddFiles } from '../state/use-add-files.ts';
import { useWorkbenchStore } from '../state/workbench-store.ts';
import { AddFilesDialog } from './add-files/add-files-dialog.tsx';
import { ApprovalDialog } from './approval-dialog.tsx';
import { CenterStage } from './center-stage.tsx';
import { StartsAgain } from './contained.tsx';
import { ProjectSidebar } from './project-sidebar.tsx';
import { ProjectsHome } from './projects/projects-home.tsx';
import { ChatQueues } from './chat/chat-queues.tsx';
import { CrashBar } from './report/crash-bar.tsx';
import { TutorPane } from './tutor-pane.tsx';
import { WorkbenchDialogsProvider } from './workbench-dialogs-context.tsx';
import { useRestoring } from '../state/backup.ts';
import { useLayoutPreferences } from '../state/layout-preferences.ts';
import {
  useChatPlacement,
  useTabActions,
  useTabsUrlSync,
  useTutorOpenRequests,
  threadIdOf,
} from '../state/use-workbench-tabs.ts';
import { chatInFront, DRAFT_CHAT_ID, getProjectTabs } from '../state/workbench-tabs.ts';
import { useShowsOnboarding } from '../state/use-shows-onboarding.ts';
import { Onboarding } from './onboarding/onboarding.tsx';
import { PaneResizeHandle } from './pane-resize-handle.tsx';
import { WorkbenchHeader } from './workbench-header.tsx';
import { Button } from './ui/button.tsx';

export function WorkbenchLayout() {
  const [addFilesOpen, setAddFilesOpen] = useState(false);
  const lastMarkedProjectRef = useRef<string | null>(null);

  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const pathname = useShownPath();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const threadId = useSearch({ from: '__root__', select: (s) => s.threadId });
  const draftThread = useSearch({ from: '__root__', select: (s) => s.draftThread });

  const connection = useWorkbenchStore((s) => s.connection);
  const rpcReady = useWorkbenchStore(
    (s) => s.rpcClient !== null && s.connection.status === 'connected',
  );
  const globalError = useWorkbenchStore((s) => s.globalError);
  const dismissGlobalError = useWorkbenchStore((s) => s.dismissGlobalError);
  const pendingPermission = useWorkbenchStore((s) => s.pendingPermissions[0] ?? null);
  const decidingPermission = useWorkbenchStore((s) => s.decidingPermission);
  const connectOnce = useWorkbenchStore((s) => s.connectOnce);
  const retryConnect = useWorkbenchStore((s) => s.retryConnect);
  const setCurrentChat = useWorkbenchStore((s) => s.setCurrentChat);
  const respondPermission = useWorkbenchStore((s) => s.respondPermission);

  const { projects, isReady: projectsReady } = useProjectsData();
  const { threads, isReady: threadsReady } = useThreadsData(projectId);

  const addFiles = useAddFiles(projectId);
  const tabActions = useTabActions();
  const markProjectOpened = useMarkProjectOpenedMutation();

  // Singleton RPC client connects ONCE and is never torn down when connection.status changes.
  useEffect(() => {
    void connectOnce(queryClient);
  }, [connectOnce, queryClient]);

  // What is sent "to the chat" goes to the one in use, and provider events without a thread fall back
  // to it. Before the next click, which can be the one that sends something there.
  const chatPlacement = useChatPlacement();
  const threadInUse = threadIdOf(chatPlacement.inUse) ?? null;
  useLayoutEffect(() => {
    setCurrentChat(projectId ?? null, threadInUse);
  }, [projectId, threadInUse, setCurrentChat]);

  // Clear invalid projectId if it no longer exists (do NOT auto-select projects[0]; show ProjectsHome).
  useEffect(() => {
    if (!projectsReady || !projectId) return;
    if (!projects.some((p) => p.id === projectId)) {
      void navigate({
        to: '/',
        search: () => ({
          projectId: undefined,
          resourceId: undefined,
          threadId: undefined,
          draftThread: false,
          artifactId: undefined,
          itemId: undefined,
          page: 1,
        }),
        replace: true,
      });
    }
  }, [projectsReady, projects, projectId, navigate]);

  // Record lastOpenedAt once each time a valid project is opened.
  useEffect(() => {
    if (!rpcReady || !projectsReady || !projectId) {
      if (!projectId) lastMarkedProjectRef.current = null;
      return;
    }
    if (!projects.some((p) => p.id === projectId)) return;
    if (lastMarkedProjectRef.current === projectId) return;
    lastMarkedProjectRef.current = projectId;
    markProjectOpened.mutate(projectId);
  }, [rpcReady, projectsReady, projectId, projects, markProjectOpened]);

  usePageLabelsSync(projectId);

  // Open tabs follow the URL, and the URL the focused tab.
  useTabsUrlSync();
  useTutorOpenRequests();

  // Startup / project switch reconciliation for threadId using replace history. (Which PDF is
  // open is the tabs' business.)
  useEffect(() => {
    if (!projectId) return;

    let nextThreadId = threadId;
    let nextDraftThread = draftThread;
    let changed = false;

    if (threadsReady) {
      const validThread = threadId !== undefined && threads.some((t) => t.id === threadId);
      if (draftThread && validThread) {
        nextDraftThread = false;
        changed = true;
      } else if (draftThread && threadId === undefined) {
        // Keep URL-backed draft chat intact across reloads and navigation.
      } else {
        // The one of the panel or in front when the window opens, else the last one.
        const tabs = getProjectTabs(projectId);
        const front = tabs ? chatInFront(tabs)?.tab.id : undefined;
        const desiredThreadId = chatToOpen(projectId, threads, threadId);
        if (front === DRAFT_CHAT_ID && desiredThreadId === undefined) {
          nextThreadId = undefined;
          nextDraftThread = true;
          changed = true;
        } else if (desiredThreadId !== threadId) {
          nextThreadId = desiredThreadId;
          changed = true;
        }
      }
    }

    if (changed) {
      void navigate({
        to: '.',
        search: (prev) => ({
          ...prev,
          threadId: nextThreadId,
          draftThread: nextDraftThread,
        }),
        // Settings can be open, whose page is in the hash, and the way back out of it in the state.
        hash: true,
        state: true,
        replace: true,
      });
    }
  }, [projectId, threadId, draftThread, threadsReady, threads, navigate]);

  // A new project that was opened by hand halfway is one like any other.
  useEffect(() => {
    const { projectId: made, opening } = useNewProject.getState();
    if (projectId && projectId === made && !opening) endSetup(queryClient);
  }, [projectId, queryClient]);

  // What did not make it into a new project is in this window, saying why.
  const notAdded = useFollowingFiles(({ following, notAdded: left }) =>
    // The others are still coming in, and could go the same way.
    projectId && !(projectId in following) ? left[projectId] : undefined,
  );
  /** What asked for a file, and has its own use for it. */
  const askedForFile = useRef<((first: Resource) => void) | null>(null);
  const takeBack = addFiles.takeBack;
  useEffect(() => {
    if (!notAdded || !projectId || addFilesOpen) return;
    takeNotAdded(projectId);
    takeBack(notAdded);
    askedForFile.current = null;
    setAddFilesOpen(true);
  }, [notAdded, projectId, addFilesOpen, takeBack]);

  const takeFiles = addFiles.take;
  // A backup is not for the project: its own window takes over, when nothing else came with it.
  const isRestoring = useRestoring((s) => s.offered !== null);
  const hasNothingElse =
    !addFiles.reading &&
    addFiles.items.length + addFiles.skipped.length + addFiles.unopened.length === 0;
  if (isRestoring && addFilesOpen && hasNothingElse) setAddFilesOpen(false);
  const dialogsContextValue = useMemo(
    () => ({
      openAddFiles: (incoming?: Promise<Incoming>, onAdded?: (first: Resource) => void) => {
        askedForFile.current = onAdded ?? null;
        setAddFilesOpen(true);
        if (incoming) void takeFiles(incoming);
      },
    }),
    [takeFiles],
  );

  const sidebarOpen = useLayoutPreferences((s) => s.sidebarOpen);
  const tutorWidth = useLayoutPreferences((s) => s.tutorWidth);
  const setTutorWidth = useLayoutPreferences((s) => s.setTutorWidth);
  const tutorPaneRef = useRef<HTMLDivElement | null>(null);
  const [draggingWidth, setDraggingWidth] = useState<number | null>(null);
  const shownTutorWidth = draggingWidth ?? tutorWidth;
  // Without the panel, its chat is in a tab and has the whole width.
  const hasSideChat = chatPlacement.hasPanel;

  // Columns after the sidebar. A chosen chat width is a ceiling, so when the window narrows the
  // tabs keep 20rem and the chat gives way down to 18rem. In the smallest window with a large
  // interface there is not room for both, and the tabs give way as well.
  const tabsAtLeast = `min(20rem, 100vw - ${sidebarOpen ? 30 : 18}rem)`;
  const mainColumns = !hasSideChat
    ? 'minmax(0,1fr)'
    : shownTutorWidth === null
      ? 'minmax(0,1fr) clamp(18rem,28vw,25rem)'
      : `minmax(${tabsAtLeast},1fr) minmax(18rem,${shownTutorWidth}px)`;

  // Ctrl/Cmd+Shift+F moves the chat in use into a tab and back.
  const toggleChatTab = chatPlacement.toggle;
  useEffect(() => {
    if (!projectId || isFullPage(pathname)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && letterOf(e) === 'f') {
        e.preventDefault();
        toggleChatTab();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [projectId, pathname, toggleChatTab]);

  /** Settings and the pages of plugins take the whole window. */
  const fullPage = isFullPage(pathname);
  const permissionChat = threads.find((t) => t.id === pendingPermission?.threadId);
  const showProjectsHome = !fullPage && !projectId;
  const showsOnboarding = useShowsOnboarding();
  const isStarting = useWaitingFiles((s) => s.isStarting);

  return (
    <WorkbenchDialogsProvider value={dialogsContextValue}>
      <div className="flex h-screen flex-col bg-stone-100 text-stone-900">
        <WorkbenchHeader />
        <ChatQueues />

        {connection.status === 'error' ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-1.5 text-sm text-red-900 fairuz-on-red"
          >
            <div className="min-w-0">
              <ConnectionErrorMessage reason={connection.reason.replace(/\.$/, '')} />
            </div>
            <Button onClick={() => void retryConnect(queryClient)}>
              <Trans>Retry</Trans>
            </Button>
          </div>
        ) : null}

        {globalError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-1.5 text-sm text-red-800 fairuz-on-red"
          >
            <span className="min-w-0 truncate">{globalError}</span>
            <Button variant="ghost" onClick={dismissGlobalError}>
              <Trans>Dismiss</Trans>
            </Button>
          </div>
        ) : null}

        <TurnedOffLine />

        <StartsAgain resetKey={`${pathname} ${projectId}`}>
          {fullPage ? (
            <div className="min-h-0 flex-1">
              <Outlet />
            </div>
          ) : showProjectsHome ? (
            isStarting ? null : showsOnboarding ? (
              <main className="min-h-0 flex-1 overflow-y-auto">
                <Onboarding />
              </main>
            ) : (
              <div className="min-h-0 flex-1">
                <ProjectsHome />
              </div>
            )
          ) : (
            /* Adaptive 3-Pane Workbench */
            <div
              className={`grid min-h-0 flex-1 ${sidebarOpen ? '' : 'ps-2'}`}
              style={{
                gridTemplateColumns: sidebarOpen
                  ? `clamp(13.5rem,18.5vw,16.5rem) ${mainColumns}`
                  : mainColumns,
              }}
            >
              {sidebarOpen ? <ProjectSidebar /> : null}
              <CenterStage />
              {hasSideChat ? (
                <div ref={tutorPaneRef} className="relative grid min-h-0 min-w-0 grid-cols-1">
                  <PaneResizeHandle
                    paneRef={tutorPaneRef}
                    onDrag={setDraggingWidth}
                    onCommit={(width) => {
                      setDraggingWidth(null);
                      setTutorWidth(width);
                    }}
                    onReset={() => {
                      setDraggingWidth(null);
                      setTutorWidth(null);
                    }}
                  />
                  <TutorPane threadId={threadIdOf(chatPlacement.inPanel)} />
                </div>
              ) : null}
            </div>
          )}
        </StartsAgain>

        <AddFilesDialog
          open={addFilesOpen}
          onOpenChange={(open) => {
            if (!open) askedForFile.current = null;
            setAddFilesOpen(open);
          }}
          files={addFiles}
          onAdded={(first) => {
            const asked = askedForFile.current;
            askedForFile.current = null;
            if (asked) asked(first);
            else tabActions.open({ kind: 'pdf', id: first.id }, { keep: true, page: 1 });
          }}
        />

        {/* Where Fairuz starts. In a project it would cover the message box. */}
        {showProjectsHome ? <CrashBar /> : null}

        <WordsActions projectId={fullPage ? undefined : projectId} />

        <ApprovalDialog
          request={pendingPermission?.request ?? null}
          chatTitle={permissionChat ? chatDisplayTitle(permissionChat) : undefined}
          submitting={decidingPermission}
          onDecide={(decision, optionId) => void respondPermission(decision, optionId)}
        />
      </div>
    </WorkbenchDialogsProvider>
  );
}

function ConnectionErrorMessage({ reason }: { reason: string }) {
  return (
    <Trans comment="reason explains why the connection failed (it may be in English)">
      <strong>Can’t reach Fairuz’s local server.</strong> {reason}. Your data is safe; reconnect
      before making changes.
    </Trans>
  );
}
