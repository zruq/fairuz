import { useMistakeDrafts } from './mistake-drafts.ts';
import {
  type HealthPingResult,
  type Drawing,
  type Project,
  type ProviderEvent,
  type Resource,
  type RpcServerEvent,
  type RuntimeBootstrap,
  type Thread,
  type ThreadDetailResult,
  type ThreadMessage,
  serverMessage,
  AssessmentPayloadSchema,
} from '@fairuz/contracts';
import { QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  DEFAULT_APP_SETTINGS,
  resolveEffectiveModelId,
  resolveEffectiveProviderId,
} from './provider-selection.ts';
import { createAppQueryClient } from './query-client.ts';
import { queryKeys } from './query-keys.ts';
import { PDF_FILE_GC_TIME_MS, pdfFileQueryOptions } from './query-options.ts';
import { endReaction, useReactions } from './reactions.ts';
import {
  createWorkbenchStore,
  newChatKey,
  decrementInFlightArtifactUpdate,
  hasPendingArtifactUpdate,
  incrementInFlightArtifactUpdate,
  type RpcClientLike,
  workbenchStore,
} from './workbench-store.ts';
import { revealTab, useWorkbenchTabs } from './workbench-tabs.ts';

const SAMPLE_BOOTSTRAP: RuntimeBootstrap = {
  httpUrl: 'http://127.0.0.1:41234',
  wsUrl: 'ws://127.0.0.1:41234/rpc',
  sessionToken: '0123456789abcdef0123456789abcdef',
  serverVersion: '0.1.0-slice0',
};

const SAMPLE_HEALTH: HealthPingResult = {
  status: 'ok',
  serverVersion: '0.1.0-slice0',
  sqliteVersion: '3.49.0',
  fts5Available: true,
  timestamp: '2026-12-19T20:00:00.000Z',
};

function makeThread(id = 'thr_1'): Thread {
  return {
    id,
    projectId: 'proj_1',
    scope: 'anchor',
    title: 'Eigenvalues on p. 1',
    resourceId: 'res_1',
    pageNum: 1,
    pinned: false,
    providerSessionId: null,
    providerId: 'opencode',
    ai: null,
    captureCount: 1,
    messageCount: 0,
    parentThreadId: null,
    parentMessageId: null,
    quote: null,
    createdAt: '2026-12-19T20:00:00.000Z',
    updatedAt: '2026-12-19T20:00:00.000Z',
  };
}

function makeMessage(overrides: Partial<ThreadMessage> = {}): ThreadMessage {
  return {
    id: 'msg_1',
    threadId: 'thr_1',
    role: 'assistant',
    content: 'Here is the proof.',
    captureIds: [],
    pictures: {},
    drawingIds: [],
    artifactIds: [],
    steps: [],
    quizRef: null,
    answerRef: null,
    workRef: null,
    reports: [],
    skillId: null,
    citedResourceId: null,
    turnId: 'turn_1',
    stopReason: 'end_turn',
    createdAt: '2026-12-19T20:00:01.000Z',
    ...overrides,
  };
}

function makeMockRpcClient(overrides: Partial<RpcClientLike> = {}): RpcClientLike {
  return {
    connect: vi.fn(async () => {}),
    expectNewServer: vi.fn(),
    recordResourceView: vi.fn(async () => true),
    recordReading: vi.fn(async () => true),
    getPageLabels: vi.fn(async () => []),
    getPageTexts: vi.fn(async () => []),
    getNoteTexts: vi.fn(async () => []),
    getReadPages: vi.fn(async () => ({ pageNums: [], left: 0 })),
    getReadPageWords: vi.fn(async () => []),
    getReadingText: vi.fn(async () => null),
    fetchReadingPart: vi.fn(),
    findInText: vi.fn(async () => ({ places: [], more: false })),
    listTakenQuizzes: vi.fn(async () => []),
    countQuizzes: vi.fn(async () => []),
    findPassage: vi.fn(async () => []),
    checkPassages: vi.fn(async () => []),
    getOpenedPages: vi.fn(async () => []),
    getTopicRecords: vi.fn(async () => []),
    findSearchMatches: vi.fn(async () => []),
    searchProject: vi.fn(async () => ({
      pdfs: [],
      contents: [],
      pages: [],
      items: [],
      unsearchable: [],
    })),
    searchPdfPages: vi.fn(async (_projectId: string, resourceId: string) => ({
      resourceId,
      total: 0,
      hits: [],
    })),
    listRecentItems: vi.fn(async () => []),
    ping: vi.fn(async () => SAMPLE_HEALTH),
    activity: vi.fn(async () => ({ turn: false, install: false, signIn: false, backup: false })),
    cancelTurn: vi.fn(async () => true),
    respondPermission: vi.fn(async () => true),
    providerSetupStatus: vi.fn(async () => []),
    installProvider: vi.fn(),
    signInProvider: vi.fn(),
    signOutProvider: vi.fn(),
    uninstallProvider: vi.fn(),
    uninstallProviders: vi.fn(),
    submitProviderSignInCode: vi.fn(),
    cancelProviderSetup: vi.fn(),
    backupState: vi.fn(),
    saveBackup: vi.fn(),
    lookAtBackup: vi.fn(),
    restoreBackup: vi.fn(),
    goBackToSetAside: vi.fn(),
    deleteSetAside: vi.fn(),
    stopBackup: vi.fn(),
    officeState: vi.fn(),
    setUpOffice: vi.fn(),
    stopOfficeSetup: vi.fn(),
    removeOffice: vi.fn(),
    close: vi.fn(),
    listProjects: vi.fn(async () => []),
    createProject: vi.fn(),
    updateProject: vi.fn(),
    getProject: vi.fn(async () => null),
    startProjectSetup: vi.fn(),
    reviewProjectSetup: vi.fn(),
    acceptProjectSetup: vi.fn(),
    getProjectOverview: vi.fn(),
    getProjectContents: vi.fn(),
    deleteProject: vi.fn(),
    renameResource: vi.fn(),
    setAboutFile: vi.fn(),
    getResourceContents: vi.fn(),
    deleteResource: vi.fn(),
    markProjectOpened: vi.fn(async () => null),
    listResources: vi.fn(async () => []),
    resourcesSameAs: vi.fn(),
    importResource: vi.fn(),
    importImages: vi.fn(),
    importWebPage: vi.fn(),
    uploadFile: vi.fn(),
    eraseUnusedDrawings: vi.fn(async () => {}),
    discardUploads: vi.fn(),
    getResourceManifest: vi.fn(),
    fetchResourcePdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
    listCrops: vi.fn(async () => []),
    getHighlightSentences: vi.fn(async () => []),
    createCrop: vi.fn(),
    attachCropToThread: vi.fn(),
    setCropPicture: vi.fn(),
    detachCropFromThread: vi.fn(),
    listThreads: vi.fn(async () => []),
    createThread: vi.fn(),
    getThread: vi.fn(),
    updateThread: vi.fn(),
    deleteThread: vi.fn(async (threadId: string) => threadId),
    sendMessage: vi.fn(),
    retryTurn: vi.fn(),
    editMessage: vi.fn(),
    regenerateReply: vi.fn(),
    listArtifacts: vi.fn(async () => []),
    getArtifact: vi.fn(async () => null),
    saveArtifact: vi.fn(),
    updateArtifact: vi.fn(),
    keepDaysFree: vi.fn(),
    listFreeDays: vi.fn(),
    listWorkPlaces: vi.fn(),
    finishWork: vi.fn(),
    recordWorkTime: vi.fn(),
    renewParts: vi.fn(),
    handInWork: vi.fn(),
    openWork: vi.fn(),
    greetWork: vi.fn(),
    listGuidedReadings: vi.fn(),
    goInReading: vi.fn(),
    greetGuidedReading: vi.fn(),
    deleteArtifact: vi.fn(async () => true),
    listTopics: vi.fn(async () => []),
    mergeTopics: vi.fn(),
    separateTopic: vi.fn(),
    getCurrentQuizRun: vi.fn(async () => ({
      run: null,
      attempts: [],
      history: [],
      sketches: {},
      threadId: null,
    })),
    startQuizRun: vi.fn(),
    saveQuizAnswers: vi.fn(async () => null),
    getAnswerSketch: vi.fn(async () => null),
    saveAnswerSketch: vi.fn(async () => undefined),
    sketchPictured: vi.fn(async () => undefined),
    submitQuizRun: vi.fn(),
    regradeQuizAnswer: vi.fn(),
    checkQuizAnswer: vi.fn(),
    listMistakes: vi.fn(async () => []),
    updateMistake: vi.fn(),
    checkMistakeWords: vi.fn(),
    recallMistake: vi.fn(),
    saveDrawing: vi.fn(),
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    listSkills: vi.fn(async () => ({ skills: [], warnings: [] })),
    exportProjectMarkdown: vi.fn(),
    listProviders: vi.fn(),
    listProviderModels: vi.fn(),
    getSettings: vi.fn(async () => DEFAULT_APP_SETTINGS),
    updateSettings: vi.fn(async (patch) => {
      const nextModels = { ...DEFAULT_APP_SETTINGS.preferredModels };
      if (patch.preferredModels) {
        for (const [key, val] of Object.entries(patch.preferredModels)) {
          if (val === null) delete nextModels[key as keyof typeof nextModels];
          else if (typeof val === 'string') nextModels[key as keyof typeof nextModels] = val;
        }
      }
      return {
        ...DEFAULT_APP_SETTINGS,
        ...patch,
        preferredProviderId: patch.preferredProviderId ?? null,
        preferredModels: nextModels,
      };
    }),
    changeMarks: vi.fn(async () => []),
    listInk: vi.fn(async () => ({ strokes: [] })),
    listTutorDrawings: vi.fn(async () => []),
    changeTutorDrawings: vi.fn(async () => {}),
    changeInk: vi.fn(),
    remember: vi.fn(),
    deleteCrop: vi.fn(async (cropId: string) => ({
      cropId,
      left: null,
      deletedNotePageId: null,
      detachedNotePageId: null,
    })),
    listPluginItems: vi.fn(async () => []),
    createPluginItem: vi.fn(),
    createPluginItemInNote: vi.fn(),
    claimPluginItemInNote: vi.fn(),
    copyPluginItem: vi.fn(),
    showPage: vi.fn(async () => ''),
    tryPage: vi.fn(async () => null),
    stopTryingPage: vi.fn(async () => undefined),
    getPluginItem: vi.fn(),
    updatePluginItem: vi.fn(),
    setTutorChange: vi.fn(),
    discardPluginItem: vi.fn(),
    askTutor: vi.fn(),
    stopAskingTutor: vi.fn(),
    deletePluginItem: vi.fn(async (itemId: string) => itemId),
    listMarginNotes: vi.fn(async () => []),
    listPlugins: vi.fn(async () => ({ plugins: [], isPaused: false, oursWithItems: [] })),
    allowPluginChanges: vi.fn(async () => undefined),
    startPlugins: vi.fn(async () => ({
      plugins: [],
      running: [],
      mustAsk: false,
      isPaused: false,
    })),
    pluginsTold: vi.fn(async () => undefined),
    pluginsClosed: vi.fn(async () => undefined),
    pluginFailed: vi.fn(async () => undefined),
    turnOnPlugin: vi.fn(async () => undefined),
    turnOffPlugin: vi.fn(async () => undefined),
    openPluginFile: vi.fn(),
    addPlugin: vi.fn(async () => undefined),
    removePlugin: vi.fn(async () => undefined),
    savePluginAsFile: vi.fn(async () => undefined),
    servePluginTools: vi.fn(async () => undefined),
    listItemsOfPlugin: vi.fn(async () => []),
    getOwnData: vi.fn(async () => null),
    saveOwnData: vi.fn(),
    savePluginTool: vi.fn(),
    finishPluginTool: vi.fn(async () => undefined),
    listNotePages: vi.fn(async () => []),
    createNotePage: vi.fn(),
    getNotePage: vi.fn(),
    updateNotePage: vi.fn(),
    deleteNotePage: vi.fn(async (notePageId: string) => notePageId),
    ensureNotePageForCrop: vi.fn(),
    detachNotePage: vi.fn(),
    listNoteAdditions: vi.fn(async () => []),
    listNotesBefore: vi.fn(async () => []),
    getNoteBefore: vi.fn(),
    settleNoteChanges: vi.fn(async () => undefined),
    applyNoteAdditions: vi.fn(),
    ...overrides,
  };
}

describe('@fairuz/web workbench-store', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('connects the singleton RPC client ONCE and never tears it down when status changes', async () => {
    const queryClient = createAppQueryClient();
    const client = makeMockRpcClient();
    const createClient = vi.fn((_onEvent: (ev: RpcServerEvent) => void) => client);
    const getBootstrap = vi.fn(async () => SAMPLE_BOOTSTRAP);

    const store = createWorkbenchStore({
      createClient,
      getDesktopBridge: () => ({ getBootstrap }),
    });

    // Simulate React StrictMode double invocation + subsequent status-change re-renders
    await Promise.all([
      store.getState().connectOnce(queryClient),
      store.getState().connectOnce(queryClient),
    ]);
    await store.getState().connectOnce(queryClient);

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(getBootstrap).toHaveBeenCalledTimes(1);
    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(client.ping).toHaveBeenCalledTimes(1);
    expect(client.close).not.toHaveBeenCalled();
    expect(store.getState().connection).toEqual({
      status: 'connected',
      health: SAMPLE_HEALTH,
      bootstrap: SAMPLE_BOOTSTRAP,
    });

    store.getState().disconnect();
    expect(client.close).toHaveBeenCalledTimes(1);
  });

  it('reports an error and keeps rpcClient null when the desktop bridge is absent', async () => {
    const queryClient = createAppQueryClient();
    const createClient = vi.fn();
    const store = createWorkbenchStore({
      createClient,
      getDesktopBridge: () => undefined,
    });

    await store.getState().connectOnce(queryClient);
    expect(createClient).not.toHaveBeenCalled();
    expect(store.getState().rpcClient).toBeNull();
    expect(store.getState().connection.status).toBe('error');
  });

  it('keeps rpcClient null with error + retryConnect when Electron server fails', async () => {
    const queryClient = createAppQueryClient();
    let attempts = 0;
    const client = makeMockRpcClient({
      connect: vi.fn(async () => {
        attempts++;
        if (attempts === 1) {
          throw new Error('ECONNREFUSED 127.0.0.1');
        }
      }),
    });

    const store = createWorkbenchStore({
      createClient: () => client,
      getDesktopBridge: () => ({ getBootstrap: async () => SAMPLE_BOOTSTRAP }),
    });

    await store.getState().connectOnce(queryClient);
    expect(store.getState().rpcClient).toBeNull();
    expect(store.getState().connection).toEqual({
      status: 'error',
      reason: 'ECONNREFUSED 127.0.0.1',
    });

    await store.getState().retryConnect(queryClient);
    expect(store.getState().rpcClient).toBe(client);
    expect(store.getState().connection.status).toBe('connected');
    store.getState().disconnect();
  });

  it('routes unhandled query and mutation failures to globalError and uses 30s gcTime on PDF buffers', async () => {
    const store = createWorkbenchStore();
    const queryClient = createAppQueryClient({
      onError: (msg) => store.getState().setGlobalError(msg),
    });

    // Unhandled query error surfaces in globalError via QueryCache
    await expect(
      queryClient.query({
        queryKey: ['failing-list-projects'],
        queryFn: async () => {
          throw new Error('SQLite busy during listProjects');
        },
      }),
    ).rejects.toThrow('SQLite busy');
    expect(store.getState().globalError).toBe('SQLite busy during listProjects');
    store.getState().dismissGlobalError();

    // Unhandled mutation error sets globalError via MutationCache
    const failingMutation = queryClient.getMutationCache().build(queryClient, {
      mutationFn: async () => {
        throw new Error('Disk full while saving crop');
      },
    });
    await expect(failingMutation.execute(undefined)).rejects.toThrow('Disk full');
    expect(store.getState().globalError).toBe('Disk full while saving crop');

    store.getState().dismissGlobalError();
    expect(store.getState().globalError).toBeNull();

    // Form mutations with suppressGlobalError do not trigger the global banner
    const inlineMutation = queryClient.getMutationCache().build(queryClient, {
      meta: { suppressGlobalError: true },
      mutationFn: async () => {
        throw new Error('Inline validation error');
      },
    });
    await expect(inlineMutation.execute(undefined)).rejects.toThrow('Inline validation error');
    expect(store.getState().globalError).toBeNull();

    // PDF byte buffer query uses a short 30s gcTime and suppresses duplicate global errors
    const pdfOpts = pdfFileQueryOptions(null, false);
    expect(pdfOpts.gcTime).toBe(PDF_FILE_GC_TIME_MS);
    expect(pdfOpts.staleTime).toBe(PDF_FILE_GC_TIME_MS);
    expect(pdfOpts.meta?.suppressGlobalError).toBe(true);
  });

  it('clears streamingTurn on turn.error into dismissible threadErrors without locking composer', async () => {
    const queryClient = createAppQueryClient();
    vi.useFakeTimers();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const store = createWorkbenchStore();

    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'turn.started',
          turnId: 'turn_1',
          sessionId: 'sess_1',
          sequence: 0,
          timestamp: '2026-12-19T20:00:00.000Z',
        },
      },
      queryClient,
    );
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'text.delta',
          turnId: 'turn_1',
          delta: 'Partial reply…',
          sessionId: 'sess_1',
          sequence: 1,
          timestamp: '2026-12-19T20:00:01.000Z',
        },
      },
      queryClient,
    );
    expect(store.getState().streamingTurns['thr_1']?.text).toBe('Partial reply…');

    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'turn.error',
          turnId: 'turn_1',
          code: 'provider_error',
          message: 'Upstream timeout',
          sessionId: 'sess_1',
          sequence: 2,
          timestamp: '2026-12-19T20:00:02.000Z',
        },
      },
      queryClient,
    );

    // What was written stays until its saved reply comes, or for a moment when none does.
    expect(store.getState().streamingTurns['thr_1']?.text).toBe('Partial reply…');
    vi.advanceTimersByTime(5_000);
    vi.useRealTimers();
    expect(store.getState().streamingTurns).toEqual({});
    expect(store.getState().sendingChats).toEqual({});
    expect(store.getState().threadErrors['thr_1']).toEqual({
      text: 'Upstream timeout',
      detail: null,
      isFault: true,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.threadDetail('thr_1'),
    });

    store.getState().dismissThreadError('thr_1');
    expect(store.getState().threadErrors['thr_1']).toBeUndefined();
  });

  it('clears streamingTurn on Stop / cancelled turn without showing an error banner', async () => {
    const queryClient = createAppQueryClient();
    const client = makeMockRpcClient({
      cancelTurn: vi.fn(async () => false),
    });
    const store = createWorkbenchStore({
      createClient: () => client,
      getDesktopBridge: () => ({ getBootstrap: async () => SAMPLE_BOOTSTRAP }),
    });
    await store.getState().connectOnce(queryClient);

    // Case 1: Stop RPC returns cancelled: false (turn already ended on server)
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'turn.started',
          turnId: 'turn_stop_1',
          sessionId: 'sess_1',
          sequence: 0,
          timestamp: '2026-12-19T20:00:00.000Z',
        },
      },
      queryClient,
    );
    await store.getState().cancelTurn('thr_1');
    expect(client.cancelTurn).toHaveBeenCalledWith('thr_1', 'turn_stop_1');
    expect(store.getState().streamingTurns).toEqual({});
    expect(store.getState().threadErrors['thr_1']).toBeUndefined();

    // Case 2: Server pushes turn.error(code: 'cancelled')
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'turn.started',
          turnId: 'turn_stop_2',
          sessionId: 'sess_1',
          sequence: 1,
          timestamp: '2026-12-19T20:00:01.000Z',
        },
      },
      queryClient,
    );
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'turn.error',
          turnId: 'turn_stop_2',
          code: 'cancelled',
          message: 'Turn cancelled',
          sessionId: 'sess_1',
          sequence: 2,
          timestamp: '2026-12-19T20:00:02.000Z',
        },
      },
      queryClient,
    );
    expect(store.getState().streamingTurns).toEqual({});
    expect(store.getState().threadErrors['thr_1']).toBeUndefined();
  });

  it('streams several chats at once, each with its own turn, stop and errors', async () => {
    const queryClient = createAppQueryClient();
    const client = makeMockRpcClient({ cancelTurn: vi.fn(async () => false) });
    const store = createWorkbenchStore({
      createClient: () => client,
      getDesktopBridge: () => ({ getBootstrap: async () => SAMPLE_BOOTSTRAP }),
    });
    await store.getState().connectOnce(queryClient);
    let sequence = 0;
    const push = (threadId: string, event: Record<string, unknown>) =>
      store.getState().handleServerEvent(
        {
          kind: 'provider.event',
          threadId,
          event: {
            sessionId: `sess_${threadId}`,
            sequence: sequence++,
            timestamp: '2026-12-20T10:00:00.000Z',
            ...event,
          } as ProviderEvent,
        },
        queryClient,
      );

    push('thr_a', { kind: 'turn.started', turnId: 'turn_a' });
    push('thr_b', { kind: 'turn.started', turnId: 'turn_b' });
    push('thr_a', { kind: 'text.delta', turnId: 'turn_a', delta: 'Alpha' });
    push('thr_b', { kind: 'text.delta', turnId: 'turn_b', delta: 'Beta' });
    push('thr_b', {
      kind: 'tool.call',
      turnId: 'turn_b',
      callId: 'c1',
      toolName: 'search_pdf',
      input: {},
    });
    expect(store.getState().streamingTurns['thr_a']?.text).toBe('Alpha');
    expect(store.getState().streamingTurns['thr_a']?.toolEvents).toEqual([]);
    expect(store.getState().streamingTurns['thr_b']?.text).toBe('Beta');
    expect(store.getState().streamingTurns['thr_b']?.toolEvents).toHaveLength(1);

    // Stopping one chat leaves the other replying.
    await store.getState().cancelTurn('thr_a');
    expect(client.cancelTurn).toHaveBeenCalledWith('thr_a', 'turn_a');
    expect(Object.keys(store.getState().streamingTurns)).toEqual(['thr_b']);

    // An error in one chat stays in that chat.
    push('thr_b', { kind: 'turn.error', turnId: 'turn_b', code: 'provider_error', message: 'x' });
    expect(Object.keys(store.getState().streamingTurns)).toEqual(['thr_b']);
    expect(Object.keys(store.getState().threadErrors)).toEqual(['thr_b']);

    // Sends and composer pictures are per chat.
    store.getState().setSendingChat('thr_a', true);
    expect(store.getState().sendingChats).toEqual({ thr_a: true });
    store.getState().setSendingChat('thr_a', false);
    expect(store.getState().sendingChats).toEqual({});
  });

  it('leaves a finished reply on screen until the saved one takes its place', () => {
    const queryClient = createAppQueryClient();
    const store = createWorkbenchStore();
    const message = (id: string, role: 'user' | 'assistant', turnId: string | null) =>
      makeMessage({ id, role, turnId, content: id });
    queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'), {
      thread: { id: 'thr_1' } as Thread,
      messages: [message('asked', 'user', null)],
      captures: [],
      queuedCaptureIds: [],
    });
    const push = (event: Record<string, unknown>) =>
      store.getState().handleServerEvent(
        {
          kind: 'provider.event',
          threadId: 'thr_1',
          event: { sessionId: 's', timestamp: '2026-12-24T10:00:00.000Z', sequence: 0, ...event },
        } as never,
        queryClient,
      );
    const shown = () => store.getState().streamingTurns['thr_1']?.text;

    push({ kind: 'turn.started', turnId: 'turn_1' });
    push({ kind: 'text.delta', turnId: 'turn_1', delta: 'All of it.' });
    push({ kind: 'turn.completed', turnId: 'turn_1', stopReason: 'end_turn' });
    expect(shown()).toBe('All of it.');
    store.getState().handleServerEvent(
      {
        kind: 'thread.message_saved',
        threadId: 'thr_1',
        message: message('reply', 'assistant', 'turn_1'),
      },
      queryClient,
    );
    expect(shown()).toBeUndefined();
    const saved = queryClient.getQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'));
    expect(saved?.messages.map(({ id }) => id)).toEqual(['asked', 'reply']);

    // Nothing was written: there is nothing to keep.
    push({ kind: 'turn.started', turnId: 'turn_2' });
    push({ kind: 'turn.completed', turnId: 'turn_2', stopReason: 'end_turn' });
    expect(store.getState().streamingTurns).toEqual({});
  });

  it('queues permission prompts from several chats and answers them in order', async () => {
    const queryClient = createAppQueryClient();
    const client = makeMockRpcClient();
    const store = createWorkbenchStore({
      createClient: () => client,
      getDesktopBridge: () => ({ getBootstrap: async () => SAMPLE_BOOTSTRAP }),
    });
    await store.getState().connectOnce(queryClient);
    const ask = (threadId: string, requestId: string, turnId: string) =>
      store.getState().handleServerEvent(
        {
          kind: 'provider.event',
          threadId,
          event: {
            kind: 'permission.request',
            turnId,
            sessionId: 'sess',
            sequence: 0,
            timestamp: '2026-12-20T10:00:00.000Z',
            request: {
              requestId,
              sessionId: 'sess',
              turnId,
              providerId: 'antigravity_cli',
              toolName: 'read_file',
              summary: 'Read',
              targetPath: null,
              outsideWorkspace: false,
              command: null,
              options: [{ optionId: 'ok', label: 'Allow once', kind: 'allow_once' }],
            },
          },
        },
        queryClient,
      );
    ask('thr_a', 'perm_a', 'turn_a');
    ask('thr_b', 'perm_b', 'turn_b');
    ask('thr_b', 'perm_b', 'turn_b');
    expect(store.getState().pendingPermissions.map((p) => p.threadId)).toEqual(['thr_a', 'thr_b']);

    await store.getState().respondPermission('allow_once', 'ok');
    expect(client.respondPermission).toHaveBeenCalledWith({
      requestId: 'perm_a',
      decision: 'allow_once',
      optionId: 'ok',
    });
    expect(store.getState().pendingPermissions.map((p) => p.request.requestId)).toEqual(['perm_b']);
    // The buttons of the next one can be pressed.
    expect(store.getState().decidingPermission).toBe(false);

    // A chat's turn ending drops its prompt.
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_b',
        event: {
          kind: 'turn.error',
          turnId: 'turn_b',
          code: 'cancelled',
          message: 'Turn cancelled',
          sessionId: 'sess',
          sequence: 1,
          timestamp: '2026-12-20T10:00:01.000Z',
        },
      },
      queryClient,
    );
    expect(store.getState().pendingPermissions).toEqual([]);
  });

  it('keeps composer text and pictures with the chat they were meant for', () => {
    const store = createWorkbenchStore();
    const drawing = { id: 'drw_1' } as Drawing;
    store.getState().setLastActiveThreadId('thr_a');
    store.getState().addComposerDrawing(drawing);
    store.getState().addComposerDrawing(drawing, 'thr_b');
    store.getState().addComposerDrawing(drawing, 'thr_b');
    expect(Object.keys(store.getState().composerDrawings)).toEqual(['thr_a', 'thr_b']);
    expect(store.getState().composerDrawings['thr_b']).toHaveLength(1);
    store.getState().setComposerDrawings('thr_a', []);
    expect(Object.keys(store.getState().composerDrawings)).toEqual(['thr_b']);

    store.getState().setComposerDraft('Explain this');
    expect(store.getState().composerDraft).toEqual({ chatKey: 'thr_a', text: 'Explain this' });
    // A new chat is its project's own.
    store.getState().setCurrentChat('proj_1', null);
    store.getState().setComposerDraft('New question');
    expect(store.getState().composerDraft?.chatKey).toBe(newChatKey('proj_1'));
    expect(newChatKey('proj_1')).not.toBe(newChatKey('proj_2'));
  });

  it('queues and unqueues pendingCaptureIds per thread without duplicates', () => {
    const store = createWorkbenchStore();

    store.getState().queuePendingCapture('thr_1', 'crop_a');
    store.getState().queuePendingCapture('thr_1', 'crop_b');
    store.getState().queuePendingCapture('thr_1', 'crop_a');
    store.getState().queuePendingCapture('thr_2', 'crop_c');

    expect(store.getState().pendingCaptureIdsByThread).toEqual({
      thr_1: ['crop_a', 'crop_b'],
      thr_2: ['crop_c'],
    });

    store.getState().unqueuePendingCapture('thr_1', 'crop_a');
    expect(store.getState().pendingCaptureIdsByThread).toEqual({
      thr_1: ['crop_b'],
      thr_2: ['crop_c'],
    });

    // One taken out of the text goes back in when it is asked about again.
    store.getState().setRemovedAttachments('thr_1', ['capture/crop_b', 'drawing/d']);
    store.getState().queuePendingCapture('thr_1', 'crop_b');
    expect(store.getState().removedAttachments).toEqual({ thr_1: ['drawing/d'] });
  });

  it('dedupes thread.message_saved into TanStack Query cache and clears matching streamingTurn', () => {
    const queryClient = createAppQueryClient();
    const initialDetail: ThreadDetailResult = {
      thread: makeThread('thr_1'),
      messages: [],
      captures: [],
      queuedCaptureIds: ['crop_q1', 'crop_q2'],
    };
    queryClient.setQueryData(queryKeys.threadDetail('thr_1'), initialDetail);

    const store = createWorkbenchStore();
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'turn.started',
          turnId: 'turn_1',
          sessionId: 'sess_1',
          sequence: 0,
          timestamp: '2026-12-19T20:00:00.000Z',
        },
      },
      queryClient,
    );
    expect(store.getState().streamingTurns['thr_1']?.turnId).toBe('turn_1');

    const assistantMsg = makeMessage({ id: 'msg_a1', role: 'assistant', turnId: 'turn_1' });

    // Deliver the same saved message twice (e.g., race or duplicate push)
    store
      .getState()
      .handleServerEvent(
        { kind: 'thread.message_saved', threadId: 'thr_1', message: assistantMsg },
        queryClient,
      );
    store
      .getState()
      .handleServerEvent(
        { kind: 'thread.message_saved', threadId: 'thr_1', message: assistantMsg },
        queryClient,
      );

    // Matching streamingTurn cleared so partial reply never duplicates alongside persisted message
    expect(store.getState().streamingTurns).toEqual({});
    const cached = queryClient.getQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'));
    expect(cached?.messages).toHaveLength(1);
    expect(cached?.messages[0]?.id).toBe('msg_a1');
    expect(cached?.queuedCaptureIds).toEqual(['crop_q1', 'crop_q2']);

    // A sent user message takes its captures out of the composer queue.
    const userMsg = makeMessage({ id: 'msg_u1', role: 'user', captureIds: ['crop_q1'] });
    store
      .getState()
      .handleServerEvent(
        { kind: 'thread.message_saved', threadId: 'thr_1', message: userMsg },
        queryClient,
      );
    expect(
      queryClient.getQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'))
        ?.queuedCaptureIds,
    ).toEqual(['crop_q2']);

    // When a saved message arrives for an uncached thread, invalidate so it refetches instead of dropping
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    store.getState().handleServerEvent(
      {
        kind: 'thread.message_saved',
        threadId: 'thr_uncached',
        message: makeMessage({ id: 'msg_u1', threadId: 'thr_uncached' }),
      },
      queryClient,
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.threadDetail('thr_uncached'),
    });
  });

  it.each([
    ['the reply that made it', { role: 'assistant' as const, artifactIds: ['quiz_1'] }],
    ['a message with its result', { quizRef: { artifactId: 'quiz_1', runId: 'run_1' } }],
  ])('looks again which chat a quiz belongs to, once %s is saved', (_, more) => {
    const queryClient = createAppQueryClient();
    const [made, other] = ['quiz_1', 'quiz_2'].map((id) => queryKeys.quizRun('proj_1', id));
    for (const key of [made!, other!]) queryClient.setQueryData(key, { threadId: null });
    const message = makeMessage({ id: 'msg_a1', ...more });
    createWorkbenchStore()
      .getState()
      .handleServerEvent({ kind: 'thread.message_saved', threadId: 'thr_1', message }, queryClient);
    expect(queryClient.getQueryState(made!)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(other!)?.isInvalidated).toBe(false);
  });

  it('takes in a message it knows with what the learner decided on it since', () => {
    const queryClient = createAppQueryClient();
    const offered = { toolName: 'suggest_to_remember', isError: false };
    const reply = makeMessage({ id: 'msg_a1', turnId: 'turn_1', steps: [offered] });
    const later = makeMessage({ id: 'msg_u2', role: 'user' });
    queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'), {
      thread: makeThread('thr_1'),
      messages: [reply, later],
      captures: [],
      queuedCaptureIds: [],
    });
    const decided = { ...reply, steps: [{ ...offered, remembered: 'project' as const }] };
    createWorkbenchStore()
      .getState()
      .handleServerEvent(
        { kind: 'thread.message_saved', threadId: 'thr_1', message: decided },
        queryClient,
      );
    expect(
      queryClient.getQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'))?.messages,
    ).toEqual([decided, later]);
  });

  it('reads the highlights of a file again when marks of the tutor changed in it', () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    createWorkbenchStore()
      .getState()
      .handleServerEvent(
        { kind: 'crops.changed', projectId: 'proj_1', resourceId: 'res_1' },
        queryClient,
      );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.crops('proj_1', 'res_1') });
  });

  it('looks for passages again in a file of which a page was read just now', () => {
    const queryClient = createAppQueryClient();
    const keys = ['scan', 'other'].map((file) =>
      queryKeys.passageSpots(file, 'sha', 3, { words: 'Cesare Borgia' }),
    );
    for (const key of keys) queryClient.setQueryData(key, []);
    createWorkbenchStore()
      .getState()
      .handleServerEvent(
        { kind: 'pages.read', resourceId: 'scan', pageNum: 3 } as never,
        queryClient,
      );
    expect(keys.map((key) => queryClient.getQueryState(key)?.isInvalidated)).toEqual([true, false]);
  });

  it('applies thread.updated to the cached chat and chat list, keeping an early reply', () => {
    const queryClient = createAppQueryClient();
    const question = makeMessage({ id: 'msg_u1', role: 'user', content: 'Q1', turnId: 'turn_1' });
    const oldReply = makeMessage({ id: 'msg_a1', turnId: 'turn_1' });
    queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'), {
      thread: makeThread('thr_1'),
      messages: [question, oldReply],
      captures: [],
      queuedCaptureIds: [],
    });
    queryClient.setQueryData<Thread[]>(queryKeys.threads('proj_1'), [makeThread('thr_1')]);

    const store = createWorkbenchStore();
    const rewoundThread = { ...makeThread('thr_1'), updatedAt: '2026-12-21T10:00:00.000Z' };
    const edited = { ...question, content: 'Q1 edited', turnId: 'turn_2' };
    // The new reply was pushed before the rewind landed: it must survive it.
    const newReply = makeMessage({ id: 'msg_a2', turnId: 'turn_2' });
    queryClient.setQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'), (prev) =>
      prev ? { ...prev, messages: [...prev.messages, newReply] } : prev,
    );
    store.getState().handleServerEvent(
      {
        kind: 'thread.updated',
        threadId: 'thr_1',
        detail: {
          thread: rewoundThread,
          messages: [edited],
          captures: [],
          queuedCaptureIds: ['crop_back'],
        },
      },
      queryClient,
    );

    const cached = queryClient.getQueryData<ThreadDetailResult>(queryKeys.threadDetail('thr_1'));
    expect(cached?.messages.map((m) => [m.id, m.content])).toEqual([
      ['msg_u1', 'Q1 edited'],
      ['msg_a2', 'Here is the proof.'],
    ]);
    expect(cached?.queuedCaptureIds).toEqual(['crop_back']);
    expect(queryClient.getQueryData<Thread[]>(queryKeys.threads('proj_1'))?.[0]?.updatedAt).toBe(
      '2026-12-21T10:00:00.000Z',
    );
  });

  it('opens what the tutor opens only for chats this window asked in', () => {
    const queryClient = createAppQueryClient();
    const store = createWorkbenchStore();
    const request = {
      projectId: 'proj_1',
      threadId: 'thr_1',
      item: { kind: 'pdf', id: 'res_1', page: 42 },
      beside: false,
    } as const;
    const event = { kind: 'item.open_requested', ...request } as const;

    store.getState().handleServerEvent(event, queryClient);
    expect(store.getState().openRequests).toEqual([]);

    store.getState().markAskedHere('thr_1');
    store.getState().handleServerEvent(event, queryClient);
    store.getState().handleServerEvent({ ...event, beside: true }, queryClient);
    expect(store.getState().takeOpenRequests()).toEqual([request, { ...request, beside: true }]);
    expect(store.getState().openRequests).toEqual([]);
  });

  it('has the mark react in the chat it was for, until it was played', () => {
    const queryClient = createAppQueryClient();
    const store = createWorkbenchStore();
    const react = (threadId: string, turnId: string) =>
      store
        .getState()
        .handleServerEvent(
          { kind: 'tutor.reacted', projectId: 'proj_1', threadId, turnId, reaction: 'hello' },
          queryClient,
        );
    react('thr_1', 't1');
    react('thr_2', 't2');
    expect(useReactions.getState()['thr_1']).toMatchObject({ turnId: 't1', reaction: 'hello' });

    // The next reply reacts before the last one is through.
    react('thr_1', 't3');
    endReaction('thr_1', 't1');
    expect(useReactions.getState()['thr_1']?.turnId).toBe('t3');
    endReaction('thr_1', 't3');
    expect(Object.keys(useReactions.getState())).toEqual(['thr_2']);
    endReaction('thr_2', 't2');
  });

  it('has the days kept free at once, and asks for nothing again', () => {
    const queryClient = createAppQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    queryClient.setQueryData(queryKeys.freeDays, ['2026-12-22', '2026-12-24']);
    const freeDays = ['2026-12-23', '2026-12-24'];
    const event = { kind: 'freeDays.changed', freeDays } as const;
    createWorkbenchStore()
      .getState()
      .handleServerEvent({ ...event, freeDays }, queryClient);
    expect(queryClient.getQueryData(queryKeys.freeDays)).toEqual(freeDays);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('invalidates artifacts, mistakes, and skills query caches on server push events', () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const store = createWorkbenchStore();
    queryClient.setQueryData(queryKeys.artifacts('proj_1'), [{ id: 'art_0' }]);

    store.getState().handleServerEvent(
      {
        kind: 'artifact.saved',
        projectId: 'proj_1',
        artifact: {
          id: 'art_1',
          projectId: 'proj_1',
          primitive: 'assessment',
          title: 'Exam',
          pinned: true,
          skillId: 'timed-practice',
          createdAt: '2026-12-19T20:00:00.000Z',
          updatedAt: '2026-12-19T20:00:00.000Z',
          payload: AssessmentPayloadSchema.parse({ items: [] }),
        },
      },
      queryClient,
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.artifacts('proj_1') });
    expect(queryClient.getQueryData(queryKeys.artifactDetail('art_1'))).toBeDefined();
    // Known at once: the reply that made it comes next, and hides what gives answers away.
    expect(queryClient.getQueryData(queryKeys.artifacts('proj_1'))).toMatchObject([
      { id: 'art_1', primitive: 'assessment' },
      { id: 'art_0' },
    ]);
    // Nothing in the list of projects comes from it.
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: queryKeys.projects });

    store.getState().handleServerEvent(
      {
        kind: 'mistake.saved',
        projectId: 'proj_1',
        mistake: {
          id: 'mst_1',
          projectId: 'proj_1',
          artifactId: 'art_2',
          threadId: null,
          errorType: 'execution_slip',
          topic: 'Sign error',
          resolved: false,
          resolvedAt: null,
          resolvedBy: null,
          timesReopened: 0,
          lastQuiz: null,
          createdAt: '2026-12-19T20:00:00.000Z',
          updatedAt: '2026-12-19T20:00:00.000Z',
        },
      },
      queryClient,
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.mistakes('proj_1') });
    // The projects screen counts them.
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.projects });

    store.getState().handleServerEvent({ kind: 'skills.reloaded', count: 11 }, queryClient);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.skills });
  });

  it('tracks how far setting up LibreOffice is', () => {
    const queryClient = createAppQueryClient();
    const state = { phase: 'downloading', fraction: 0.4, downloadMb: 223, isOwn: false } as const;
    createWorkbenchStore()
      .getState()
      .handleServerEvent({ kind: 'office.updated', state }, queryClient);
    expect(queryClient.getQueryData(queryKeys.office)).toEqual(state);
  });

  it('tracks in-app provider setup and re-probes providers once a step finishes', () => {
    const queryClient = createAppQueryClient();
    const store = createWorkbenchStore();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const base = {
      providerId: 'claude_code' as const,
      operation: 'sign_in' as const,
      message: serverMessage(
        'sign_in_in_browser',
        { account: 'Claude' },
        'Finish signing in to Claude in your browser.',
      ),
      signInUrl: 'https://claude.ai/oauth/authorize?x=1',
      acceptsCode: true,
      startedAt: '2026-12-21T09:59:00.000Z',
      updatedAt: '2026-12-21T10:00:00.000Z',
    };

    store
      .getState()
      .handleServerEvent(
        { kind: 'provider.setup_updated', state: { ...base, phase: 'running' } },
        queryClient,
      );
    expect(queryClient.getQueryData(queryKeys.providerSetup)).toEqual([
      { ...base, phase: 'running' },
    ]);
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: queryKeys.providers });

    const done = {
      ...base,
      phase: 'succeeded' as const,
      message: serverMessage('sign_in_done', { account: 'Claude' }, 'Signed in to Claude.'),
      signInUrl: null,
      acceptsCode: false,
      updatedAt: '2026-12-21T10:01:00.000Z',
    };
    store
      .getState()
      .handleServerEvent({ kind: 'provider.setup_updated', state: done }, queryClient);
    expect(queryClient.getQueryData(queryKeys.providerSetup)).toEqual([done]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.providers });
  });

  it('skips stale artifact.saved echoes while local optimistic edits are in flight and supports composerDraft', () => {
    const queryClient = createAppQueryClient();
    const store = createWorkbenchStore();

    const newerArtifact = {
      id: 'art_burst',
      projectId: 'proj_1',
      primitive: 'assessment' as const,
      title: 'Burst',
      pinned: true,
      schemaVersion: 1,
      skillId: null,
      createdAt: '2026-12-19T20:00:00.000Z',
      updatedAt: '2026-12-19T20:00:02.000Z',
      payload: AssessmentPayloadSchema.parse({ instructions: 'Newer', items: [] }),
    };
    queryClient.setQueryData(queryKeys.artifactDetail('art_burst'), newerArtifact);

    incrementInFlightArtifactUpdate('art_burst');
    expect(hasPendingArtifactUpdate('art_burst')).toBe(true);
    try {
      store.getState().handleServerEvent(
        {
          kind: 'artifact.saved',
          projectId: 'proj_1',
          artifact: {
            ...newerArtifact,
            payload: { ...newerArtifact.payload, instructions: 'Older' },
          },
        },
        queryClient,
      );
      const cached = queryClient.getQueryData<typeof newerArtifact>(
        queryKeys.artifactDetail('art_burst'),
      );
      expect(cached?.payload.instructions).toBe('Newer');
    } finally {
      decrementInFlightArtifactUpdate('art_burst');
    }
    expect(hasPendingArtifactUpdate('art_burst')).toBe(false);

    // Flow chips prefill composerDraft instead of writing sample fixtures into projects
    store.getState().setComposerDraft('[Skill: Map Prerequisites] Map concepts.');
    expect(store.getState().composerDraft?.text).toBe('[Skill: Map Prerequisites] Map concepts.');
    store.getState().setComposerDraft(null);
    expect(store.getState().composerDraft).toBeNull();
  });

  it('invalidates crops, threadDetail, and attempts caches on crop.saved and attempt.saved events', () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const store = createWorkbenchStore();

    store.getState().handleServerEvent(
      {
        kind: 'crop.saved',
        projectId: 'proj_1',
        resourceId: 'res_1',
        threadId: 'thr_1',
        crop: {
          id: 'crop_1',
          projectId: 'proj_1',
          resourceId: 'res_1',
          threadId: 'thr_1',
          pageNum: 2,
          spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.2 }, boxes: [] },
          written: null,
          dpi: 216,
          captureKind: 'crop',
          imagePath: '/crops/c1.png',
          extractedText: 'snippet',
          byTutor: false,
          onlyAsked: false,
          marginNote: null,
          createdAt: '2026-12-19T20:00:00.000Z',
        },
      },
      queryClient,
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.crops('proj_1', 'res_1') });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.threadDetail('thr_1') });

    store.getState().handleServerEvent(
      {
        kind: 'attempt.saved',
        projectId: 'proj_1',
        artifactId: 'art_1',
        attempt: {
          id: 'att_1',
          projectId: 'proj_1',
          artifactId: 'art_1',
          itemId: 'item_1',
          questionId: 'qst_1',
          runId: 'run_1',
          confidence: null,
          hintsUsed: 0,
          askedTutor: false,
          saidUnknown: false,
          seconds: null,
          grading: null,
          responseText: 'b',
          drawingId: null,
          isCorrect: true,
          errorType: null,
          score: null,
          feedback: 'ok',
          createdAt: '2026-12-19T20:00:00.000Z',
        },
      },
      queryClient,
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.quizRun('proj_1', 'art_1'),
    });

    // The tutor changed a quiz: a sitting under way follows it.
    invalidateSpy.mockClear();
    store.getState().handleServerEvent(
      {
        kind: 'artifact.saved',
        projectId: 'proj_1',
        artifact: {
          id: 'quiz_1',
          projectId: 'proj_1',
          primitive: 'assessment',
          title: 'Quiz',
          pinned: false,
          skillId: null,
          createdAt: '2026-12-19T20:00:00.000Z',
          updatedAt: '2026-12-19T20:00:00.000Z',
          payload: AssessmentPayloadSchema.parse({ items: [] }),
        },
      },
      queryClient,
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.quizRun('proj_1', 'quiz_1'),
    });

    store
      .getState()
      .handleServerEvent({ kind: 'topics.changed', projectId: 'proj_1' }, queryClient);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.topics('proj_1') });
  });

  it('syncs notePage.saved and notePage.deleted events into TanStack Query cache', () => {
    const queryClient = createAppQueryClient();
    const store = createWorkbenchStore();
    const notePagesKey = queryKeys.notePages('proj_1');
    queryClient.setQueryData(notePagesKey, []);

    const notePage = {
      id: 'np_1',
      projectId: 'proj_1',
      title: 'Convergence',
      anchor: {
        cropId: 'crop_1',
        resourceId: 'res_1',
        pageNum: 1,
      },
      excerpt: 'A bounded monotone sequence converges.',
      createdAt: '2026-12-20T11:00:00.000Z',
      updatedAt: '2026-12-20T11:00:00.000Z',
    };

    store
      .getState()
      .handleServerEvent({ kind: 'notePage.saved', projectId: 'proj_1', notePage }, queryClient);
    expect(queryClient.getQueryData(notePagesKey)).toEqual([notePage]);

    const updated = { ...notePage, title: 'My note', excerpt: 'My words now' };
    store
      .getState()
      .handleServerEvent(
        { kind: 'notePage.saved', projectId: 'proj_1', notePage: updated },
        queryClient,
      );
    expect(queryClient.getQueryData(notePagesKey)).toEqual([updated]);

    store.getState().handleServerEvent(
      {
        kind: 'notePage.deleted',
        projectId: 'proj_1',
        notePageId: notePage.id,
        cropId: notePage.anchor.cropId,
      },
      queryClient,
    );
    expect(queryClient.getQueryData(notePagesKey)).toEqual([]);
  });

  it('resolves effective provider by user preference then passive health check', () => {
    const mk = (id: 'opencode' | 'antigravity_cli', available: boolean) => ({
      id,
      displayName: id,
      capabilities: {
        streaming: true,
        imageInput: true,
        resume: false,
        mcp: false,
        modelSelection: false,
        permissionModes: ['default'],
      },
      health: {
        providerId: id,
        available,
        version: null,
        authStatus: available ? ('ready' as const) : ('missing_binary' as const),
        detail: serverMessage('health_ready', {}, 'Ready.'),
        warnings: [],
      },
      setup: null,
    });

    // No healthy providers -> null
    expect(
      resolveEffectiveProviderId({
        providers: [mk('opencode', false), mk('antigravity_cli', false)],
        settings: { ...DEFAULT_APP_SETTINGS, preferredProviderId: 'opencode' },
      }),
    ).toBeNull();

    // Preferred healthy provider -> returns preferred
    expect(
      resolveEffectiveProviderId({
        providers: [mk('opencode', true), mk('antigravity_cli', true)],
        settings: { ...DEFAULT_APP_SETTINGS, preferredProviderId: 'antigravity_cli' },
      }),
    ).toBe('antigravity_cli');

    // Preferred provider unavailable -> falls back to first healthy provider
    expect(
      resolveEffectiveProviderId({
        providers: [mk('opencode', false), mk('antigravity_cli', true)],
        settings: { ...DEFAULT_APP_SETTINGS, preferredProviderId: 'opencode' },
      }),
    ).toBe('antigravity_cli');

    // The model is the one of Settings, else null
    expect(
      resolveEffectiveModelId({
        providerId: 'antigravity_cli',
        settings: {
          ...DEFAULT_APP_SETTINGS,
          preferredModels: { antigravity_cli: 'gemini-4-neon-high' },
        },
      }),
    ).toBe('gemini-4-neon-high');
    expect(
      resolveEffectiveModelId({
        providerId: 'antigravity_cli',
        settings: DEFAULT_APP_SETTINGS,
      }),
    ).toBeNull();
  });

  it('looks at the AIs again after the first look, when more is known in the middle of it', async () => {
    const queryClient = createAppQueryClient();
    const looks: Array<(value: unknown) => void> = [];
    const queryFn = () => new Promise((resolve) => looks.push(resolve));
    const { queryKey } = { queryKey: ['providers'] as const };
    const observer = new QueryObserver(queryClient, { queryKey, queryFn });
    const stop = observer.subscribe(() => {});
    await vi.waitFor(() => expect(looks).toHaveLength(1));
    workbenchStore.getState().handleServerEvent({ kind: 'providers.changed' }, queryClient);
    looks[0]!({ providers: [] });
    await vi.waitFor(() => expect(looks).toHaveLength(2));
    stop();
  });

  it('asks for Settings again when an AI got its first model there, not when one was chosen', () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const settings = { ...DEFAULT_APP_SETTINGS, preferredModels: { claude_code: 'opus' } };
    queryClient.setQueryData(['settings'], settings);
    for (const providerId of ['claude_code', 'opencode'] as const) {
      const event = { kind: 'provider.default_model_changed', providerId } as const;
      invalidateSpy.mockClear();
      createWorkbenchStore().getState().handleServerEvent(event, queryClient);
      const asked = invalidateSpy.mock.calls.map(([filters]) => filters?.queryKey);
      expect(asked.some((key) => key?.[0] === 'settings')).toBe(providerId === 'opencode');
    }
  });

  it('clears only the deleted thread state and updates caches on thread.deleted', () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const store = createWorkbenchStore();

    const thr1 = makeThread('thr_1');
    const thr2 = makeThread('thr_2');
    queryClient.setQueryData(queryKeys.threads('proj_1'), [thr1, thr2]);
    queryClient.setQueryData(queryKeys.threadDetail('thr_1'), {
      thread: thr1,
      messages: [makeMessage({ threadId: 'thr_1' })],
      captures: [],
    });
    queryClient.setQueryData(queryKeys.threadDetail('thr_2'), {
      thread: thr2,
      messages: [],
      captures: [],
    });

    for (const projectId of ['proj_1', 'proj_2'])
      queryClient.setQueryData(queryKeys.quizRun(projectId, 'quiz'), {});

    store.getState().setLastActiveThreadId('thr_1');
    store.getState().setSendingChat('thr_1', true);
    store.getState().setSendingChat('thr_2', true);
    store.getState().queuePendingCapture('thr_1', 'crop_1');
    store.getState().queuePendingCapture('thr_2', 'crop_2');
    store.getState().addComposerDrawing({ id: 'drw_1' } as Drawing, 'thr_1');
    store.getState().addComposerDrawing({ id: 'drw_2' } as Drawing, 'thr_2');
    store.getState().setComposerDraft('Draft for 1', 'thr_1');

    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'turn.started',
          turnId: 'turn_1',
          sessionId: 'sess_1',
          sequence: 0,
          timestamp: '2026-12-20T10:00:00.000Z',
        },
      },
      queryClient,
    );
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_2',
        event: {
          kind: 'turn.started',
          turnId: 'turn_2',
          sessionId: 'sess_2',
          sequence: 0,
          timestamp: '2026-12-20T10:00:00.000Z',
        },
      },
      queryClient,
    );
    store.getState().setThreadError('thr_1', { text: 'boom', detail: null, isFault: true });
    store.getState().setThreadError('thr_2', { text: 'keep', detail: null, isFault: true });
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_1',
        event: {
          kind: 'permission.request',
          turnId: 'turn_1',
          sessionId: 'sess_1',
          sequence: 1,
          timestamp: '2026-12-20T10:00:01.000Z',
          request: {
            requestId: 'perm_1',
            sessionId: 'sess_1',
            turnId: 'turn_1',
            providerId: 'antigravity_cli',
            toolName: 'read_file',
            summary: 'Read',
            targetPath: null,
            outsideWorkspace: false,
            command: null,
            options: [{ optionId: 'ok', label: 'Allow', kind: 'allow_once' }],
          },
        },
      },
      queryClient,
    );
    store.getState().handleServerEvent(
      {
        kind: 'provider.event',
        threadId: 'thr_2',
        event: {
          kind: 'permission.request',
          turnId: 'turn_2',
          sessionId: 'sess_2',
          sequence: 1,
          timestamp: '2026-12-20T10:00:01.000Z',
          request: {
            requestId: 'perm_2',
            sessionId: 'sess_2',
            turnId: 'turn_2',
            providerId: 'antigravity_cli',
            toolName: 'read_file',
            summary: 'Read',
            targetPath: null,
            outsideWorkspace: false,
            command: null,
            options: [{ optionId: 'ok', label: 'Allow', kind: 'allow_once' }],
          },
        },
      },
      queryClient,
    );

    store
      .getState()
      .handleServerEvent(
        { kind: 'thread.deleted', projectId: 'proj_1', threadId: 'thr_1' },
        queryClient,
      );

    const state = store.getState();
    expect(state.lastActiveThreadId).toBeNull();
    expect(Object.keys(state.streamingTurns)).toEqual(['thr_2']);
    expect(state.sendingChats).toEqual({ thr_2: true });
    expect(state.threadErrors).toEqual({ thr_2: { text: 'keep', detail: null, isFault: true } });
    expect(state.pendingCaptureIdsByThread).toEqual({ thr_2: ['crop_2'] });
    expect(Object.keys(state.composerDrawings)).toEqual(['thr_2']);
    expect(state.composerDraft).toBeNull();
    expect(state.pendingPermissions.map((p) => p.threadId)).toEqual(['thr_2']);

    expect(queryClient.getQueryData<Thread[]>(queryKeys.threads('proj_1'))).toEqual([thr2]);
    expect(queryClient.getQueryData(queryKeys.threadDetail('thr_1'))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.threadDetail('thr_2'))).toBeDefined();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['crops', 'proj_1'] });
    // A quiz made in it learns that it has no chat to go back to.
    const quizzes = [queryKeys.quizRun('proj_1', 'quiz'), queryKeys.quizRun('proj_2', 'quiz')];
    expect(quizzes.map((key) => queryClient.getQueryState(key)?.isInvalidated)).toEqual([
      true,
      false,
    ]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.projects });
  });

  it('follows a project that was renamed or deleted in another window', () => {
    const queryClient = createAppQueryClient();
    const store = createWorkbenchStore();
    const projects = ['proj_1', 'proj_2'].map((id) => ({ id, name: id }) as Project);
    queryClient.setQueryData(queryKeys.projects, projects);
    queryClient.setQueryData(queryKeys.threads('proj_1'), [makeThread('thr_1')]);
    store.getState().queuePendingCapture('thr_1', 'crop_1');
    store.getState().queuePendingCapture('thr_other', 'crop_2');
    const tabs = useWorkbenchTabs.getState();
    for (const { id } of projects) {
      tabs.update(id, (s) => revealTab(s, { kind: 'pdf', id: `pdf_${id}` }, { preview: false }));
    }
    const names = () =>
      queryClient.getQueryData<Project[]>(queryKeys.projects)?.map(({ name }) => name);

    const renamed = { ...projects[1]!, name: 'Renamed' };
    store.getState().handleServerEvent({ kind: 'project.updated', project: renamed }, queryClient);
    expect(names()).toEqual(['proj_1', 'Renamed']);

    useMistakeDrafts.setState({
      art_1: { projectId: 'proj_1', text: 'Mine' },
      art_2: { projectId: 'proj_2', text: 'Mine' },
    });
    store
      .getState()
      .handleServerEvent({ kind: 'project.deleted', projectId: 'proj_1' }, queryClient);
    expect(Object.keys(useMistakeDrafts.getState())).toEqual(['art_2']);
    expect(names()).toEqual(['Renamed']);
    expect(store.getState().pendingCaptureIdsByThread).toEqual({ thr_other: ['crop_2'] });
    expect(Object.keys(useWorkbenchTabs.getState().byProject)).toEqual(['proj_2']);
  });

  it('follows a file that was renamed or removed in another window', () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const store = createWorkbenchStore();
    const files = ['res_1', 'res_2'].map(
      (id) => ({ id, projectId: 'proj_1', title: id }) as Resource,
    );
    queryClient.setQueryData(queryKeys.resources('proj_1'), files);
    const titles = () =>
      queryClient.getQueryData<Resource[]>(queryKeys.resources('proj_1'))?.map((r) => r.title);

    const resource = { ...files[1]!, title: 'Chapter one' };
    store.getState().handleServerEvent({ kind: 'resource.updated', resource }, queryClient);
    expect(titles()).toEqual(['res_1', 'Chapter one']);

    store
      .getState()
      .handleServerEvent(
        { kind: 'resource.deleted', projectId: 'proj_1', resourceId: 'res_1' },
        queryClient,
      );
    expect(titles()).toEqual(['Chapter one']);
    for (const queryKey of [['crops', 'proj_1'], queryKeys.notePages('proj_1')]) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey });
    }
  });

  it('brings back what was not sent after a restart, with the queue waiting', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    });
    try {
      const drawing: Drawing = {
        id: 'drw_1',
        projectId: 'proj_1',
        kind: 'attachment',
        mimeType: 'image/png',
        imagePath: '/data/drw_1.png',
        width: 4,
        height: 4,
        createdAt: '2026-12-20T10:00:00.000Z',
      };
      const quiz = { ref: { artifactId: 'art_1', runId: 'run_1', itemId: 'q2' }, label: 'q2' };
      const report = {
        id: 'r1',
        pluginId: 'flashcards',
        itemId: 'pi_1',
        about: 'happened' as const,
        text: '3 wrong',
      };
      const { getState } = workbenchStore;
      getState().addComposerReport(report, 'thr_1');
      getState().setComposerText('thr_1', 'Half a question');
      const ai = { providerId: 'claude_code', model: 'haiku', effort: null } as const;
      getState().setComposerAi(newChatKey('proj_1'), ai);
      getState().setComposerText('thr_2', 'Sent in the end');
      getState().setComposerText('thr_2', '');
      getState().setComposerDrawings('thr_1', [drawing]);
      getState().setComposerQuiz('thr_1', quiz);
      getState().setQueuedMessages('thr_1', [
        {
          id: 'm1',
          content: 'Next',
          drawings: [drawing],
          quiz: null,
          reports: [report],
          sendNow: true,
          activeView: { kind: 'pdf', resourceId: 'res_1', pageNum: 7 },
        },
      ]);

      const restarted = createWorkbenchStore().getState();
      expect(restarted.composerTexts).toEqual({ thr_1: 'Half a question' });
      expect(restarted.composerAis).toEqual({ [newChatKey('proj_1')]: ai });
      expect(restarted.composerDrawings).toEqual({ thr_1: [drawing] });
      expect(restarted.composerQuizzes).toEqual({ thr_1: quiz });
      expect(restarted.composerReports).toEqual({ thr_1: [report] });
      expect(restarted.queuedMessages).toEqual({
        thr_1: [
          {
            id: 'm1',
            content: 'Next',
            drawings: [drawing],
            quiz: null,
            reports: [report],
            sendNow: false,
            activeView: { kind: 'pdf', resourceId: 'res_1', pageNum: 7 },
            held: true,
          },
        ],
      });

      // A deleted chat leaves nothing behind.
      getState().clearThreadState('thr_1');
      getState().clearThreadState(newChatKey('proj_1'));
      expect(createWorkbenchStore().getState()).toMatchObject({
        composerTexts: {},
        composerAis: {},
        composerDrawings: {},
        composerQuizzes: {},
        composerReports: {},
        queuedMessages: {},
      });
      // Nor does what cannot be read stop the app.
      stored.set('fairuz.unsent-messages', '{"composerTexts":{"thr_1":3},"queuedMessages":');
      expect(createWorkbenchStore().getState().composerTexts).toEqual({});
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('loses nothing else when something that was not sent can’t be read', () => {
    const message = { drawings: [], quiz: null, activeView: null };
    const plan = { kind: 'plugin_item', id: 'pi_french' };
    const kept = {
      composerTexts: { thr_1: 3, thr_2: 'Half a question' },
      queuedMessages: {
        thr_1: [{ ...message, id: 'm1', content: 'What is a kernel?' }],
        thr_2: [
          { ...message, id: 'm2', content: 7 },
          { ...message, id: 'm3', content: 'I did it', workRef: { source: plan, partId: 'p' } },
          { ...message, id: 'm4', content: 'Plan it', skillId: 'study-plan/make' },
        ],
        thr_3: 'nothing',
      },
    };
    const getItem = (key: string) =>
      key === 'fairuz.unsent-messages' ? JSON.stringify(kept) : null;
    vi.stubGlobal('window', { localStorage: { getItem, setItem: () => undefined } });
    const said = vi.spyOn(console, 'error').mockReturnValue();
    try {
      const { composerTexts, queuedMessages } = createWorkbenchStore().getState();
      expect(composerTexts).toEqual({ thr_2: 'Half a question' });
      expect(queuedMessages).toMatchObject({
        thr_1: [{ content: 'What is a kernel?' }],
        thr_2: [
          { id: 'm3', workRef: { source: plan, partId: 'p' } },
          { id: 'm4', skillId: 'study-plan/make' },
        ],
      });
      expect(Object.keys(queuedMessages)).toEqual(['thr_1', 'thr_2']);
      // Without a word of theirs.
      expect(said).toHaveBeenCalledTimes(3);
      expect(said.mock.calls.flat().join()).not.toContain('nothing');
    } finally {
      vi.unstubAllGlobals();
      said.mockRestore();
    }
  });

  it('attaches a quiz result to a chat draft and drops it with the chat', () => {
    const store = createWorkbenchStore({ createClient: () => makeMockRpcClient() });
    const quiz = {
      ref: { artifactId: 'art_1', runId: 'run_1', itemId: 'q2' },
      label: 'Groups: q2',
    };
    // Taken out before, and asked for again.
    store.getState().setRemovedAttachments('thr_1', ['quiz/art_1#q2', 'capture/crop_1']);
    store.getState().putInBox('thr_1', { kind: 'quiz', quiz });
    expect(store.getState().composerFocus).toBe('thr_1');
    expect(store.getState().composerQuizzes.thr_1).toEqual(quiz);
    expect(store.getState().removedAttachments.thr_1).toEqual(['capture/crop_1']);
    // A plain suggestion leaves an attached quiz in place.
    store.getState().setComposerDraft('Something else', 'thr_1');
    expect(store.getState().composerQuizzes.thr_1).toEqual(quiz);
    store.getState().clearThreadState('thr_1');
    expect(store.getState().composerQuizzes.thr_1).toBeUndefined();
  });

  it('hands over once what goes in the text of a message box', () => {
    const store = createWorkbenchStore({ createClient: () => makeMockRpcClient() });
    const note = { ref: { kind: 'note', id: 'n1' }, label: 'Lagrange' } as const;
    const file = { ref: { kind: 'pdf', id: 'r1' }, label: 'Algebra' } as const;
    store.getState().putInBox('thr_1', { kind: 'item', ...note });
    store.getState().putInBox('thr_1', { kind: 'item', ...file });
    expect(store.getState().takeComposerItems('thr_2')).toEqual([]);
    expect(store.getState().takeComposerItems('thr_1')).toEqual([note, file]);
    expect(store.getState().takeComposerItems('thr_1')).toEqual([]);
  });

  it('takes what waited in a new chat along to the chat that begins there', () => {
    const store = createWorkbenchStore({ createClient: () => makeMockRpcClient() });
    const key = newChatKey('p');
    const quiz = { ref: { artifactId: 'art_1', runId: 'run_1' }, label: 'Groups' };
    store.getState().setComposerText(key, 'Why is ');
    store.getState().setComposerText('thr_1', 'Something else');
    store.getState().putInBox(key, { kind: 'quiz', quiz });
    store.getState().moveUnsent(key, 'thr_2');
    expect(store.getState().composerTexts).toEqual({ thr_1: 'Something else', thr_2: 'Why is ' });
    expect(store.getState().composerQuizzes).toEqual({ thr_2: quiz });
  });

  it('hands what the search palette asks to one new chat of that project', () => {
    const store = createWorkbenchStore({ createClient: () => makeMockRpcClient() });
    const { requestNewChat, takeNewChatRequest } = store.getState();
    const ask = { kind: 'ask', projectId: 'proj_1', question: 'What is a kernel?' } as const;
    requestNewChat(ask);
    expect(takeNewChatRequest('study_aid', 'proj_1')).toBeNull();
    expect(takeNewChatRequest('ask', 'proj_2')).toBeNull();
    expect(takeNewChatRequest('ask', 'proj_1')).toEqual(ask);
    expect(takeNewChatRequest('ask', 'proj_1')).toBeNull();
  });
});
