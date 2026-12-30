import {
  type AppSettings,
  type ActiveViewContext,
  ActiveViewContextSchema,
  type AiChoice,
  AiChoiceSchema,
  type BackupState,
  type Drawing,
  type CaptureKind,
  type Crop,
  type HealthPingResult,
  type Artifact,
  type PermissionRequest,
  type WorkRef,
  WorkRefSchema,
  type Project,
  type ProviderEvent,
  type Resource,
  type RpcServerEvent,
  type RuntimeBootstrap,
  type Thread,
  type ThreadDetailResult,
  type NotePage,
  type OfficeState,
  PLUGIN_REPORTS_PER_MESSAGE,
  type PluginReport,
  PluginReportSchema,
  type ProviderSetupState,
  type QuizRef,
  DrawingSchema,
  quizAttachment,
  QuizRefSchema,
  type Spot,
  type GuidedReading,
} from '@fairuz/contracts';
import { noop, type QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { FairuzDesktopBridge } from '../global.d.ts';
import { mergeRewoundThreadDetail } from '../lib/chat-restart.ts';
import { attachmentKey, type TextItem } from '../lib/composer-attachments.ts';
import { FairuzRpcClient } from '../lib/rpc-client.ts';
import { type ThreadError, threadErrorFromNotice } from '../lib/server-messages.ts';
import { cacheGuidedReading } from './guided-readings.ts';
import { cacheWorkPlace } from './work-places.ts';
import { receiveInk } from './ink-cache.ts';
import { queryKeys } from './query-keys.ts';
import { providerModelsQueryOptions } from './query-options.ts';
import { endMessageEdit } from './message-edits.ts';
import { projectEnded } from './ends-with-project.ts';
import { endMistakeDraftsIn } from './mistake-drafts.ts';
import { clearChatQuestionDrafts } from './question-drafts.ts';
import { useNewProject } from './new-project.ts';
import { noteDeleted } from './note-saving.ts';
import { showReaction } from './reactions.ts';
import { useRecentlyOpened } from './recently-opened.ts';
import { type TabRef, useWorkbenchTabs } from './workbench-tabs.ts';
import { msg } from '@lingui/core/macro';
import { i18n } from '../i18n/i18n.ts';

export type ConnectionState =
  | { status: 'connecting' }
  | { status: 'connected'; health: HealthPingResult; bootstrap: RuntimeBootstrap }
  | { status: 'error'; reason: string };

export interface ActivePdfSelection {
  resourceId: string;
  pageNum: number;
  captureKind: CaptureKind;
  spot: Spot;
  extractedText: string;
  /** Its text alone would lose something. */
  needsPicture: boolean;
}

export interface StreamingToolEvent {
  id: string;
  kind: 'tool.call' | 'tool.result' | 'permission.resolved';
  label: string;
  detail: string;
  /** Tool name as the provider reported it (may be MCP-prefixed). Results inherit their call's. */
  toolName?: string;
  input?: unknown;
  isError?: boolean;
  /** How much the tutor had written by then, in letters. */
  textBefore?: number;
  /** For permission events: whether the learner approved. */
  approved?: boolean;
  /** For permission events: whether the decision came from policy or the user. */
  source?: 'policy' | 'user';
}

export interface StreamingTurnState {
  threadId: string;
  turnId: string;
  text: string;
  toolEvents: StreamingToolEvent[];
  /** The tool whose input the model writes now, before it calls it. */
  writing?: string;
}

/** Stands in for a thread id while a project's new chat has no messages yet. */
export const newChatKey = (projectId: string | null | undefined) =>
  projectId ? `draft/${projectId}` : 'draft';

/** A permission prompt waiting for the learner, with the chat whose turn asked for it. */
export interface QueuedPermission {
  request: PermissionRequest;
  threadId: string | null;
}

/** The chat that is open, or a new one, which comes up for it. */
export type WhichChat = 'open' | 'new';

/** What can go in the message box of a chat, for the learner to write about. */
export type ForChat =
  /** Something of the project by its name, or words of a note: only a link in the text. */
  | ({ kind: 'item' } & TextItem)
  /** It takes the place of another quiz, as a message is about one at most. */
  | { kind: 'quiz'; quiz: AttachedQuiz }
  | { kind: 'report'; report: PluginReport }
  | { kind: 'drawing'; drawing: Drawing };

/** What the search palette asks of a new chat, waiting for that chat to be on screen. */
export type NewChatRequest = { projectId: string } & (
  | { kind: 'ask'; question: string }
  | {
      kind: 'study_aid';
      skillId: string;
      message: string;
      /** The chat that was made for a passage, which waits in its message box. */
      threadId?: string;
    }
);

/** Something the learner asked the tutor to open, waiting for the tabs to show it. */
export type OpenRequest = Omit<Extract<RpcServerEvent, { kind: 'item.open_requested' }>, 'kind'>;

export type RpcClientLike = Pick<
  FairuzRpcClient,
  | 'connect'
  | 'expectNewServer'
  | 'ping'
  | 'activity'
  | 'cancelTurn'
  | 'respondPermission'
  | 'providerSetupStatus'
  | 'installProvider'
  | 'signInProvider'
  | 'signOutProvider'
  | 'uninstallProvider'
  | 'uninstallProviders'
  | 'submitProviderSignInCode'
  | 'cancelProviderSetup'
  | 'officeState'
  | 'backupState'
  | 'saveBackup'
  | 'lookAtBackup'
  | 'restoreBackup'
  | 'goBackToSetAside'
  | 'deleteSetAside'
  | 'stopBackup'
  | 'setUpOffice'
  | 'stopOfficeSetup'
  | 'removeOffice'
  | 'close'
  | 'listProjects'
  | 'createProject'
  | 'updateProject'
  | 'getProject'
  | 'startProjectSetup'
  | 'reviewProjectSetup'
  | 'acceptProjectSetup'
  | 'getProjectContents'
  | 'deleteProject'
  | 'renameResource'
  | 'setAboutFile'
  | 'getResourceContents'
  | 'deleteResource'
  | 'markProjectOpened'
  | 'listResources'
  | 'importResource'
  | 'resourcesSameAs'
  | 'importImages'
  | 'importWebPage'
  | 'uploadFile'
  | 'discardUploads'
  | 'eraseUnusedDrawings'
  | 'recordResourceView'
  | 'recordReading'
  | 'getPageLabels'
  | 'getReadPages'
  | 'getReadPageWords'
  | 'getReadingText'
  | 'fetchReadingPart'
  | 'findInText'
  | 'findPassage'
  | 'checkPassages'
  | 'getPageTexts'
  | 'getNoteTexts'
  | 'getOpenedPages'
  | 'getTopicRecords'
  | 'findSearchMatches'
  | 'searchProject'
  | 'searchPdfPages'
  | 'listRecentItems'
  | 'getResourceManifest'
  | 'fetchResourcePdf'
  | 'listCrops'
  | 'getHighlightSentences'
  | 'getProjectOverview'
  | 'createCrop'
  | 'attachCropToThread'
  | 'detachCropFromThread'
  | 'setCropPicture'
  | 'deleteCrop'
  | 'listPluginItems'
  | 'createPluginItem'
  | 'createPluginItemInNote'
  | 'claimPluginItemInNote'
  | 'copyPluginItem'
  | 'getPluginItem'
  | 'showPage'
  | 'tryPage'
  | 'stopTryingPage'
  | 'updatePluginItem'
  | 'setTutorChange'
  | 'discardPluginItem'
  | 'askTutor'
  | 'stopAskingTutor'
  | 'deletePluginItem'
  | 'listMarginNotes'
  | 'servePluginTools'
  | 'listItemsOfPlugin'
  | 'getOwnData'
  | 'saveOwnData'
  | 'listPlugins'
  | 'listTakenQuizzes'
  | 'countQuizzes'
  | 'startPlugins'
  | 'allowPluginChanges'
  | 'pluginsClosed'
  | 'pluginFailed'
  | 'turnOnPlugin'
  | 'turnOffPlugin'
  | 'pluginsTold'
  | 'openPluginFile'
  | 'addPlugin'
  | 'removePlugin'
  | 'savePluginAsFile'
  | 'savePluginTool'
  | 'finishPluginTool'
  | 'changeMarks'
  | 'listInk'
  | 'changeInk'
  | 'listTutorDrawings'
  | 'changeTutorDrawings'
  | 'listNotePages'
  | 'createNotePage'
  | 'getNotePage'
  | 'updateNotePage'
  | 'deleteNotePage'
  | 'ensureNotePageForCrop'
  | 'detachNotePage'
  | 'listNoteAdditions'
  | 'listNotesBefore'
  | 'getNoteBefore'
  | 'settleNoteChanges'
  | 'applyNoteAdditions'
  | 'listThreads'
  | 'createThread'
  | 'getThread'
  | 'updateThread'
  | 'deleteThread'
  | 'sendMessage'
  | 'remember'
  | 'retryTurn'
  | 'editMessage'
  | 'regenerateReply'
  | 'listArtifacts'
  | 'getArtifact'
  | 'saveArtifact'
  | 'updateArtifact'
  | 'keepDaysFree'
  | 'listFreeDays'
  | 'openWork'
  | 'greetWork'
  | 'listWorkPlaces'
  | 'finishWork'
  | 'recordWorkTime'
  | 'renewParts'
  | 'handInWork'
  | 'listGuidedReadings'
  | 'goInReading'
  | 'greetGuidedReading'
  | 'deleteArtifact'
  | 'getCurrentQuizRun'
  | 'startQuizRun'
  | 'saveQuizAnswers'
  | 'getAnswerSketch'
  | 'saveAnswerSketch'
  | 'sketchPictured'
  | 'submitQuizRun'
  | 'regradeQuizAnswer'
  | 'checkQuizAnswer'
  | 'listTopics'
  | 'mergeTopics'
  | 'separateTopic'
  | 'listMistakes'
  | 'updateMistake'
  | 'checkMistakeWords'
  | 'recallMistake'
  | 'saveDrawing'
  | 'getProfile'
  | 'updateProfile'
  | 'listSkills'
  | 'exportProjectMarkdown'
  | 'listProviders'
  | 'listProviderModels'
  | 'getSettings'
  | 'updateSettings'
>;

export interface WorkbenchStoreDependencies {
  createClient?: (onEvent: (event: RpcServerEvent) => void) => RpcClientLike;
  getDesktopBridge?: () => Pick<FairuzDesktopBridge, 'getBootstrap'> | undefined;
}

// Shared per-artifact in-flight tracker so WS `artifact.saved` echoes from earlier edits in a
// rapid burst never revert newer optimistic edits in TanStack Query cache.
const inFlightArtifactUpdates = new Map<string, number>();

export function incrementInFlightArtifactUpdate(artifactId: string): void {
  inFlightArtifactUpdates.set(artifactId, (inFlightArtifactUpdates.get(artifactId) ?? 0) + 1);
}

export function decrementInFlightArtifactUpdate(artifactId: string): number {
  const next = Math.max(0, (inFlightArtifactUpdates.get(artifactId) ?? 0) - 1);
  if (next === 0) {
    inFlightArtifactUpdates.delete(artifactId);
  } else {
    inFlightArtifactUpdates.set(artifactId, next);
  }
  return next;
}

export function hasPendingArtifactUpdate(artifactId: string): boolean {
  return (inFlightArtifactUpdates.get(artifactId) ?? 0) > 0;
}

export interface WorkbenchState {
  // Singleton RPC client lifecycle & connection state
  rpcClient: RpcClientLike | null;
  connectAttempted: boolean;
  /** Everything is about to be replaced by a backup. The page starts anew with that. */
  isLeaving: boolean;
  connection: ConnectionState;

  // Live streaming, turn, error & permission state. Several chats can run turns at once, so
  // turns and sends are kept per chat (thread id, or `newChatKey` before the first message).
  streamingTurns: Record<string, StreamingTurnState>;
  sendingChats: Record<string, true>;
  /** Chats whose last message waited for its turn, and went out by itself. */
  sentAfterWait: Record<string, true>;
  /** Chats this window has sent to: only it shows what the tutor opens for them. */
  askedHere: Record<string, true>;
  openRequests: OpenRequest[];
  globalError: string | null;
  threadErrors: Record<string, ThreadError>;
  pendingCaptureIdsByThread: Record<string, string[]>;
  /** Permission prompts in the order they came; the dialog shows the first. */
  pendingPermissions: QueuedPermission[];
  decidingPermission: boolean;
  /** The current chat (the URL's); text and pictures sent "to the chat" go to it. */
  lastActiveThreadId: string | null;
  /** The open project, whose new chat is the current one when there is no thread. */
  lastActiveProjectId: string | null;

  // Composer & right-pane UI selections
  /** Text to put in a chat's composer (a suggestion, a palette question). */
  composerDraft: { chatKey: string; text: string } | null;
  /** The chat whose message box takes the keyboard once it is there. */
  composerFocus: string | null;
  newChatRequest: NewChatRequest | null;
  /** What goes in each chat's text and is nowhere else, until its message box is there and takes it. */
  composerItems: Record<string, readonly TextItem[]>;
  /** Images and drawings waiting in each chat's composer for its next message. */
  composerDrawings: Record<string, Drawing[]>;
  /** Text not sent yet. */
  composerTexts: Record<string, string>;
  /** What was picked to answer in a new chat, by `newChatKey`. One that has begun has it itself. */
  composerAis: Record<string, AiChoice>;
  /** The quiz result each chat's next message is about. */
  composerQuizzes: Record<string, AttachedQuiz>;
  /** What plugins said for each chat's next message. */
  composerReports: Record<string, readonly PluginReport[]>;
  /** What plugins say is on screen in their open items, by item. */
  itemsOnScreen: Readonly<Record<string, ItemOnScreen>>;
  /** Attachments (by `attachmentKey`) taken out of a chat's unsent text, which undo can bring back. */
  removedAttachments: Record<string, readonly string[]>;
  /** Passages taken out of each chat's unsent text since the app started, to put back. */
  takenOutCaptures: Record<string, readonly Crop[]>;
  /** Messages written while the tutor was replying, per chat, sent one by one after it. */
  queuedMessages: Record<string, QueuedMessage[]>;
  activePdfSelection: ActivePdfSelection | null;

  // Actions: connection & WS event handling
  connectOnce: (queryClient: QueryClient) => Promise<void>;
  retryConnect: (queryClient: QueryClient) => Promise<void>;
  disconnect: () => void;
  handleServerEvent: (event: RpcServerEvent, queryClient: QueryClient) => void;
  setCurrentChat: (projectId: string | null, threadId: string | null) => void;
  setLastActiveThreadId: (threadId: string | null) => void;

  // Actions: live turn / error / pending-capture / permission state
  /** `hasWaited`: it goes out by itself, after it waited for its turn. */
  setSendingChat: (chatKey: string, sending: boolean, hasWaited?: boolean) => void;
  /** Call before sending or re-running a message in this chat. */
  markAskedHere: (threadId: string) => void;
  /** Takes the items waiting to be opened. */
  takeOpenRequests: () => OpenRequest[];
  setGlobalError: (message: string | null) => void;
  dismissGlobalError: () => void;
  setThreadError: (threadId: string, error: ThreadError) => void;
  dismissThreadError: (threadId: string) => void;
  queuePendingCapture: (threadId: string, cropId: string) => void;
  unqueuePendingCapture: (threadId: string, cropId: string) => void;
  /** Drops all ephemeral client state for a deleted thread. */
  clearThreadState: (threadId: string) => void;
  /** Stops the turn running in this chat, if any. */
  cancelTurn: (threadId: string) => Promise<void>;
  respondPermission: (decision: 'allow_once' | 'deny', optionId?: string) => Promise<void>;

  // Actions: composer & right-pane UI selections. `chatKey` defaults to the current chat.
  setComposerDraft: (text: string | null, chatKey?: string) => void;
  focusComposer: (chatKey: string | null) => void;
  /** Puts something in a message box, which takes the keyboard. Nothing is sent. */
  putInBox: (chatKey: string, what: ForChat) => void;
  /** Hands over what goes in the text of a chat, once. */
  takeComposerItems: (chatKey: string) => readonly TextItem[];
  /** A chat has begun with what waited in the new one: all that was not sent goes there. */
  moveUnsent: (fromKey: string, threadId: string) => void;
  setComposerQuiz: (chatKey: string, quiz: AttachedQuiz | null) => void;
  /** What happened in an item takes the place of what happened in it before. */
  addComposerReport: (report: PluginReport, chatKey?: string) => void;
  setComposerReports: (chatKey: string, reports: readonly PluginReport[]) => void;
  /** Takes out news as it goes to the tutor, whichever chat it waited in, and returns it. */
  takeNews: (told: readonly Pick<PluginReport, 'id'>[]) => PluginReport[];
  /** What could not be sent waits again, unless something newer happened in its item since. */
  giveBackReports: (chatKey: string, reports: readonly PluginReport[]) => void;
  /** What happened there is not so any more: nothing is told about it, also not in a queue. */
  forgetNews: (of: Pick<PluginReport, 'pluginId' | 'itemId'>) => void;
  setItemOnScreen: (itemId: string, shown: ItemOnScreen | null) => void;
  setComposerText: (chatKey: string, text: string) => void;
  setComposerAi: (chatKey: string, ai: AiChoice | null) => void;
  setRemovedAttachments: (chatKey: string, keys: readonly string[]) => void;
  setTakenOutCaptures: (chatKey: string, crops: readonly Crop[]) => void;
  requestNewChat: (request: NewChatRequest) => void;
  /** Takes the request if it is of this kind and for this project, so only one chat answers it. */
  takeNewChatRequest: <K extends NewChatRequest['kind']>(
    kind: K,
    projectId: string,
  ) => Extract<NewChatRequest, { kind: K }> | null;
  addComposerDrawing: (drawing: Drawing, chatKey?: string) => void;
  setComposerDrawings: (chatKey: string, drawings: Drawing[]) => void;
  setQueuedMessages: (threadId: string, messages: QueuedMessage[]) => void;
  setActivePdfSelection: (selection: ActivePdfSelection | null) => void;
}

const defaultCreateClient = (onEvent: (event: RpcServerEvent) => void): RpcClientLike =>
  new FairuzRpcClient({ onEvent });

const defaultGetDesktopBridge = (): FairuzDesktopBridge | undefined =>
  typeof window !== 'undefined' ? window.fairuz : undefined;

export function createWorkbenchStore(deps: WorkbenchStoreDependencies = {}) {
  const createClient = deps.createClient ?? defaultCreateClient;
  const getDesktopBridge = deps.getDesktopBridge ?? defaultGetDesktopBridge;

  return createStore<WorkbenchState>()((set, get) => ({
    rpcClient: null,
    connectAttempted: false,
    isLeaving: false,
    connection: { status: 'connecting' },

    streamingTurns: {},
    sendingChats: {},
    sentAfterWait: {},
    askedHere: {},
    openRequests: [],
    globalError: null,
    threadErrors: {},
    pendingCaptureIdsByThread: {},
    pendingPermissions: [],
    decidingPermission: false,
    lastActiveThreadId: null,
    lastActiveProjectId: null,

    composerDraft: null,
    composerFocus: null,
    composerItems: {},
    newChatRequest: null,
    ...readUnsent(),
    itemsOnScreen: {},
    removedAttachments: readRemoved(),
    takenOutCaptures: {},
    activePdfSelection: null,

    connectOnce: async (queryClient) => {
      if (get().connectAttempted) {
        return;
      }
      set({ connectAttempted: true, connection: { status: 'connecting' } });

      const bridge = getDesktopBridge();
      if (!bridge) {
        set({
          connection: {
            status: 'error',
            reason: i18n._(
              msg`Fairuz runs as a desktop app. Open it from the desktop app to continue.`,
            ),
          },
        });
        return;
      }

      const client = createClient((event) => {
        get().handleServerEvent(event, queryClient);
      });
      set({ rpcClient: client });

      try {
        const bootstrap = await bridge.getBootstrap();
        await client.connect(bootstrap);
        const health = await client.ping();
        // Guard in case disconnect() was explicitly called while connecting
        if (get().rpcClient !== client) {
          client.close();
          return;
        }
        set({
          connection: { status: 'connected', health, bootstrap },
        });
      } catch (err: unknown) {
        client.close();
        if (get().rpcClient === client) {
          // Keep rpcClient null and surface an explicit error with Retry to prevent silent data loss.
          set({
            rpcClient: null,
            connection: {
              status: 'error',
              reason:
                err instanceof Error ? err.message : i18n._(msg`Unable to reach local server`),
            },
          });
        }
      }
    },

    retryConnect: async (queryClient) => {
      const existing = get().rpcClient;
      if (existing) {
        existing.close();
      }
      set({
        rpcClient: null,
        connectAttempted: false,
        isLeaving: false,
        connection: { status: 'connecting' },
      });
      await get().connectOnce(queryClient);
    },

    disconnect: () => {
      const client = get().rpcClient;
      if (client) {
        client.close();
      }
      set({
        rpcClient: null,
        connectAttempted: false,
        isLeaving: false,
        connection: { status: 'connecting' },
        streamingTurns: {},
        sendingChats: {},
        sentAfterWait: {},
        askedHere: {},
        openRequests: [],
        globalError: null,
        pendingPermissions: [],
        decidingPermission: false,
      });
    },

    markAskedHere: (threadId) => {
      set((state) => ({ askedHere: { ...state.askedHere, [threadId]: true } }));
    },

    takeOpenRequests: () => {
      const requests = get().openRequests;
      if (requests.length > 0) set({ openRequests: [] });
      return requests;
    },

    setCurrentChat: (projectId, threadId) =>
      set({ lastActiveProjectId: projectId, lastActiveThreadId: threadId }),
    setLastActiveThreadId: (threadId) => {
      if (get().lastActiveThreadId !== threadId) {
        set({ lastActiveThreadId: threadId });
      }
    },

    handleServerEvent: (event, queryClient) => {
      /** A note makes a highlight of a mark of the tutor's and of what was asked about. */
      const refreshNotedMark = ({ projectId, anchor }: NotePage) => {
        if (!anchor) return;
        const queryKey = queryKeys.crops(projectId, anchor.resourceId);
        const crops = queryClient.getQueryData<Crop[]>(queryKey);
        const crop = crops?.find(({ id }) => id === anchor.cropId);
        if (crop?.byTutor || crop?.onlyAsked) {
          void queryClient.invalidateQueries({ queryKey });
        }
      };
      if (event.kind === 'providers.changed') {
        const again = () => queryClient.invalidateQueries({ queryKey: queryKeys.providers });
        // The first look goes on when it is asked for again, and can have what was known before.
        const { state, promise } =
          queryClient.getQueryCache().find({ queryKey: queryKeys.providers }) ?? {};
        if (state?.fetchStatus === 'fetching' && !state.data) void promise?.then(again, again);
        else void again();
        return;
      }

      if (event.kind === 'provider.default_model_changed') {
        const models = providerModelsQueryOptions(event.providerId, true);
        void queryClient.invalidateQueries({ queryKey: models.queryKey });
        // Also when nothing on screen would ask by itself. The server has the list at hand.
        void queryClient.query(models).catch(noop);
        // The server may have saved the first one in Settings (`nameFirstModel`).
        const settings = queryClient.getQueryData<AppSettings>(queryKeys.settings);
        if (!settings?.preferredModels[event.providerId]) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.settings });
        }
        return;
      }

      if (event.kind === 'provider.setup_updated') {
        const { state } = event;
        queryClient.setQueryData<ProviderSetupState[]>(queryKeys.providerSetup, (prev) => [
          ...(prev ?? []).filter((s) => s.providerId !== state.providerId),
          state,
        ]);
        if (state.phase !== 'running' && state.phase !== 'idle') {
          // An install or sign-in finished: re-probe so the card shows the new status.
          void queryClient.invalidateQueries({ queryKey: queryKeys.providers });
          void queryClient.invalidateQueries({ queryKey: ['providerModels'] });
        }
        return;
      }

      if (event.kind === 'backup.updated') {
        queryClient.setQueryData<BackupState>(queryKeys.backup, event.state);
        // Another server is about to be there, with other data. Whatever goes out from here on, such as
        // a message that waited for its turn, was meant for this one.
        if (event.state.job?.kind === 'restore' && event.state.job.fraction === 1) {
          set({ isLeaving: true });
          get().rpcClient?.close();
        }
        return;
      }

      if (event.kind === 'office.updated') {
        queryClient.setQueryData<OfficeState>(queryKeys.office, event.state);
        return;
      }

      if (event.kind === 'freeDays.changed') {
        queryClient.setQueryData<string[]>(queryKeys.freeDays, event.freeDays);
        return;
      }

      if (event.kind === 'artifact.saved') {
        if (event.artifact.primitive === 'assessment') {
          // A sitting under way follows its quiz.
          void queryClient.invalidateQueries({
            queryKey: queryKeys.quizRun(event.projectId, event.artifact.id),
          });
        }
        if (event.artifact.primitive === 'mistake') {
          // What is known of an idea has its mistakes in it, by their names and what was said.
          void queryClient.invalidateQueries({ queryKey: queryKeys.topics(event.projectId) });
        }
        if (hasPendingArtifactUpdate(event.artifact.id)) {
          return;
        }
        // At once: the reply that made it comes right after, and has to know that it is a quiz, or it
        // shows for a moment what gives answers away.
        const { artifact } = event;
        queryClient.setQueryData<Artifact[]>(
          queryKeys.artifacts(event.projectId),
          (prev) => prev && [artifact, ...prev.filter(({ id }) => id !== artifact.id)],
        );
        void queryClient.invalidateQueries({ queryKey: queryKeys.artifacts(event.projectId) });
        queryClient.setQueryData(queryKeys.artifactDetail(artifact.id), artifact);
        return;
      }

      if (event.kind === 'project.updated') {
        const { project } = event;
        queryClient.setQueryData<Project[]>(queryKeys.projects, (prev) =>
          prev?.map((p) => (p.id === project.id ? project : p)),
        );
        return;
      }

      if (event.kind === 'project.deleted') {
        const { projectId } = event;
        // A window that shows it goes to the projects as soon as the list is without it.
        queryClient.setQueryData<Project[]>(queryKeys.projects, (prev) =>
          prev?.filter((p) => p.id !== projectId),
        );
        const threads = queryClient.getQueryData<Thread[]>(queryKeys.threads(projectId)) ?? [];
        for (const { id } of threads) get().clearThreadState(id);
        get().clearThreadState(newChatKey(projectId));
        endMistakeDraftsIn(projectId);
        projectEnded(projectId);
        useWorkbenchTabs.getState().forget(projectId);
        useRecentlyOpened.getState().forget(projectId);
        if (useNewProject.getState().projectId === projectId) useNewProject.getState().reset();
        return;
      }

      if (event.kind === 'resource.updated') {
        const { resource } = event;
        queryClient.setQueryData<Resource[]>(queryKeys.resources(resource.projectId), (prev) =>
          prev?.map((r) => (r.id === resource.id ? resource : r)),
        );
        // The projects screen names the file read last.
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
        void queryClient.invalidateQueries({ queryKey: ['search', resource.projectId] });
        void queryClient.invalidateQueries({ queryKey: queryKeys.recentItems(resource.projectId) });
        return;
      }

      if (event.kind === 'resource.deleted') {
        const { projectId, resourceId } = event;
        queryClient.setQueryData<Resource[]>(queryKeys.resources(projectId), (prev) =>
          prev?.filter((r) => r.id !== resourceId),
        );
        queryClient.setQueryData<GuidedReading[]>(queryKeys.guidedReadings(projectId), (prev) =>
          prev?.filter((reading) => reading.resourceId !== resourceId),
        );
        // Its highlights and their notes went along, and chats about it are now about nothing
        // in particular.
        for (const queryKey of [
          ['crops', projectId],
          queryKeys.notePages(projectId),
          queryKeys.threads(projectId),
          queryKeys.threadDetailAll,
          queryKeys.mistakes(projectId),
          ['search', projectId],
          queryKeys.recentItems(projectId),
          queryKeys.projects,
        ]) {
          void queryClient.invalidateQueries({ queryKey });
        }
        return;
      }

      if (event.kind === 'mistake.saved') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.mistakes(event.projectId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.topics(event.projectId) });
        // The projects screen counts them.
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
        return;
      }

      if (event.kind === 'skills.reloaded') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
        return;
      }

      if (event.kind === 'crop.saved') {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.crops(event.projectId, event.resourceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.crops(event.projectId, undefined),
        });
        if (event.threadId) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(event.threadId) });
        }
        return;
      }

      if (event.kind === 'pages.read') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.readPages(event.resourceId) });
        // A passage looked for on such a page may be there now.
        void queryClient.invalidateQueries({
          queryKey: queryKeys.passageSpotsOf(event.resourceId),
        });
        return;
      }

      if (event.kind === 'topics.changed') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.topics(event.projectId) });
        return;
      }

      if (event.kind === 'crops.changed') {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.crops(event.projectId, event.resourceId),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.crops(event.projectId, undefined),
        });
        return;
      }

      if (event.kind === 'marginNotes.changed') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.marginNotes(event.projectId) });
        return;
      }

      if (event.kind === 'ink.changed') {
        receiveInk(queryClient, event);
        return;
      }

      if (event.kind === 'tutorDrawings.changed') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tutorDrawings(event.resourceId) });
        return;
      }

      if (event.kind === 'work.quizTaken') {
        void import('../plugins/items/taken-quizzes.ts').then(({ countTakenQuizzes }) =>
          countTakenQuizzes(queryClient),
        );
        return;
      }

      if (event.kind === 'work.saved') {
        cacheWorkPlace(queryClient, event.place);
        return;
      }

      if (event.kind === 'guided.saved') {
        cacheGuidedReading(queryClient, event.reading);
        return;
      }

      if (event.kind === 'notePage.saved') {
        const { notePage } = event;
        refreshNotedMark(notePage);
        queryClient.setQueryData<NotePage[]>(queryKeys.notePages(event.projectId), (prev) =>
          prev?.some((n) => n.id === notePage.id)
            ? prev.map((n) => (n.id === notePage.id ? notePage : n))
            : prev
              ? [notePage, ...prev]
              : [notePage],
        );
        return;
      }

      if (event.kind === 'pluginItems.moved') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.pluginItems(event.projectId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.itemsOfPlugins });
        return;
      }

      if (event.kind === 'plugins.changed') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.addedPlugins });
        return;
      }

      if (event.kind === 'notePage.deleted') {
        noteDeleted(event.notePageId, event.cropId);
        queryClient.setQueryData<NotePage[]>(queryKeys.notePages(event.projectId), (prev) =>
          prev ? prev.filter((n) => n.id !== event.notePageId) : prev,
        );
        return;
      }

      if (event.kind === 'server.ready') {
        // Sent on every connection, also when it is one to a new server.
        get()
          .rpcClient?.servePluginTools()
          .catch(() => undefined);
        return;
      }

      if (event.kind === 'pluginTool.called' || event.kind === 'pluginTool.stopped') {
        void import('../plugins/tools/tool-calls.ts').then(({ handleToolEvent }) =>
          handleToolEvent(event, queryClient),
        );
        return;
      }

      if (event.kind === 'notePage.addition_added') {
        // The tutor may have created a new note page; an open note then appends the addition.
        const { notePage } = event;
        refreshNotedMark(notePage);
        queryClient.setQueryData<NotePage[]>(queryKeys.notePages(event.projectId), (prev) =>
          prev?.some((n) => n.id === notePage.id)
            ? prev.map((n) => (n.id === notePage.id ? notePage : n))
            : prev
              ? [...prev, notePage]
              : prev,
        );
        void queryClient.invalidateQueries({
          queryKey: queryKeys.notePageAdditions(notePage.id),
        });
        return;
      }

      if (event.kind === 'item.open_requested') {
        const { kind: _kind, ...request } = event;
        if (!get().askedHere[request.threadId]) return;
        set((state) => ({ openRequests: [...state.openRequests, request] }));
        return;
      }

      if (event.kind === 'tutor.reacted') {
        showReaction(event.threadId, event.turnId, event.reaction);
        return;
      }

      if (event.kind === 'attempt.saved') {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.quizRun(event.projectId, event.artifactId),
        });
        // A mistake's page says how the last quiz about it went.
        void queryClient.invalidateQueries({ queryKey: queryKeys.mistakes(event.projectId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.topics(event.projectId) });
        return;
      }

      if (event.kind === 'assessmentRun.updated') {
        // Another window may have started or submitted this quiz; an autosave from this one
        // only echoes what it already shows, so the refetch is cheap and harmless.
        void queryClient.invalidateQueries({
          queryKey: queryKeys.quizRun(event.projectId, event.artifactId),
        });
        return;
      }

      if (event.kind === 'thread.deleted') {
        queryClient.setQueryData<GuidedReading[]>(
          queryKeys.guidedReadings(event.projectId),
          (prev) => prev?.filter((reading) => reading.threadId !== event.threadId),
        );
        get().clearThreadState(event.threadId);
        queryClient.setQueryData<Thread[]>(queryKeys.threads(event.projectId), (prev) =>
          prev ? prev.filter((t) => t.id !== event.threadId) : prev,
        );
        queryClient.removeQueries({ queryKey: queryKeys.threadDetail(event.threadId) });
        // A quiz made in it has no chat to go back to.
        void queryClient.invalidateQueries({ queryKey: ['quizRun', event.projectId] });
        void queryClient.invalidateQueries({ queryKey: queryKeys.topics(event.projectId) });
        void queryClient.invalidateQueries({ queryKey: ['crops', event.projectId] });
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
        return;
      }

      if (event.kind === 'thread.updated') {
        // A retry, edit or regenerate rewrote this chat's history: show the rewound chat.
        queryClient.setQueryData<ThreadDetailResult>(
          queryKeys.threadDetail(event.threadId),
          (prev) => mergeRewoundThreadDetail(prev, event.detail),
        );
        const { thread } = event.detail;
        // Its name can be on what it is about.
        void queryClient.invalidateQueries({ queryKey: queryKeys.topics(thread.projectId) });
        const threads = queryClient.getQueryData<Thread[]>(queryKeys.threads(thread.projectId));
        if (threads?.some((t) => t.id === thread.id)) {
          queryClient.setQueryData<Thread[]>(
            queryKeys.threads(thread.projectId),
            threads.map((t) => (t.id === thread.id ? thread : t)),
          );
        } else {
          // One the server began by itself. It can be opened before the list is asked again.
          queryClient.setQueryData<Thread[]>(
            queryKeys.threads(thread.projectId),
            threads && [thread, ...threads],
          );
          void queryClient.invalidateQueries({ queryKey: queryKeys.threads(thread.projectId) });
        }
        return;
      }

      if (event.kind === 'thread.message_saved') {
        if (event.message.role === 'assistant' && event.message.turnId) {
          const turnId = event.message.turnId;
          set((state) => withoutTurn(state, (t) => t.turnId === turnId));
        }
        // A quiz made in it, or that it went on from, can belong to this chat from now on.
        const { artifactIds, quizRef } = event.message;
        for (const id of quizRef ? [...artifactIds, quizRef.artifactId] : artifactIds) {
          void queryClient.invalidateQueries({
            predicate: ({ queryKey }) => queryKey[0] === 'quizRun' && queryKey[2] === id,
          });
        }

        const existing = queryClient.getQueryData<ThreadDetailResult>(
          queryKeys.threadDetail(event.threadId),
        );
        if (!existing) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(event.threadId) });
          return;
        }

        queryClient.setQueryData<ThreadDetailResult>(
          queryKeys.threadDetail(event.threadId),
          (prev) => {
            if (!prev) return prev;
            // A sent message takes its captures out of the composer.
            const sentIds = new Set(event.message.role === 'user' ? event.message.captureIds : []);
            const queuedCaptureIds = prev.queuedCaptureIds.filter((id) => !sentIds.has(id));
            // Known already: it was sent from here, or what its steps say changed.
            if (prev.messages.some((m) => m.id === event.message.id)) {
              const messages = prev.messages.map((m) =>
                m.id === event.message.id ? event.message : m,
              );
              return { ...prev, messages, queuedCaptureIds };
            }
            return {
              ...prev,
              messages: [...prev.messages, event.message],
              queuedCaptureIds,
            };
          },
        );
        return;
      }

      if (event.kind !== 'provider.event') return;

      const provEvent: ProviderEvent = event.event;
      const state = get();
      const eventTurnId = 'turnId' in provEvent ? provEvent.turnId : undefined;
      // Events name their thread; fall back to the turn they belong to, then the current chat.
      const threadId =
        event.threadId ??
        Object.values(state.streamingTurns).find((t) => t.turnId === eventTurnId)?.threadId ??
        state.lastActiveThreadId ??
        '';
      const updateTurn = (
        prev: WorkbenchState,
        fn: (turn: StreamingTurnState) => StreamingTurnState,
      ): Partial<WorkbenchState> | WorkbenchState => {
        const turn = prev.streamingTurns[threadId];
        return turn ? { streamingTurns: { ...prev.streamingTurns, [threadId]: fn(turn) } } : prev;
      };
      /**
       * What was written stays until the saved reply comes in its place (`thread.message_saved`),
       * or the text would be gone in between, and with it the learner's place in the chat.
       */
      const endTurn = (turnId: string) => {
        const ends = (turn: StreamingTurnState) => turn.turnId === turnId;
        const end = () => set((prev) => withoutTurn(prev, ends));
        if (Object.values(state.streamingTurns).some((turn) => ends(turn) && turn.text)) {
          setTimeout(end, SAVED_WITHIN_MS);
        } else end();
      };

      switch (provEvent.kind) {
        case 'turn.started':
          set((prev) => {
            let nextErrors = prev.threadErrors;
            if (threadId && threadId in prev.threadErrors) {
              const copy = { ...prev.threadErrors };
              delete copy[threadId];
              nextErrors = copy;
            }
            return {
              threadErrors: nextErrors,
              streamingTurns: {
                ...prev.streamingTurns,
                [threadId]: { threadId, turnId: provEvent.turnId, text: '', toolEvents: [] },
              },
            };
          });
          break;

        case 'text.delta':
          set((prev) => {
            const turn = prev.streamingTurns[threadId];
            return {
              streamingTurns: {
                ...prev.streamingTurns,
                [threadId]:
                  turn && turn.turnId === provEvent.turnId
                    ? { ...turn, text: turn.text + provEvent.delta, writing: undefined }
                    : { threadId, turnId: provEvent.turnId, text: provEvent.delta, toolEvents: [] },
              },
            };
          });
          break;

        case 'tool.writing':
          set((prev) => updateTurn(prev, (turn) => ({ ...turn, writing: provEvent.toolName })));
          break;

        case 'tool.call':
          set((prev) =>
            updateTurn(prev, (turn) => ({
              ...turn,
              writing: undefined,
              toolEvents: [
                ...turn.toolEvents,
                {
                  id: `${provEvent.callId}_call`,
                  kind: 'tool.call',
                  label: `Tool call: ${provEvent.toolName}`,
                  detail: JSON.stringify(provEvent.input),
                  toolName: provEvent.toolName,
                  input: provEvent.input,
                },
              ],
            })),
          );
          break;

        case 'tool.result':
          set((prev) =>
            updateTurn(prev, (turn) => ({
              ...turn,
              toolEvents: [
                ...turn.toolEvents,
                {
                  id: `${provEvent.callId}_res`,
                  kind: 'tool.result',
                  label: provEvent.isError ? 'Tool error' : 'Tool result',
                  detail: JSON.stringify(provEvent.output),
                  toolName: turn.toolEvents.find((ev) => ev.id === `${provEvent.callId}_call`)
                    ?.toolName,
                  isError: provEvent.isError,
                  textBefore: turn.text.length,
                },
              ],
            })),
          );
          break;

        case 'permission.request':
          set((prev) =>
            prev.pendingPermissions.some((p) => p.request.requestId === provEvent.request.requestId)
              ? prev
              : {
                  pendingPermissions: [
                    ...prev.pendingPermissions,
                    { request: provEvent.request, threadId: threadId || null },
                  ],
                },
          );
          break;

        case 'permission.resolved':
          set((prev) => ({
            pendingPermissions: prev.pendingPermissions.filter(
              (p) => p.request.requestId !== provEvent.requestId,
            ),
            ...updateTurn(prev, (turn) => ({
              ...turn,
              toolEvents: [
                ...turn.toolEvents,
                {
                  id: `perm_${provEvent.requestId}`,
                  kind: 'permission.resolved',
                  label:
                    provEvent.decision === 'allow_once'
                      ? 'Permission approved'
                      : 'Permission denied',
                  detail: provEvent.reason ?? provEvent.decision,
                  approved: provEvent.decision === 'allow_once',
                  source: provEvent.source,
                },
              ],
            })),
          }));
          break;

        case 'turn.completed':
          endTurn(provEvent.turnId);
          if (threadId) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(threadId) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.threadsAll });
          }
          break;

        case 'turn.error': {
          // An error without a turn id ends whatever this chat was running.
          const ended = provEvent.turnId ?? state.streamingTurns[threadId]?.turnId;
          set((prev) => {
            const nextErrors =
              provEvent.code !== 'cancelled' && threadId
                ? {
                    ...prev.threadErrors,
                    [threadId]: provEvent.notice
                      ? threadErrorFromNotice(provEvent.notice)
                      : { text: provEvent.message, detail: null, isFault: true },
                  }
                : prev.threadErrors;
            return {
              pendingPermissions: prev.pendingPermissions.filter((p) => p.request.turnId !== ended),
              threadErrors: nextErrors,
            };
          });
          if (ended) endTurn(ended);
          if (threadId) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.threadDetail(threadId) });
          }
          break;
        }
      }
    },

    setSendingChat: (chatKey, sending, hasWaited = false) =>
      set((prev) => {
        if (Boolean(prev.sendingChats[chatKey]) === sending) return prev;
        const { [chatKey]: _was, ...sendingChats } = prev.sendingChats;
        if (!sending) return { sendingChats };
        const { [chatKey]: _before, ...sentAfterWait } = prev.sentAfterWait;
        return {
          sendingChats: { ...sendingChats, [chatKey]: true },
          sentAfterWait: hasWaited ? { ...sentAfterWait, [chatKey]: true } : sentAfterWait,
        };
      }),
    // On the way to other data, whatever fails is about what is left behind.
    setGlobalError: (message) =>
      set(({ isLeaving }) => ({ globalError: isLeaving ? null : message })),
    dismissGlobalError: () => set({ globalError: null }),

    setThreadError: (threadId, error) =>
      set((prev) => ({
        threadErrors: { ...prev.threadErrors, [threadId]: error },
      })),

    dismissThreadError: (threadId) =>
      set((prev) => {
        if (!(threadId in prev.threadErrors)) return prev;
        const next = { ...prev.threadErrors };
        delete next[threadId];
        return { threadErrors: next };
      }),

    queuePendingCapture: (threadId, cropId) =>
      set((prev) => {
        const existing = prev.pendingCaptureIdsByThread[threadId] ?? [];
        // Asking about it again puts it back in the message.
        const restored = withoutRemoved(
          prev,
          threadId,
          attachmentKey({ kind: 'capture', id: cropId }),
        );
        if (existing.includes(cropId)) return restored;
        return {
          ...restored,
          pendingCaptureIdsByThread: {
            ...prev.pendingCaptureIdsByThread,
            [threadId]: [...existing, cropId],
          },
        };
      }),

    unqueuePendingCapture: (threadId, cropId) =>
      set((prev) => {
        const existing = prev.pendingCaptureIdsByThread[threadId];
        if (!existing?.includes(cropId)) return prev;
        return {
          pendingCaptureIdsByThread: {
            ...prev.pendingCaptureIdsByThread,
            [threadId]: existing.filter((id) => id !== cropId),
          },
        };
      }),

    clearThreadState: (threadId) => {
      clearChatQuestionDrafts(threadId);
      endMessageEdit(threadId);
      set((prev) => {
        const nextSendingChats = { ...prev.sendingChats };
        delete nextSendingChats[threadId];
        const nextAskedHere = { ...prev.askedHere };
        delete nextAskedHere[threadId];
        const nextThreadErrors = { ...prev.threadErrors };
        delete nextThreadErrors[threadId];
        const nextPendingCaptures = { ...prev.pendingCaptureIdsByThread };
        delete nextPendingCaptures[threadId];
        const nextComposerItems = { ...prev.composerItems };
        delete nextComposerItems[threadId];
        const nextComposerDrawings = { ...prev.composerDrawings };
        delete nextComposerDrawings[threadId];
        const nextComposerQuizzes = { ...prev.composerQuizzes };
        delete nextComposerQuizzes[threadId];
        const nextComposerReports = { ...prev.composerReports };
        delete nextComposerReports[threadId];
        const nextComposerTexts = { ...prev.composerTexts };
        delete nextComposerTexts[threadId];
        const nextComposerAis = { ...prev.composerAis };
        delete nextComposerAis[threadId];
        const nextQueuedMessages = { ...prev.queuedMessages };
        delete nextQueuedMessages[threadId];
        const nextRemoved = { ...prev.removedAttachments };
        delete nextRemoved[threadId];
        const nextTakenOut = { ...prev.takenOutCaptures };
        delete nextTakenOut[threadId];
        return {
          ...withoutTurn(prev, (t) => t.threadId === threadId),
          sendingChats: nextSendingChats,
          askedHere: nextAskedHere,
          threadErrors: nextThreadErrors,
          pendingCaptureIdsByThread: nextPendingCaptures,
          composerItems: nextComposerItems,
          composerDrawings: nextComposerDrawings,
          composerQuizzes: nextComposerQuizzes,
          composerReports: nextComposerReports,
          composerTexts: nextComposerTexts,
          composerAis: nextComposerAis,
          queuedMessages: nextQueuedMessages,
          removedAttachments: nextRemoved,
          takenOutCaptures: nextTakenOut,
          pendingPermissions: prev.pendingPermissions.filter((p) => p.threadId !== threadId),
          composerDraft: prev.composerDraft?.chatKey === threadId ? null : prev.composerDraft,
          lastActiveThreadId: prev.lastActiveThreadId === threadId ? null : prev.lastActiveThreadId,
        };
      });
    },

    cancelTurn: async (threadId) => {
      const { streamingTurns, rpcClient } = get();
      const turn = streamingTurns[threadId];
      if (!turn || !rpcClient) return;
      const clear = () => set((prev) => withoutTurn(prev, (t) => t.turnId === turn.turnId));
      try {
        const cancelled = await rpcClient.cancelTurn(turn.threadId, turn.turnId);
        if (!cancelled) clear();
      } catch {
        clear();
      }
    },

    respondPermission: async (decision, optionId) => {
      const { pendingPermissions, rpcClient } = get();
      const pending = pendingPermissions[0]?.request;
      if (!pending || !rpcClient) return;
      set({ decidingPermission: true });
      try {
        await rpcClient.respondPermission({ requestId: pending.requestId, decision, optionId });
        set((prev) => ({
          pendingPermissions: prev.pendingPermissions.filter(
            (p) => p.request.requestId !== pending.requestId,
          ),
        }));
      } catch (err: unknown) {
        set({
          globalError:
            err instanceof Error ? err.message : i18n._(msg`Failed to submit permission decision`),
        });
      } finally {
        set({ decidingPermission: false });
      }
    },

    focusComposer: (composerFocus) => set({ composerFocus }),

    putInBox: (chatKey, what) => {
      switch (what.kind) {
        case 'item': {
          const { ref, label } = what;
          set(({ composerItems }) => ({
            composerItems: {
              ...composerItems,
              [chatKey]: [...(composerItems[chatKey] ?? []), { ref, label }],
            },
          }));
          break;
        }
        case 'quiz': {
          const { quiz } = what;
          set((prev) => ({
            composerQuizzes: { ...prev.composerQuizzes, [chatKey]: quiz },
            // It is asked for again after it was taken out.
            ...withoutRemoved(prev, chatKey, attachmentKey(quizAttachment(quiz.ref))),
          }));
          break;
        }
        case 'report':
          get().addComposerReport(what.report, chatKey);
          break;
        case 'drawing':
          get().addComposerDrawing(what.drawing, chatKey);
          break;
      }
      get().focusComposer(chatKey);
    },
    takeComposerItems: (chatKey) => {
      const { [chatKey]: items, ...others } = get().composerItems;
      if (!items) return [];
      set({ composerItems: others });
      return items;
    },
    moveUnsent: (fromKey, threadId) =>
      set((prev) => {
        const moved = <T>(all: Record<string, T>): Record<string, T> => {
          const { [fromKey]: unsent, ...others } = all;
          return unsent === undefined ? all : { ...others, [threadId]: unsent };
        };
        return {
          composerTexts: moved(prev.composerTexts),
          composerItems: moved(prev.composerItems),
          composerDrawings: moved(prev.composerDrawings),
          composerQuizzes: moved(prev.composerQuizzes),
          composerReports: moved(prev.composerReports),
          removedAttachments: moved(prev.removedAttachments),
        };
      }),

    setComposerDraft: (text, chatKey) =>
      set((prev) => ({
        composerDraft: text === null ? null : { chatKey: chatKey ?? currentChatKey(prev), text },
      })),
    setComposerQuiz: (chatKey, quiz) =>
      set((prev) => {
        const next = { ...prev.composerQuizzes };
        if (quiz) next[chatKey] = quiz;
        else delete next[chatKey];
        return { composerQuizzes: next };
      }),
    addComposerReport: (report, chatKey) =>
      set((prev) => {
        const key = chatKey ?? currentChatKey(prev);
        const isOld = (r: PluginReport) => report.about === 'happened' && isNewsOf(report)(r);
        // Also in another chat, where it would be told later and be out of date.
        const composerReports = Object.fromEntries(
          Object.entries(prev.composerReports).flatMap(([chat, waiting]) => {
            const kept = waiting.some(isOld) ? waiting.filter((r) => !isOld(r)) : waiting;
            return kept.length > 0 ? [[chat, kept]] : [];
          }),
        );
        const waiting = composerReports[key] ?? [];
        return withComposerReports({ composerReports }, key, [...waiting, report]);
      }),
    setComposerReports: (chatKey, reports) =>
      set((prev) => withComposerReports(prev, chatKey, reports)),
    takeNews: (told) => {
      const ids = new Set(told.map(({ id }) => id));
      const isTaken = ({ id, about }: PluginReport) => about === 'happened' && ids.has(id);
      const all = Object.entries(get().composerReports);
      for (const [chatKey, waiting] of all) {
        if (!waiting.some(isTaken)) continue;
        get().setComposerReports(
          chatKey,
          waiting.filter((report) => !isTaken(report)),
        );
      }
      return all.flatMap(([, waiting]) => waiting.filter(isTaken));
    },
    forgetNews: (of) => {
      get().takeNews(Object.values(get().composerReports).flat().filter(isNewsOf(of)));
      for (const [threadId, queue] of Object.entries(get().queuedMessages)) {
        const isAbout = (report: PluginReport) =>
          isNewsOf(of)({
            ...report,
            about: report.about === 'finished' ? 'happened' : report.about,
          });
        const isMeant = (each: QueuedMessage) => !each.isGoing && each.reports.some(isAbout);
        if (!queue.some(isMeant)) continue;
        get().setQueuedMessages(
          threadId,
          queue.flatMap((each) => {
            if (!isMeant(each)) return [each];
            // A result has nothing else to say.
            if (!each.content) return [];
            return [{ ...each, reports: each.reports.filter((report) => !isAbout(report)) }];
          }),
        );
      }
    },
    giveBackReports: (chatKey, reports) => {
      const waiting = get().composerReports[chatKey] ?? [];
      const all = Object.values(get().composerReports).flat();
      const isOld = (report: PluginReport) =>
        report.about === 'happened' && all.some(isNewsOf(report));
      const back = reports.filter((r) => r.about !== 'screen' && !isOld(r));
      if (back.length > 0) get().setComposerReports(chatKey, [...back, ...waiting]);
    },
    setItemOnScreen: (itemId, shown) =>
      set((prev) => {
        const { [itemId]: _, ...others } = prev.itemsOnScreen;
        return { itemsOnScreen: shown ? { ...others, [itemId]: shown } : others };
      }),
    setComposerText: (chatKey, text) =>
      set((prev) => {
        if ((prev.composerTexts[chatKey] ?? '') === text) return prev;
        const next = { ...prev.composerTexts };
        if (text) next[chatKey] = text;
        else delete next[chatKey];
        return { composerTexts: next };
      }),
    setComposerAi: (chatKey, ai) =>
      set((prev) => {
        const { [chatKey]: _before, ...others } = prev.composerAis;
        return { composerAis: ai ? { ...others, [chatKey]: ai } : others };
      }),
    setRemovedAttachments: (chatKey, keys) =>
      set((prev) => {
        const next = { ...prev.removedAttachments };
        if (keys.length > 0) next[chatKey] = keys;
        else delete next[chatKey];
        return { removedAttachments: next };
      }),
    setTakenOutCaptures: (chatKey, crops) =>
      set((prev) => ({ takenOutCaptures: { ...prev.takenOutCaptures, [chatKey]: crops } })),
    requestNewChat: (request) => set({ newChatRequest: request }),
    takeNewChatRequest: <K extends NewChatRequest['kind']>(kind: K, projectId: string) => {
      const request = get().newChatRequest;
      if (request?.kind !== kind || request.projectId !== projectId) return null;
      set({ newChatRequest: null });
      return request as Extract<NewChatRequest, { kind: K }>;
    },
    addComposerDrawing: (drawing, chatKey) =>
      set((prev) => {
        const key = chatKey ?? currentChatKey(prev);
        const queued = prev.composerDrawings[key] ?? [];
        if (queued.some((d) => d.id === drawing.id)) return prev;
        return { composerDrawings: { ...prev.composerDrawings, [key]: [...queued, drawing] } };
      }),
    setComposerDrawings: (chatKey, drawings) =>
      set((prev) => {
        const next = { ...prev.composerDrawings };
        if (drawings.length > 0) next[chatKey] = drawings;
        else delete next[chatKey];
        return { composerDrawings: next };
      }),
    setQueuedMessages: (threadId, messages) =>
      set((prev) => {
        const next = { ...prev.queuedMessages };
        if (messages.length > 0) next[threadId] = messages;
        else delete next[threadId];
        return { queuedMessages: next };
      }),
    setActivePdfSelection: (selection) => set({ activePdfSelection: selection }),
  }));
}

/** The chat the URL makes current: its thread, or the unsaved new chat. */
/** A quiz result attached to a chat's next message, with the words its chip shows. */
export interface AttachedQuiz {
  ref: QuizRef;
  label: string;
}

/** What a plugin says is on screen in an item, and the tab that shows it. */
export interface ItemOnScreen {
  pluginId: string;
  text: string;
  tab: TabRef;
}

/** A message written while the tutor was replying, with what was attached to it. */
export interface QueuedMessage {
  id: string;
  content: string;
  drawings: Drawing[];
  quiz: AttachedQuiz | null;
  /** With what was on screen when it was written. */
  reports: readonly PluginReport[];
  /** The study aid it starts. */
  skillId?: string;
  /** The item of a plan that it says was ticked off. */
  workRef?: WorkRef;
  /** Send as soon as the chat is idle, even after a Stop or an error. */
  sendNow: boolean;
  /** From before a restart: nothing goes out by itself when the app opens. */
  held?: boolean;
  /** What was on screen when it was written, which can be something else by now. Null for nothing. */
  activeView: ActiveViewContext | null;
  /** On its way: it is in the chat in a moment. */
  isGoing?: boolean;
}

/** What happened in the same item, or beside a passage in a view of the same plugin. */
const isNewsOf =
  ({ pluginId, itemId }: Pick<PluginReport, 'pluginId' | 'itemId'>) =>
  (report: PluginReport): boolean =>
    report.about === 'happened' && report.pluginId === pluginId && report.itemId === itemId;

/** Nothing waits in the message box of the new chat: no words, and nothing that goes with them. */
export function isNewChatEmpty(projectId: string): boolean {
  const { composerTexts, composerItems, composerDrawings, composerQuizzes } =
    workbenchStore.getState();
  const key = newChatKey(projectId);
  return !(
    composerTexts[key]?.trim() ||
    composerItems[key]?.length ||
    composerDrawings[key]?.length ||
    composerQuizzes[key]
  );
}

export function currentChatKey(
  state: Pick<WorkbenchState, 'lastActiveThreadId' | 'lastActiveProjectId'>,
): string {
  return state.lastActiveThreadId ?? newChatKey(state.lastActiveProjectId);
}

/** Items a message says what is on screen in: there are two tabs beside each other at most. */
export const IN_SIGHT = 2;
const REPORTS_WAITING = PLUGIN_REPORTS_PER_MESSAGE - IN_SIGHT;

function withComposerReports(
  { composerReports }: Pick<WorkbenchState, 'composerReports'>,
  chatKey: string,
  reports: readonly PluginReport[],
): Partial<WorkbenchState> {
  const { [chatKey]: _, ...others } = composerReports;
  const kept = reports.slice(-REPORTS_WAITING);
  return { composerReports: kept.length > 0 ? { ...others, [chatKey]: kept } : others };
}

function withoutRemoved(
  { removedAttachments }: Pick<WorkbenchState, 'removedAttachments'>,
  chatKey: string,
  attachment: string,
): Partial<WorkbenchState> {
  const removed = removedAttachments[chatKey];
  if (!removed?.includes(attachment)) return {};
  return {
    removedAttachments: {
      ...removedAttachments,
      [chatKey]: removed.filter((key) => key !== attachment),
    },
  };
}

/** A reply that was written and never saved is let go of after this. */
const SAVED_WITHIN_MS = 3_000;

/** Drops the streaming turns that match. */
function withoutTurn(
  state: WorkbenchState,
  matches: (turn: StreamingTurnState) => boolean,
): Partial<WorkbenchState> | WorkbenchState {
  const kept = Object.entries(state.streamingTurns).filter(([, turn]) => !matches(turn));
  if (kept.length === Object.keys(state.streamingTurns).length) return state;
  return { streamingTurns: Object.fromEntries(kept) };
}

const REMOVED_KEY = 'fairuz.removed-attachments';

/** What was taken out of a message and has not left the chat yet: kept for a reload. */
function readRemoved(): WorkbenchState['removedAttachments'] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(REMOVED_KEY) ?? '{}') as unknown;
    return z.record(z.string(), z.array(z.string())).catch({}).parse(stored);
  } catch {
    return {};
  }
}

const UNSENT_KEY = 'fairuz.unsent-messages';

const AttachedQuizSchema = z.object({ ref: QuizRefSchema, label: z.string() });
const DrawingsSchema = z.array(DrawingSchema);
const ReportsSchema = z.array(PluginReportSchema);
/** What can't be read is left out, and takes nothing else along: the rest is what they wrote. */
const readable = <T extends z.ZodType>(schema: T, value: unknown): z.output<T>[] => {
  const read = schema.safeParse(value);
  if (read.success) return [read.data];
  // Not what is in it: that is theirs.
  console.error('[fairuz] something that was not sent could not be read.');
  return [];
};
const eachOf = <T extends z.ZodType>(schema: T) =>
  z.array(z.unknown()).transform((all) => all.flatMap((one) => readable(schema, one)));
const perChat = <T extends z.ZodType>(schema: T) =>
  z
    .record(z.string(), z.unknown())
    .catch({})
    .transform((chats): Record<string, z.output<T>> =>
      Object.fromEntries(
        Object.entries(chats).flatMap(([chat, value]) =>
          readable(schema, value).map((read) => [chat, read]),
        ),
      ),
    );
const QueuedMessageSchema = z.object({
  id: z.string(),
  content: z.string(),
  drawings: DrawingsSchema,
  quiz: AttachedQuizSchema.nullable(),
  reports: ReportsSchema.default([]),
  skillId: z.string().optional(),
  workRef: WorkRefSchema.optional(),
  activeView: ActiveViewContextSchema.nullable().catch(null),
});
const UnsentSchema = z.object({
  composerTexts: perChat(z.string()),
  composerAis: perChat(AiChoiceSchema),
  composerDrawings: perChat(DrawingsSchema),
  composerQuizzes: perChat(AttachedQuizSchema),
  composerReports: perChat(ReportsSchema),
  queuedMessages: perChat(eachOf(QueuedMessageSchema)),
});
type Unsent = Pick<WorkbenchState, keyof z.infer<typeof UnsentSchema>>;

/** What was written in each chat and not sent, for a restart. */
function readUnsent(): Unsent {
  let stored: unknown;
  try {
    stored = JSON.parse(window.localStorage.getItem(UNSENT_KEY) ?? '{}');
  } catch {
    // Nothing to bring back.
  }
  const { queuedMessages, ...rest } = UnsentSchema.catch({
    composerTexts: {},
    composerAis: {},
    composerDrawings: {},
    composerQuizzes: {},
    composerReports: {},
    queuedMessages: {},
  }).parse(stored);
  return {
    ...rest,
    queuedMessages: Object.fromEntries(
      Object.entries(queuedMessages).map(([threadId, messages]) => [
        threadId,
        messages.map((message) => ({ ...message, sendNow: false, held: true })),
      ]),
    ),
  };
}

export const workbenchStore = createWorkbenchStore();

workbenchStore.subscribe((state, before) => {
  const unsent: Unsent = {
    composerTexts: state.composerTexts,
    composerAis: state.composerAis,
    composerDrawings: state.composerDrawings,
    composerQuizzes: state.composerQuizzes,
    composerReports: state.composerReports,
    queuedMessages: state.queuedMessages,
  };
  if ((Object.keys(unsent) as Array<keyof Unsent>).every((key) => unsent[key] === before[key])) {
    return;
  }
  try {
    window.localStorage.setItem(UNSENT_KEY, JSON.stringify(unsent));
  } catch {
    // Without storage, what is not sent is gone after a restart.
  }
});

workbenchStore.subscribe(({ removedAttachments }, before) => {
  if (removedAttachments === before.removedAttachments) return;
  try {
    window.localStorage.setItem(REMOVED_KEY, JSON.stringify(removedAttachments));
  } catch {
    // Without storage they come back after a reload, and can be taken out again.
  }
});

/**
 * What was picked in the new chat at hand, for a chat that begins from somewhere else in the window.
 * None when another chat is at hand: what waits in a new chat then has nothing to do with it.
 */
export function pickedInNewChat(projectId: string): AiChoice | undefined {
  const state = workbenchStore.getState();
  const key = newChatKey(projectId);
  return currentChatKey(state) === key ? state.composerAis[key] : undefined;
}

/** It went along to that chat. A new chat that has text in it is still to come, and keeps it too. */
export function forgetPicked(projectId: string): void {
  const { composerTexts, setComposerAi } = workbenchStore.getState();
  const key = newChatKey(projectId);
  if (!composerTexts[key]?.trim()) setComposerAi(key, null);
}

export function useWorkbenchStore<T>(selector: (state: WorkbenchState) => T): T {
  return useStore(workbenchStore, selector);
}
