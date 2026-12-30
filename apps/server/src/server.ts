import { existsSync, readFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  AppSettingsResultSchema,
  ArtifactDeleteResultSchema,
  ArtifactGetResultSchema,
  ArtifactMutationResultSchema,
  DaysKeepFreeResultSchema,
  DaysListFreeResultSchema,
  GreetResultSchema,
  GuidedGoResultSchema,
  GuidedListResultSchema,
  ArtifactsListResultSchema,
  BackupLookResultSchema,
  BackupResultSchema,
  AnswerSketchResultSchema,
  AssessmentRunResultSchema,
  AttemptMutationResultSchema,
  CropsCreateResultSchema,
  CropsDeleteResultSchema,
  CropsDetachResultSchema,
  CropsChangeMarksResultSchema,
  InkChangeResultSchema,
  InkListResultSchema,
  TutorDrawingsResultSchema,
  CropsSetPictureResultSchema,
  CropsListResultSchema,
  CropsSentencesResultSchema,
  DrawingMutationResultSchema,
  ExportMarkdownResultSchema,
  HealthPingResultSchema,
  MistakeMutationResultSchema,
  MistakesListResultSchema,
  MistakeWorkResultSchema,
  ApplyNoteAdditionsResultSchema,
  SettleNoteChangesResultSchema,
  EnsureNotePageForCropResultSchema,
  NoteAdditionsResultSchema,
  NoteBeforeTextResultSchema,
  NotesBeforeResultSchema,
  NotePageDetailResultSchema,
  NotePageTextsResultSchema,
  NotePageMutationResultSchema,
  INTERACTIVE_PATH,
  lookQuery,
  type PageTryResult,
  type ShowPageInput,
  ShowPageResultSchema,
  type TryPageRequest,
  TryPageResultSchema,
  NotePagesDeleteResultSchema,
  NotePagesListResultSchema,
  ProfileResultSchema,
  ProjectsContentsResultSchema,
  ProjectsOverviewResultSchema,
  ProjectsCreateResultSchema,
  ProjectsDeleteResultSchema,
  ProjectsReviewSetupResultSchema,
  ProjectsStartSetupResultSchema,
  ProjectsUpdateResultSchema,
  ResourceContentsResultSchema,
  ResourceDeleteResultSchema,
  ProjectsGetResultSchema,
  ProjectsListResultSchema,
  PdfPageHitsSchema,
  ProjectSearchResultSchema,
  ProvidersListResultSchema,
  ProviderModelsResultSchema,
  ProvidersRespondPermissionResultSchema,
  OfficeResultSchema,
  ProviderSetupResultSchema,
  ProviderSetupStatusResultSchema,
  ResourceManifestResultSchema,
  ResourceMutationResultSchema,
  ResourceCheckPassagesResultSchema,
  ResourcePageTextsResultSchema,
  ResourceSpotsResultSchema,
  ResourceOpenedPagesResultSchema,
  ResourcePageLabelsResultSchema,
  ResourceReadPageWordsResultSchema,
  ReadPagesStateSchema,
  READING_PATH,
  ResourceReadingTextResultSchema,
  ResourceFindInTextResultSchema,
  ResourceRecordViewResultSchema,
  ResourcesListResultSchema,
  SameResourcesResultSchema,
  SearchRecentResultSchema,
  RpcEventEnvelopeSchema,
  RpcRequestSchema,
  RpcResponseSchema,
  type ServerActivity,
  ServerActivitySchema,
  SandboxRunPythonResultSchema,
  type SkillDefinition,
  SkillsListResultSchema,
  ThreadCancelTurnResultSchema,
  ThreadDeleteResultSchema,
  ThreadDetailResultSchema,
  ThreadMutationResultSchema,
  ThreadSendMessageResultSchema,
  ThreadsRememberResultSchema,
  ThreadTurnRestartResultSchema,
  ThreadsListResultSchema,
  TopicRecordsResultSchema,
  TopicsListResultSchema,
  UPLOAD_PATH,
  UploadResultSchema,
  serverMessage,
  type RpcRequest,
  AskTutorResultSchema,
  type PluginItem,
  type PluginManifest,
  type RpcResponse,
  type RpcServerEvent,
  type ThreadDetailResult,
  hasOwnNumbering,
  ClaimPluginItemResultSchema,
  OpenedPluginFileSchema,
  PluginItemsOfResultSchema,
  OwnDataResultSchema,
  PluginsListResultSchema,
  PluginToolSavedSchema,
  StartPluginsResultSchema,
  type PluginItemDetail,
  PluginItemDetailSchema,
  PluginItemResultSchema,
  MarginNotesListResultSchema,
  PluginItemsDeleteResultSchema,
  PluginItemsListResultSchema,
  TutorChangeResultSchema,
  TakenQuizzesResultSchema,
  WorkFinishResultSchema,
  WorkListResultSchema,
  WorkOpenResultSchema,
  WorkPlaceResultSchema,
} from '@fairuz/contracts';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import {
  addressOf,
  extractTokenFromRequest,
  generateSessionToken,
  isAllowedOrigin,
  verifySessionToken,
} from './auth.ts';
import { openDatabase } from './database-startup.ts';
import type { FairuzDatabase } from './db.ts';
import { FairuzMcpServer } from './mcp/mcp-server.ts';
import { highlightSentences } from './highlight-sentences.ts';
import { projectOverview } from './overview.ts';
import { type FairuzStoragePaths, resolveStoragePaths } from './paths.ts';
import { OfficeApp, type OfficeAppOptions } from './office/office-app.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import type { AgyAcpAdapterOptions } from './providers/agy-acp-adapter.ts';
import type { ClaudeCodeAdapterOptions } from './providers/claude-code-adapter.ts';
import type { CodexAppServerAdapterOptions } from './providers/codex-app-server-adapter.ts';
import type { PictureReader } from './page-reader/page-reader.ts';
import type { Shell } from './documents/laid-out.ts';
import type { WebPageOpener } from './documents/web-pages.ts';
import { InteractivePages } from './interactive/pages.ts';
import type { PageTryer } from './interactive/tryer.ts';
import { ProviderManager } from './providers/manager.ts';
import type { OpenCodeAdapterOptions } from './providers/opencode-adapter.ts';
import { killRemainingProcesses, settlesWithin } from './providers/process-tree.ts';
import {
  isSetupProviderId,
  ProviderSetupService,
  type ProviderSetupServiceOptions,
} from './providers/setup-service.ts';
import type { ProviderAdapter } from './providers/types.ts';
import { exportProjectMarkdown, noteText } from './resources/export-service.ts';
import type { GivenFiles } from './resources/given-files.ts';
import { LibraryService } from './resources/library-service.ts';
import { ProfileService } from './resources/profile-service.ts';
import { PyodideSandboxRunner } from './sandbox/pyodide-sandbox.ts';
import { listRecentItems, searchPdfPages, searchProject } from './search/project-search.ts';
import { SkillLoader } from './skills/skill-loader.ts';
import { skillRecipe } from './skills/skill-recipe.ts';
import type { PythonSandboxRunner } from './tools/python-tool.ts';
import { FairuzToolExecutor } from './tools/tool-handlers.ts';
import { BackupService } from './backup/backup-service.ts';
import { AddedPlugins } from './plugins/added-plugins.ts';
import { backUpForPlugins } from './plugins/plugin-backup.ts';
import { PluginQuestions } from './plugins/plugin-questions.ts';
import type { Trash } from './plugins/plugin-shell.ts';
import type { ToolWindow } from './plugins/plugin-tool-calls.ts';
import { answerSuggestion } from './workflows/remembering.ts';
import { GuidedReadingService } from './guided/guided-reading-service.ts';
import { MarginNotes } from './plugin-items/margin-notes.ts';
import { mistakeOf, MistakeService } from './mistakes/mistake-service.ts';
import { OwnWords } from './mistakes/own-words.ts';
import { DaysService } from './days/days-service.ts';
import { TakenQuizzes } from './work/taken-quizzes.ts';
import { WorkService } from './work/work-service.ts';
import { QuizService } from './workflows/quiz-service.ts';
import { toServerMessage, userError } from './user-error.ts';
import { APP_VERSION } from './version.ts';

export const SERVER_VERSION = APP_VERSION;

export interface FairuzServerOptions {
  dbPath: string;
  dataDir?: string;
  skillsDir?: string;
  watchSkills?: boolean;
  port?: number;
  sessionToken?: string;
  allowedOrigins?: string[];
  /** OS languages, most preferred first; what a `system` language setting resolves from. */
  systemLanguages?: readonly string[];
  /** Called before each slow step of opening the database, so the window can say what it is. */
  onStartupPhase?: (phase: 'backing_up' | 'migrating') => void;
  coalesceMs?: number;
  /** Lays out books and text on pages. Only the desktop app has one. */
  /** What only the desktop app can lay out. */
  shell?: Shell;
  /** Opens web pages. Only the desktop app has one. */
  webPageOpener?: WebPageOpener;
  /** The files the learner picked or dropped. Only the desktop app hands any over. */
  givenFiles?: GivenFiles;
  /** Reads the text of pages that are pictures. Without one they stay pictures. */
  pictureReader?: PictureReader;
  /** Tries pages of the tutor's out of sight. Only the desktop app has windows for it. */
  pageTryer?: PageTryer;
  agyOptions?: AgyAcpAdapterOptions;
  claudeOptions?: ClaudeCodeAdapterOptions;
  codexOptions?: CodexAppServerAdapterOptions;
  opencodeOptions?: OpenCodeAdapterOptions;
  /** Test-only: replace the vendor install scripts and CLIs the setup service runs. */
  setupOptions?: Partial<Omit<ProviderSetupServiceOptions, 'emit'>>;
  /** Test-only: a LibreOffice from nowhere. */
  officeOptions?: Partial<OfficeAppOptions>;
  /** Test-only injection hook for substituting fake adapters in Vitest suites. */
  adapterOverrides?: Partial<Record<import('@fairuz/contracts').ProviderId, ProviderAdapter>>;
  sandboxRunner?: PythonSandboxRunner;
  /** Starts another server in the place of this one. Only the desktop app can. */
  restart?: () => void;
  /** Why this start could not put a backup in place. */
  restoreError?: unknown;
  /** For the folders of plugins that are removed. Only the desktop app has one. */
  trash?: Trash;
  /** Starts without the plugins from outside. */
  withoutAddedPlugins?: boolean;
  /** One that was ready stopped, and Fairuz went on. */
  isServerAgain?: boolean;
  /** Fairuz runs without them until it starts again, or not any more. */
  onPluginsPaused?: (isPaused: boolean) => void;
  /** Test-only: other plugins than those that come with Fairuz. */
  plugins?: readonly PluginManifest[];
  /**
   * Internal escape hatch ONLY for isolated non-agy unit tests when explicitly opted in.
   * Production code never sets this; `/tmp` is refused: Antigravity's sandbox leaves it open for writing.
   */
  allowTmpForTests?: boolean;
}

export interface RunningFairuzServer {
  httpUrl: string;
  wsUrl: string;
  mcpUrl: string;
  port: number;
  sessionToken: string;
  serverVersion: string;
  paths: FairuzStoragePaths;
  db: FairuzDatabase;
  library: LibraryService;
  backups: BackupService;
  profile: ProfileService;
  skills: SkillLoader;
  tools: FairuzToolExecutor;
  addedPlugins: AddedPlugins;
  mcp: FairuzMcpServer;
  providers: ProviderManager;
  setup: ProviderSetupService;
  quizzes: QuizService;
  work: WorkService;
  guided: GuidedReadingService;
  marginNotes: MarginNotes;
  mistakes: MistakeService;
  ownWords: OwnWords;
  /** What a restart would interrupt, for whoever is about to restart the app. */
  activity: () => ServerActivity;
  /**
   * Safe to call twice. `waitForClientsMs`: how long connected windows may take to go away first. A
   * socket closes only after everything sent on it was handled, so a closing window's last saves
   * are kept. The rest takes 4 s at most, plus the few pages it may be reading for search: the
   * desktop shell force-kills a server that takes longer than 10 s in all.
   */
  close: (options?: { waitForClientsMs?: number }) => Promise<void>;
}

/** On shutdown, the most any one listener or the sandbox may take to close. */
const CLOSE_WAIT_MS = 400;
/** A window that hears of a restore leaves at once. */
const WAIT_FOR_LEAVING_MS = 1_000;
/** On macOS, setting LibreOffice up has a disk image to close. */
const OFFICE_STOP_WAIT_MS = 2_000;
/** Windows kills through another program, which has to start first and dies with the server. */
const LAST_KILL_WAIT_MS = process.platform === 'win32' ? 1000 : 400;

const DEFAULT_ALLOWED_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173'];

/** A chat with its messages, captures and composer queue, as `threads.get` returns it. */
function buildThreadDetail(db: FairuzDatabase, threadId: string): ThreadDetailResult | null {
  const thread = db.getThread(threadId);
  if (!thread) return null;
  return ThreadDetailResultSchema.parse({
    thread,
    messages: db.listMessages(thread.id),
    captures: db.listCrops({ projectId: thread.projectId, threadId: thread.id }),
    queuedCaptureIds: db.listQueuedCaptureIds(thread.id),
  });
}

function pluginItemDetail(db: FairuzDatabase, item: PluginItem): PluginItemDetail {
  return PluginItemDetailSchema.parse({ item, data: db.items.saved(item.id).data });
}

function rawDataToUtf8(data: RawData): string {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data).toString('utf8');
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function rejectUpgrade(socket: Duplex, statusCode: number, message: string): void {
  socket.write(
    `HTTP/1.1 ${statusCode} ${message}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${message}`,
  );
  socket.destroy();
}

type TryPage = (input: TryPageRequest, signal: AbortSignal) => Promise<PageTryResult | null>;

async function dispatchRpcRequest(
  ctx: {
    db: FairuzDatabase;
    library: LibraryService;
    backups: BackupService;
    profile: ProfileService;
    skills: SkillLoader;
    tools: FairuzToolExecutor;
    paths: FairuzStoragePaths;
    providers: ProviderManager;
    questions: PluginQuestions;
    addedPlugins: AddedPlugins;
    setup: ProviderSetupService;
    quizzes: QuizService;
    days: DaysService;
    work: WorkService;
    takenQuizzes: TakenQuizzes;
    guided: GuidedReadingService;
    marginNotes: MarginNotes;
    mistakes: MistakeService;
    ownWords: OwnWords;
    activity: () => ServerActivity;
    broadcastEvent: (event: RpcServerEvent) => void;
    /** The one that asks. */
    window: ToolWindow;
    /** Has a page of the tutor's at an address of its own from here on. */
    showPage: (page: ShowPageInput) => string;
    /** Null without the desktop app. */
    tryPage: TryPage | null;
    /** Those that are running, by the window's name for them. */
    pageTries: Map<string, AbortController>;
  },
  request: RpcRequest,
): Promise<RpcResponse> {
  switch (request.method) {
    case 'health.ping': {
      const result = HealthPingResultSchema.parse({
        status: 'ok',
        serverVersion: SERVER_VERSION,
        sqliteVersion: ctx.db.sqliteVersion,
        fts5Available: ctx.db.fts5Available,
        timestamp: new Date().toISOString(),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'health.activity': {
      const result = ServerActivitySchema.parse(ctx.activity());
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.list': {
      const result = ProjectsListResultSchema.parse({ projects: ctx.db.listProjects() });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.create': {
      const project = ctx.db.createProject(request.params);
      const result = ProjectsCreateResultSchema.parse({ project });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.get': {
      const project = ctx.db.getProject(request.params.projectId);
      const result = ProjectsGetResultSchema.parse({ project });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.markOpened': {
      const project = ctx.db.markProjectOpened(request.params.projectId);
      const result = ProjectsGetResultSchema.parse({ project });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.update': {
      const { projectId, basedOn, ...changes } = request.params;
      const before = basedOn && ctx.db.getProject(projectId);
      if (
        before &&
        Object.entries(basedOn).some(([key, text]) => before[key as keyof typeof basedOn] !== text)
      ) {
        throw userError('project_text_changed', {}, 'The text changed since it was opened');
      }
      const project = ctx.db.updateProject(projectId, changes);
      if (!project) throw userError('project_not_found', {}, `Project not found: ${projectId}`);
      ctx.broadcastEvent({ kind: 'project.updated', project });
      const result = ProjectsUpdateResultSchema.parse({ project });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.startSetup': {
      const result = ProjectsStartSetupResultSchema.parse(
        await ctx.providers.startProjectSetup(request.params),
      );
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.reviewSetup': {
      const turn = await ctx.providers.reviewProjectSetup(request.params);
      const result = ProjectsReviewSetupResultSchema.parse({ turnId: turn?.turnId ?? null });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.acceptSetup': {
      const { project, renamed, threadId } = ctx.db.acceptSetup(request.params);
      ctx.providers.stopSetupReview(threadId);
      ctx.broadcastEvent({ kind: 'project.updated', project });
      for (const resource of renamed) ctx.broadcastEvent({ kind: 'resource.updated', resource });
      const result = ProjectsUpdateResultSchema.parse({ project });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.contents': {
      const { projectId } = request.params;
      const contents = ctx.db.projectContents(projectId);
      if (!contents) throw userError('project_not_found', {}, `Project not found: ${projectId}`);
      const result = ProjectsContentsResultSchema.parse({ contents });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.overview': {
      const overview = projectOverview(ctx.db, request.params.projectId);
      const result = ProjectsOverviewResultSchema.parse({ overview });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.delete': {
      const { projectId } = request.params;
      await ctx.providers.closeProject(projectId, () => ctx.library.deleteProject(projectId));
      ctx.broadcastEvent({ kind: 'project.deleted', projectId });
      const result = ProjectsDeleteResultSchema.parse({ projectId });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.rename': {
      const { resourceId, title } = request.params;
      const resource = ctx.db.renameResource(resourceId, title);
      if (!resource) throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
      ctx.broadcastEvent({ kind: 'resource.updated', resource });
      const result = ResourceMutationResultSchema.parse({ resource });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.setAbout': {
      const { resourceId, about } = request.params;
      const resource = ctx.db.setAboutFile(resourceId, about);
      if (!resource) throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
      ctx.broadcastEvent({ kind: 'resource.updated', resource });
      const result = ResourceMutationResultSchema.parse({ resource });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.contents': {
      const { resourceId } = request.params;
      const contents = ctx.db.resourceContents(resourceId);
      if (!contents) throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
      const result = ResourceContentsResultSchema.parse({ contents });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.delete': {
      const { resourceId } = request.params;
      const resource = ctx.db.getResource(resourceId);
      if (!resource) throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
      ctx.library.deleteResource(resourceId);
      ctx.broadcastEvent({
        kind: 'resource.deleted',
        projectId: resource.projectId,
        resourceId,
      });
      const result = ResourceDeleteResultSchema.parse({ resourceId });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.list': {
      const resources = ctx.db.listResources(request.params.projectId);
      const result = ResourcesListResultSchema.parse({ resources });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.sameAs': {
      const path = ctx.library.givenFiles.take(request.params.fileId);
      const result = SameResourcesResultSchema.parse(await ctx.library.sameAs(path));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.import': {
      const { fileId, ...input } = request.params;
      const sourcePath = fileId ? ctx.library.givenFiles.take(fileId) : undefined;
      const resource = await ctx.library.importResource({ ...input, sourcePath });
      const result = ResourceMutationResultSchema.parse({ resource });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.importImages': {
      const resource = await ctx.library.importImages(request.params);
      const result = ResourceMutationResultSchema.parse({ resource });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.importWebPage': {
      const resource = await ctx.library.importWebPage(request.params);
      const result = ResourceMutationResultSchema.parse({ resource });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'uploads.discard': {
      ctx.library.uploads.discard(request.params.uploadIds);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'backup.state':
    case 'backup.save':
    case 'backup.restore':
    case 'backup.goBack':
    case 'backup.deleteSetAside':
    case 'backup.stop': {
      const { backups } = ctx;
      const { givenFiles } = ctx.library;
      const state = await (() => {
        switch (request.method) {
          case 'backup.state':
            return backups.state;
          case 'backup.save':
            return backups.save(givenFiles.take(request.params.fileId, 'save'));
          case 'backup.restore':
            return backups.restore(givenFiles.see(request.params.fileId));
          case 'backup.goBack':
            return backups.goBack(request.params.id);
          case 'backup.deleteSetAside':
            return backups.deleteSetAside(request.params.id);
          case 'backup.stop':
            return backups.stop();
        }
      })();
      const result = BackupResultSchema.parse({ state });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'backup.look': {
      const { givenFiles } = ctx.library;
      const path = givenFiles.take(request.params.fileId);
      const about = await ctx.backups.look(path);
      const result = BackupLookResultSchema.parse({
        found: about && { about, fileId: givenFiles.give(path) },
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'office.status':
    case 'office.setUp':
    case 'office.stopSetup':
    case 'office.remove': {
      const { office } = ctx.library;
      const state = await {
        'office.status': () => office.state(),
        'office.setUp': () => office.setUp(),
        'office.stopSetup': () => office.stopSetup(),
        'office.remove': () => office.remove(),
      }[request.method]();
      const result = OfficeResultSchema.parse({ state });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.findMatches': {
      const { resourceId, pageNum, query } = request.params;
      const result = ResourceSpotsResultSchema.parse({
        spots: await ctx.library.findSearchMatches(resourceId, pageNum, query),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.readPages': {
      const state = ctx.db.getReadPagesState(request.params.resourceId);
      const result = ReadPagesStateSchema.parse(state);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.readPageWords': {
      const { resourceId, pageNums } = request.params;
      const pages = ctx.db.getReadPages(resourceId, pageNums);
      const result = ResourceReadPageWordsResultSchema.parse({ pages });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'search.project': {
      const { projectId, query } = request.params;
      const { plugins } = ctx.tools;
      const result = ProjectSearchResultSchema.parse(
        searchProject(ctx.db, projectId, query, (type) => plugins.isReadable(type)),
      );
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'search.pages': {
      const { query, ...scope } = request.params;
      const result = PdfPageHitsSchema.parse(searchPdfPages(ctx.db, scope, query));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'search.recent': {
      const result = SearchRecentResultSchema.parse({
        items: listRecentItems(ctx.db, request.params.projectId),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'crops.list': {
      const crops = ctx.db.listCrops({ ...request.params, kind: 'all' });
      const result = CropsListResultSchema.parse({ crops });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'crops.sentences': {
      const { projectId } = request.params;
      const sentences = await highlightSentences(ctx.db, ctx.library.texts, projectId);
      const result = CropsSentencesResultSchema.parse({ sentences });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'crops.create': {
      const created = await ctx.library.createCapture(request.params);
      const result = CropsCreateResultSchema.parse(created);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'crops.attachToThread': {
      const crop = ctx.db.getCrop(request.params.cropId);
      if (!crop)
        throw userError('highlight_not_found', {}, `Crop not found: ${request.params.cropId}`);
      const thread = ctx.db.getThread(request.params.threadId);
      if (!thread)
        throw userError('chat_not_found', {}, `Thread not found: ${request.params.threadId}`);
      if (crop.projectId !== thread.projectId) {
        throw new Error(`Crop ${crop.id} and thread ${thread.id} belong to different projects`);
      }
      await ctx.library.attachCapture(crop, thread.id, request.params);
      const result = CropsCreateResultSchema.parse({
        crop: ctx.db.getCrop(crop.id),
        thread: ctx.db.getThread(thread.id),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'crops.setPicture': {
      const { cropId, threadId, picture } = request.params;
      const inThread = () => {
        const thread = ctx.db.getThread(threadId);
        if (!thread) throw userError('chat_not_found', {}, `Thread not found: ${threadId}`);
        const crop = ctx.db
          .listCrops({ projectId: thread.projectId, threadId })
          .find((c) => c.id === cropId);
        if (!crop) throw userError('highlight_not_found', {}, `Crop not in this chat: ${cropId}`);
        return crop;
      };
      if (inThread().captureKind === 'crop' && !picture) {
        throw new Error('An area is its picture');
      }
      const refuseIfSent = () => {
        if (ctx.db.listMessages(threadId).some((m) => m.captureIds.includes(cropId))) {
          throw userError('capture_already_sent', {}, 'This was already sent in the chat.');
        }
      };
      refuseIfSent();
      const saved = ctx.db.getCrop(cropId);
      if (picture && saved) await ctx.library.addPicture(saved);
      // The message may have gone out while the picture was drawn: it keeps what it was sent with.
      refuseIfSent();
      ctx.db.setThreadCapturePicture(threadId, cropId, picture);
      const result = CropsSetPictureResultSchema.parse({ crop: inThread() });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'crops.detachFromThread': {
      const { cropId, threadId } = request.params;
      const crop = ctx.db.getCrop(cropId);
      if (!crop) throw userError('highlight_not_found', {}, `Crop not found: ${cropId}`);
      const thread = ctx.db.getThread(threadId);
      if (!thread) throw userError('chat_not_found', {}, `Thread not found: ${threadId}`);
      const sent = ctx.db.listMessages(threadId).some((m) => m.captureIds.includes(cropId));
      if (sent && !ctx.db.listQueuedCaptureIds(threadId).includes(cropId)) {
        throw userError(
          'capture_already_sent',
          {},
          'This was already sent in the chat, so it cannot be removed from it.',
        );
      }
      // Sent before and waiting to go again: only the second time is called off.
      if (sent) ctx.db.unqueueCaptures(threadId, [cropId]);
      const leftPage = !sent && ctx.db.detachCropFromThread(cropId, threadId).leftPage;
      const result = CropsDetachResultSchema.parse({
        cropId,
        crop: leftPage ? null : ctx.db.getCrop(cropId),
        thread: ctx.db.getThread(threadId),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'ink.list': {
      const { resourceId } = request.params;
      if (!ctx.db.getResource(resourceId)) {
        throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
      }
      const result = InkListResultSchema.parse({ strokes: ctx.db.ink.list(resourceId) });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'ink.change': {
      const { resourceId, from, add, remove } = request.params;
      const { projectId } = await ctx.library.changeInk(resourceId, { add, remove });
      ctx.broadcastEvent({ kind: 'ink.changed', projectId, resourceId, from, add, remove });
      const result = InkChangeResultSchema.parse({ saved: true });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'tutorDrawings.list': {
      const { resourceId } = request.params;
      if (!ctx.db.getResource(resourceId)) {
        throw userError('resource_not_found', {}, `Resource not found: ${resourceId}`);
      }
      const drawings = ctx.db.tutorDrawings.list(resourceId);
      const result = TutorDrawingsResultSchema.parse({ drawings });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'tutorDrawings.change': {
      const { drawingIds, to } = request.params;
      const drawings = ctx.db.tutorDrawings.change(drawingIds, to);
      for (const resourceId of new Set(drawings.map((drawing) => drawing.resourceId))) {
        const { projectId } = ctx.db.getResource(resourceId)!;
        ctx.broadcastEvent({ kind: 'tutorDrawings.changed', projectId, resourceId });
      }
      const result = TutorDrawingsResultSchema.parse({ drawings });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'crops.changeMarks': {
      const { cropIds, to } = request.params;
      const changed = await ctx.library.changeMarks(cropIds, to);
      ctx.marginNotes.marksChanged(changed, to);
      for (const { projectId, resourceId } of new Map(
        changed.map((crop) => [crop.resourceId, crop]),
      ).values()) {
        ctx.broadcastEvent({ kind: 'crops.changed', projectId, resourceId });
      }
      const result = CropsChangeMarksResultSchema.parse({
        crops: ctx.db.listShownCrops(cropIds),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'crops.delete': {
      const crop = ctx.db.getCrop(request.params.cropId);
      if (!crop)
        throw userError('highlight_not_found', {}, `Crop not found: ${request.params.cropId}`);
      const outcome = ctx.library.removeHighlight(crop, { keepNote: request.params.keepNote });
      if (outcome.deletedNotePageId) {
        ctx.broadcastEvent({
          kind: 'notePage.deleted',
          projectId: crop.projectId,
          notePageId: outcome.deletedNotePageId,
          cropId: crop.id,
        });
      } else if (outcome.detachedNotePageId) {
        const detached = ctx.db.getNotePage(outcome.detachedNotePageId);
        if (detached) {
          ctx.broadcastEvent({
            kind: 'notePage.saved',
            projectId: detached.projectId,
            notePage: detached,
          });
        }
      }
      const result = CropsDeleteResultSchema.parse({
        cropId: crop.id,
        left: outcome.left,
        deletedNotePageId: outcome.deletedNotePageId,
        detachedNotePageId: outcome.detachedNotePageId,
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'interactive.show': {
      const result = ShowPageResultSchema.parse({ address: ctx.showPage(request.params) });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'interactive.try': {
      const { tryId } = request.params;
      const stop = new AbortController();
      ctx.pageTries.set(tryId, stop);
      try {
        const tried = (await ctx.tryPage?.(request.params, stop.signal)) ?? null;
        const result = TryPageResultSchema.parse({ result: tried });
        return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
      } finally {
        ctx.pageTries.delete(tryId);
      }
    }
    case 'interactive.stopTrying': {
      ctx.pageTries.get(request.params.tryId)?.abort();
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'pluginItems.list': {
      const items = ctx.db.items.list(request.params.projectId);
      const result = PluginItemsListResultSchema.parse({ items });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.ofPlugin': {
      const { pluginId, withData } = request.params;
      const result = PluginItemsOfResultSchema.parse({
        items: ctx.db.items.ofPlugin(pluginId).map((item) => ({
          item,
          data: withData ? ctx.db.items.saved(item.id).data : null,
        })),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.ownData': {
      const own = ctx.db.items.ownData(request.params.pluginId);
      const result = OwnDataResultSchema.parse({ own: own && pluginItemDetail(ctx.db, own) });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.saveOwnData': {
      const { pluginId, content } = request.params;
      const result = PluginItemResultSchema.parse({
        item: ctx.db.items.saveOwnData(pluginId, content),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.create': {
      const item = ctx.db.items.create(request.params);
      const result = PluginItemResultSchema.parse({ item });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.createInNote': {
      const item = ctx.db.items.createInNote(request.params);
      const result = PluginItemResultSchema.parse({ item });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.claimInNote': {
      const result = ClaimPluginItemResultSchema.parse(ctx.db.items.claimInNote(request.params));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.copy': {
      const item = ctx.db.items.copy(request.params);
      ctx.takenQuizzes.copied(request.params.itemId, item.id);
      const result = PluginItemResultSchema.parse({ item });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.get': {
      const item = ctx.db.items.get(request.params.itemId);
      if (!item) {
        throw userError('plugin_item_not_found', {}, `Item not found: ${request.params.itemId}`);
      }
      const result = pluginItemDetail(ctx.db, item);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.update': {
      const { itemId, ...patch } = request.params;
      const updated = ctx.db.items.update(itemId, patch);
      if (!updated) {
        throw userError('plugin_item_not_found', {}, `Item not found: ${request.params.itemId}`);
      }
      ctx.library.removeUnreferencedDrawingFiles(updated.unusedFiles);
      const result = PluginItemResultSchema.parse({ item: updated.item });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.setTutorChange': {
      const done = ctx.db.items.setTutorChange(request.params);
      const answer =
        'later' in done ? done : { later: null, detail: pluginItemDetail(ctx.db, done.item) };
      const result = TutorChangeResultSchema.parse(answer);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.discard': {
      const { itemId, content } = request.params;
      const result = pluginItemDetail(ctx.db, ctx.db.items.discard(itemId, content));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.ask': {
      const text = await ctx.questions.ask(ctx.window, request.params);
      const result = AskTutorResultSchema.parse({ text });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginItems.stopAsking': {
      ctx.questions.stop(request.params.askId);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'pluginItems.delete': {
      const { itemId } = request.params;
      if (!ctx.db.items.delete(itemId)) {
        throw userError('plugin_item_not_found', {}, `Item not found: ${request.params.itemId}`);
      }
      const result = PluginItemsDeleteResultSchema.parse({ itemId });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'marginNotes.list': {
      const notes = ctx.marginNotes.list(request.params.projectId);
      const result = MarginNotesListResultSchema.parse({ notes });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'plugins.list': {
      const result = PluginsListResultSchema.parse(ctx.addedPlugins.list());
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'plugins.allowChanges': {
      ctx.addedPlugins.allowChanges(request.params);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'plugins.start': {
      await ctx.addedPlugins.backUpBeforeChanged(request.params);
      const result = StartPluginsResultSchema.parse(ctx.addedPlugins.start(request.params));
      // Only now it is known which of them are on.
      void ctx.marginNotes.lookEverywhere();
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'plugins.closed': {
      ctx.addedPlugins.closed();
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'plugins.failed': {
      ctx.addedPlugins.failed(request.params);
      // Nothing of one that did not load is there, its notes included.
      if (request.params.isLoading) void ctx.marginNotes.lookEverywhere();
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'plugins.turnOn': {
      await ctx.addedPlugins.turnOn(request.params);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'plugins.turnOff': {
      ctx.addedPlugins.turnOff(request.params.id);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'plugins.told': {
      ctx.addedPlugins.told(request.params);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'plugins.open': {
      const path = ctx.library.givenFiles.take(request.params.fileId);
      const result = OpenedPluginFileSchema.parse(ctx.addedPlugins.open(path));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'plugins.add': {
      const result = await ctx.addedPlugins.add(request.params.token);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'plugins.remove': {
      await ctx.addedPlugins.remove(request.params.id, request.params.withItems);
      void ctx.marginNotes.lookEverywhere();
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'plugins.saveAsFile': {
      ctx.addedPlugins.saveAsFile(request.params.id, ctx.paths.exportsDir);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'pluginTools.serve': {
      ctx.tools.pluginCalls.serve(ctx.window);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'pluginTools.save': {
      const { callId, ...made } = request.params;
      const saved = ctx.tools.pluginCalls.save(callId, made);
      const result = PluginToolSavedSchema.parse(
        'later' in saved ? saved : { later: null, ...saved },
      );
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'pluginTools.finish': {
      ctx.tools.pluginCalls.finish(request.params.callId, request.params.answer);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'notePages.list': {
      const notePages = ctx.db.listNotePages(request.params.projectId);
      const result = NotePagesListResultSchema.parse({ notePages });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.create': {
      const notePage = ctx.db.createNotePage(request.params);
      ctx.broadcastEvent({ kind: 'notePage.saved', projectId: notePage.projectId, notePage });
      const result = NotePageMutationResultSchema.parse({ notePage });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.ensureForCrop': {
      const outcome = ctx.db.ensureNotePageForCrop(request.params);
      if (outcome.created) {
        ctx.broadcastEvent({
          kind: 'notePage.saved',
          projectId: outcome.notePage.projectId,
          notePage: outcome.notePage,
        });
      }
      const { notePage, waits: addition } = outcome;
      if (addition) {
        const { projectId } = notePage;
        ctx.broadcastEvent({ kind: 'notePage.addition_added', projectId, notePage, addition });
      }
      const result = EnsureNotePageForCropResultSchema.parse(outcome);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.detach': {
      const existing = ctx.db.getNotePage(request.params.notePageId);
      if (!existing)
        throw userError('note_not_found', {}, `Note page not found: ${request.params.notePageId}`);
      const notePage = ctx.db.detachNotePage(existing.id);
      if (!notePage)
        throw userError('note_not_found', {}, `Note page not found: ${request.params.notePageId}`);
      ctx.broadcastEvent({ kind: 'notePage.saved', projectId: notePage.projectId, notePage });
      const result = NotePageMutationResultSchema.parse({ notePage });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.get': {
      const detail = ctx.db.getNotePageDetail(request.params.notePageId);
      if (!detail)
        throw userError('note_not_found', {}, `Note page not found: ${request.params.notePageId}`);
      const result = NotePageDetailResultSchema.parse(detail);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.texts': {
      const { projectId, notePageIds } = request.params;
      const asked = ctx.db
        .listNotePages(projectId)
        .filter(({ id }) => !notePageIds || notePageIds.includes(id));
      const result = NotePageTextsResultSchema.parse({
        notes: asked.map(({ id }) => ({ id, markdown: noteText(ctx.db, id) })),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.additions': {
      if (!ctx.db.getNotePage(request.params.notePageId)) {
        throw userError('note_not_found', {}, `Note page not found: ${request.params.notePageId}`);
      }
      const additions = ctx.db.listNoteAdditionsToShow(request.params.notePageId);
      const result = NoteAdditionsResultSchema.parse({ additions });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.applyAdditions': {
      const applied = ctx.db.applyNoteAdditions(request.params);
      if (!applied)
        throw userError('note_not_found', {}, `Note page not found: ${request.params.notePageId}`);
      const result = ApplyNoteAdditionsResultSchema.parse(applied);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.before': {
      const versions = ctx.db.listNotesBefore(request.params.notePageId);
      const result = NotesBeforeResultSchema.parse({ versions });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.beforeText': {
      const { notePageId, id } = request.params;
      const before = ctx.db.getNoteBefore(notePageId, id);
      if (!before) throw userError('note_not_found', {}, `No version of the note: ${id}`);
      const result = NoteBeforeTextResultSchema.parse(before);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.settleChanges': {
      ctx.db.settleNoteChanges(request.params);
      const { notePageId } = request.params;
      const result = SettleNoteChangesResultSchema.parse({ notePageId });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.update': {
      const { notePageId, ...patch } = request.params;
      const notePage = ctx.db.updateNotePage(notePageId, patch);
      if (!notePage) throw userError('note_not_found', {}, `Note page not found: ${notePageId}`);
      if (patch.title !== undefined) {
        ctx.broadcastEvent({ kind: 'notePage.saved', projectId: notePage.projectId, notePage });
      }
      const result = NotePageMutationResultSchema.parse({ notePage });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'notePages.delete': {
      const existing = ctx.db.getNotePage(request.params.notePageId);
      if (!existing)
        throw userError('note_not_found', {}, `Note page not found: ${request.params.notePageId}`);
      ctx.db.deleteNotePage(existing.id);
      ctx.broadcastEvent({
        kind: 'notePage.deleted',
        projectId: existing.projectId,
        notePageId: existing.id,
        cropId: existing.anchor?.cropId ?? null,
      });
      const result = NotePagesDeleteResultSchema.parse({
        notePageId: existing.id,
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.list': {
      const threads = ctx.db.listThreads(request.params);
      const result = ThreadsListResultSchema.parse({ threads });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.create': {
      const origin = request.params.sideChat;
      if (origin) {
        // A side chat branches from a tutor reply in another chat of the same project.
        const parent = ctx.db.getThread(origin.parentThreadId);
        if (!parent || parent.projectId !== request.params.projectId) {
          throw userError('chat_not_found', {}, `Chat not found: ${origin.parentThreadId}`);
        }
        const reply = ctx.db
          .listMessages(parent.id)
          .find((m) => m.id === origin.parentMessageId && m.role === 'assistant');
        if (!reply)
          throw userError(
            'message_not_found',
            {},
            `Tutor reply not found: ${origin.parentMessageId}`,
          );
      }
      const thread = ctx.db.createThread(request.params);
      const result = ThreadMutationResultSchema.parse({ thread });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.get': {
      const result = buildThreadDetail(ctx.db, request.params.threadId);
      if (!result)
        throw userError('chat_not_found', {}, `Thread not found: ${request.params.threadId}`);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.update': {
      const { threadId, title, pinned, ai } = request.params;
      if (ai) ctx.db.setThreadAi(threadId, ai);
      const isMore = title !== undefined || pinned !== undefined;
      const thread = isMore
        ? ctx.db.updateThread(threadId, { title, pinned })
        : ctx.db.getThread(threadId);
      if (!thread)
        throw userError('chat_not_found', {}, `Thread not found: ${request.params.threadId}`);
      const result = ThreadMutationResultSchema.parse({ thread });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.delete': {
      const thread = ctx.db.getThread(request.params.threadId);
      if (!thread)
        throw userError('chat_not_found', {}, `Thread not found: ${request.params.threadId}`);
      await ctx.providers.cancelTurnsForThread(thread.id);
      ctx.db.deleteThread(thread.id);
      ctx.broadcastEvent({
        kind: 'thread.deleted',
        projectId: thread.projectId,
        threadId: thread.id,
      });
      const result = ThreadDeleteResultSchema.parse({ threadId: thread.id });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.sendMessage': {
      const activeView = await ctx.library.asToldToTutor(request.params.activeView);
      const sent = await ctx.providers.sendMessage({ ...request.params, activeView });
      const result = ThreadSendMessageResultSchema.parse(sent);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.retryTurn':
    case 'threads.editMessage':
    case 'threads.regenerateReply': {
      const activeView = await ctx.library.asToldToTutor(request.params.activeView);
      const started =
        request.method === 'threads.retryTurn'
          ? await ctx.providers.retryTurn({ ...request.params, activeView })
          : request.method === 'threads.editMessage'
            ? await ctx.providers.editMessage({ ...request.params, activeView })
            : await ctx.providers.regenerateReply({ ...request.params, activeView });
      const detail = buildThreadDetail(ctx.db, request.params.threadId);
      if (!detail)
        throw userError('chat_not_found', {}, `Thread not found: ${request.params.threadId}`);
      const result = ThreadTurnRestartResultSchema.parse({ ...started, detail });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.remember': {
      const { threadId, messageId, answer } = request.params;
      const { message, project } = answerSuggestion(ctx, { threadId, messageId, answer });
      if (project) ctx.broadcastEvent({ kind: 'project.updated', project });
      ctx.broadcastEvent({ kind: 'thread.message_saved', threadId, message });
      const result = ThreadsRememberResultSchema.parse({ message });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'threads.cancelTurn': {
      const cancelled = await ctx.providers.cancelTurn(
        request.params.threadId,
        request.params.turnId,
      );
      const result = ThreadCancelTurnResultSchema.parse({ cancelled });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'providers.list': {
      const listed = await ctx.providers.listProviders({ recheck: request.params.recheck });
      const result = ProvidersListResultSchema.parse({
        ...listed,
        providers: listed.providers.map((provider) => ({
          ...provider,
          setup: isSetupProviderId(provider.id) ? ctx.setup.support(provider.id) : null,
        })),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'providers.listModels': {
      const models = await ctx.providers.listProviderModels(request.params.providerId, {
        forceRefresh: request.params.forceRefresh,
      });
      const result = ProviderModelsResultSchema.parse(models);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'providers.setupStatus': {
      const result = ProviderSetupStatusResultSchema.parse({ states: ctx.setup.list() });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'providers.uninstallAll': {
      await ctx.setup.uninstallAll();
      const result = ProviderSetupStatusResultSchema.parse({ states: ctx.setup.list() });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'providers.install':
    case 'providers.signIn':
    case 'providers.signOut':
    case 'providers.uninstall':
    case 'providers.submitSignInCode':
    case 'providers.cancelSetup': {
      const { providerId } = request.params;
      const state =
        request.method === 'providers.install'
          ? await ctx.setup.install(providerId)
          : request.method === 'providers.signIn'
            ? await ctx.setup.signIn(providerId)
            : request.method === 'providers.signOut'
              ? await ctx.setup.signOut(providerId)
              : request.method === 'providers.uninstall'
                ? ctx.setup.uninstall(providerId)
                : request.method === 'providers.submitSignInCode'
                  ? ctx.setup.submitSignInCode(providerId, request.params.code)
                  : ctx.setup.cancel(providerId);
      const result = ProviderSetupResultSchema.parse({ state });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'providers.respondPermission': {
      const settled = ctx.providers.respondPermission(request.params);
      const result = ProvidersRespondPermissionResultSchema.parse({ settled });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'settings.get': {
      const settings = ctx.db.getAppSettings();
      const result = AppSettingsResultSchema.parse({ settings });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'settings.update': {
      const settings = ctx.db.updateAppSettings(request.params);
      if (request.params.plugins) {
        void ctx.marginNotes.lookEverywhere();
        // Of a plugin that is on again, quizzes can have been taken meanwhile.
        ctx.takenQuizzes.look();
      }
      const result = AppSettingsResultSchema.parse({ settings });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.getManifest': {
      const manifest = await ctx.library.getResourceManifest(request.params.resourceId, {
        maxFallbackPages: request.params.maxFallbackPages,
      });
      const result = ResourceManifestResultSchema.parse({ manifest });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.recordReading': {
      const { resourceId, pageNum, seconds } = request.params;
      const result = ResourceRecordViewResultSchema.parse({
        recorded: ctx.db.recordReading(resourceId, pageNum, seconds),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.recordView': {
      const { resourceId, pageNum } = request.params;
      const result = ResourceRecordViewResultSchema.parse({
        recorded: ctx.db.recordResourceView(resourceId, pageNum),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.openedPages': {
      const pages = ctx.db.readingTime(request.params.resourceId).map(({ pageNum }) => pageNum);
      const result = ResourceOpenedPagesResultSchema.parse({ pages });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.pageLabels': {
      const labels = ctx.db.getPageLabels(request.params.resourceId);
      const result = ResourcePageLabelsResultSchema.parse({
        labels: hasOwnNumbering(labels) ? labels : [],
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.findPassage': {
      const { resourceId, mark, takesFirst } = request.params;
      const place = await ctx.library.findMark(resourceId, mark, { takesFirst });
      const result = ResourceSpotsResultSchema.parse({
        spots: 'spot' in place ? [place.spot.spot] : [],
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.checkPassages': {
      const { resourceId, marks } = request.params;
      const result = ResourceCheckPassagesResultSchema.parse({
        problems: await ctx.library.checkPassages(resourceId, marks),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.pageTexts': {
      const { resourceId, pageNums } = request.params;
      const result = ResourcePageTextsResultSchema.parse({
        pages: await ctx.library.textsOfPages(resourceId, pageNums),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.readingText': {
      const text = await ctx.library.texts.read(request.params.resourceId);
      const result = ResourceReadingTextResultSchema.parse({ text });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'resources.findInText': {
      const { resourceId, query } = request.params;
      const text = await ctx.library.texts.open(resourceId);
      const result = ResourceFindInTextResultSchema.parse(
        text?.file.find(query) ?? { places: [], more: false },
      );
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'artifacts.list': {
      const artifacts = ctx.db.listArtifacts(request.params);
      const result = ArtifactsListResultSchema.parse({ artifacts });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'artifacts.get': {
      const artifact = ctx.db.getArtifact(request.params.artifactId);
      const result = ArtifactGetResultSchema.parse({ artifact });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'artifacts.save': {
      if (request.params.primitive === 'mistake') {
        throw new Error('The page of a mistake is written by the tutor');
      }
      const artifact = ctx.db.saveArtifact(request.params);
      ctx.broadcastEvent({ kind: 'artifact.saved', projectId: artifact.projectId, artifact });
      const result = ArtifactMutationResultSchema.parse({ artifact });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'artifacts.update': {
      const { artifactId, payload } = request.params;
      if (payload && mistakeOf(ctx.db.getArtifact(artifactId))) {
        throw new Error('The page of a mistake is changed with mistakes.checkWords and .recall');
      }
      const artifact = ctx.db.updateArtifact(request.params);
      if (!artifact) {
        throw userError(
          'artifact_not_found',
          {},
          `Artifact not found: ${request.params.artifactId}`,
        );
      }
      ctx.broadcastEvent({ kind: 'artifact.saved', projectId: artifact.projectId, artifact });
      const result = ArtifactMutationResultSchema.parse({ artifact });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'days.listFree': {
      const { freeDays } = ctx.days.now(request.params.today);
      const result = DaysListFreeResultSchema.parse({ freeDays });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'days.keepFree': {
      const { days, isFree, cameWith, today: windowDay } = request.params;
      const change = isFree ? { free: days } : { use: days };
      const result = DaysKeepFreeResultSchema.parse(
        ctx.days.change(change, { cameWith, windowDay }),
      );
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'work.list': {
      const result = WorkListResultSchema.parse({ places: ctx.work.list() });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'work.open': {
      const result = WorkOpenResultSchema.parse(ctx.work.open(request.params));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'work.greet': {
      const result = GreetResultSchema.parse(await ctx.providers.greetWork(request.params));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'work.handIn': {
      const result = WorkPlaceResultSchema.parse({ place: ctx.work.handIn(request.params) });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'work.recordTime': {
      ctx.work.recordTime(request.params);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'work.finish': {
      const result = WorkFinishResultSchema.parse({ place: ctx.work.finish(request.params) });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'work.takenQuizzes': {
      const quizzes = ctx.takenQuizzes.waiting(request.params);
      const result = TakenQuizzesResultSchema.parse({ quizzes });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'work.countQuizzes': {
      const { itemId, quizzes } = request.params;
      const result = WorkListResultSchema.parse({
        places: ctx.takenQuizzes.count(itemId, quizzes),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'work.renewParts': {
      const { itemId, parts, basedOnUpdatedAt } = request.params;
      ctx.db.items.renewParts(itemId, parts, basedOnUpdatedAt);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'guided.list': {
      const readings = ctx.guided.list(request.params.projectId);
      const result = GuidedListResultSchema.parse({ readings });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'guided.go': {
      const result = GuidedGoResultSchema.parse({ reading: ctx.guided.go(request.params) });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'guided.greet': {
      const result = GreetResultSchema.parse(
        await ctx.providers.greetGuidedReading(request.params),
      );
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'artifacts.delete': {
      const { artifactId, withAnswers } = request.params;
      const deleted = ctx.db.deleteArtifact(artifactId, { withAnswers });
      const result = ArtifactDeleteResultSchema.parse({ deleted });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'assessmentRuns.current': {
      const { projectId, artifactId, runId } = request.params;
      const outcome = ctx.quizzes.current(projectId, artifactId, runId);
      const result = AssessmentRunResultSchema.parse(outcome);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'assessmentRuns.start': {
      const run = ctx.quizzes.start(
        request.params.projectId,
        request.params.artifactId,
        request.params.itemIds,
      );
      const result = AssessmentRunResultSchema.parse({ run, attempts: [], history: [] });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'assessmentRuns.saveAnswers': {
      const run = ctx.quizzes.saveAnswers(
        request.params.runId,
        request.params.answers,
        request.params.elapsedSeconds,
      );
      const result = AssessmentRunResultSchema.parse({ run, attempts: [], history: [] });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'assessmentRuns.getSketch': {
      const { runId, itemId } = request.params;
      const result = AnswerSketchResultSchema.parse({
        sketch: ctx.quizzes.getSketch(runId, itemId),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'assessmentRuns.saveSketch': {
      const { runId, itemId, sketch } = request.params;
      ctx.quizzes.saveSketch(runId, itemId, sketch);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'assessmentRuns.sketchPictured': {
      const { runId, itemId, drawingId } = request.params;
      ctx.quizzes.sketchPictured(runId, itemId, drawingId);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'assessmentRuns.submit': {
      const outcome = ctx.quizzes.submit(request.params);
      const result = AssessmentRunResultSchema.parse(outcome);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'assessmentRuns.checkAnswer': {
      const run = ctx.quizzes.checkAnswer(request.params);
      const result = AssessmentRunResultSchema.parse({ run, attempts: [], history: [] });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'assessmentRuns.regrade': {
      const attempt = ctx.quizzes.regrade(request.params);
      const result = AttemptMutationResultSchema.parse({ attempt });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'topics.list': {
      const topics = ctx.db.topics.list(request.params.projectId);
      const result = TopicsListResultSchema.parse({ topics });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'topics.merge': {
      const { projectId, topicId, intoId } = request.params;
      ctx.db.topics.merge(projectId, topicId, intoId);
      ctx.broadcastEvent({ kind: 'topics.changed', projectId });
      const result = TopicsListResultSchema.parse({ topics: ctx.db.topics.list(projectId) });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'topics.separate': {
      const { projectId, topicId } = request.params;
      ctx.db.topics.separate(projectId, topicId);
      ctx.broadcastEvent({ kind: 'topics.changed', projectId });
      const result = TopicsListResultSchema.parse({ topics: ctx.db.topics.list(projectId) });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'topics.records': {
      const { projectId, names } = request.params;
      const result = TopicRecordsResultSchema.parse({
        records: ctx.db.topics.records(projectId, names),
      });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'mistakes.list': {
      const mistakes = ctx.mistakes.list(request.params.projectId);
      const result = MistakesListResultSchema.parse({ mistakes });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'mistakes.update': {
      const { mistakeId, resolved } = request.params;
      const mistake = ctx.mistakes.set(mistakeId, resolved, 'learner');
      const result = MistakeMutationResultSchema.parse({ mistake });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'mistakes.checkWords': {
      const result = MistakeWorkResultSchema.parse(ctx.ownWords.check(request.params));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'mistakes.recall': {
      const result = MistakeWorkResultSchema.parse(ctx.mistakes.recall(request.params));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'drawings.save': {
      const drawing = ctx.library.saveDrawing(request.params);
      const result = DrawingMutationResultSchema.parse({ drawing });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'drawings.eraseUnused': {
      const { waiting } = request.params;
      ctx.library.removeUnreferencedDrawingFiles(ctx.db.sweepUnreferencedDrawings({ waiting }));
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result: {} });
    }
    case 'profile.get': {
      const profile = ctx.profile.getProfile();
      const result = ProfileResultSchema.parse({ profile });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'profile.update': {
      const profile = ctx.profile.updateProfile(request.params.content, request.params.baseVersion);
      const result = ProfileResultSchema.parse({ profile });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'skills.list': {
      const { skills, warnings } = ctx.skills.list();
      // Also of plugins that are off, which the window leaves out: it knows of a switch at once.
      const all = [...skills, ...ctx.tools.plugins.aids];
      const result = SkillsListResultSchema.parse({ skills: all, warnings });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'projects.exportMarkdown': {
      const exported = exportProjectMarkdown(
        ctx.db,
        ctx.paths.exportsDir,
        request.params.projectId,
        request.params.writeToDisk && ctx.paths.dbPath !== ':memory:',
      );
      const result = ExportMarkdownResultSchema.parse(exported);
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
    case 'sandbox.runPython': {
      const runResult = await ctx.tools.runPython(request.params);
      const result = SandboxRunPythonResultSchema.parse({ result: runResult });
      return RpcResponseSchema.parse({ type: 'response', id: request.id, ok: true, result });
    }
  }
}

export async function createFairuzServer(
  options: FairuzServerOptions,
): Promise<RunningFairuzServer> {
  const paths = resolveStoragePaths({
    dataDir: options.dataDir,
    dbPath: options.dbPath,
    skillsDir: options.skillsDir,
    allowTmpForTests: options.allowTmpForTests,
  });
  const db = await openDatabase(paths.dbPath, {
    dataDir: paths.dataDir,
    onPhase: options.onStartupPhase,
  });
  try {
    return await serve(options, paths, db);
  } catch (err) {
    // Whoever tries again, or puts other data in its place, must find it closed.
    if (db.db.isOpen) db.close();
    throw err;
  }
}

async function serve(
  options: FairuzServerOptions,
  paths: FairuzStoragePaths,
  db: FairuzDatabase,
): Promise<RunningFairuzServer> {
  const pdfium = new PdfiumService();
  const office = new OfficeApp({
    dir: paths.officeDir,
    ...options.officeOptions,
    emit: (state) => broadcastEvent({ kind: 'office.updated', state }),
  });
  const { shell, webPageOpener, givenFiles, pictureReader } = options;
  const library = new LibraryService(
    db,
    paths,
    pdfium,
    shell,
    office,
    webPageOpener,
    givenFiles,
    pictureReader && {
      reader: pictureReader,
      onRead: ({ id, projectId }, pageNum) => {
        broadcastEvent({ kind: 'pages.read', projectId, resourceId: id });
        if (pageNum !== undefined) marginNotes.pageRead(projectId, id, pageNum);
        // It may be one that is looked at rather than read from now on.
        const resource = pageNum === undefined && db.getResource(id);
        if (resource) broadcastEvent({ kind: 'resource.updated', resource });
      },
    },
  );
  const backups = new BackupService(
    {
      db,
      library,
      paths,
      emit: (state) => broadcastEvent({ kind: 'backup.updated', state }),
      restart:
        options.restart &&
        // What a window still sends would reach the server that comes, which has other data.
        (() => void clientsGone(WAIT_FOR_LEAVING_MS).then(options.restart)),
    },
    options.restoreError,
  );
  const profile = new ProfileService(paths.profilePath, {
    persistToDisk: options.dbPath !== ':memory:',
  });

  const sessionToken = options.sessionToken ?? generateSessionToken();
  library.texts.useSecret(sessionToken);
  const interactivePages = new InteractivePages();
  const { pageTryer } = options;
  const pageTries = new Map<string, AbortController>();
  const showPage = (page: ShowPageInput) => {
    const { port } = httpServer.address() as AddressInfo;
    return `http://127.0.0.1:${port}${interactivePages.add(page)}`;
  };
  const tryPage: TryPage | null = pageTryer
    ? ({ steps, width, look, title, page, saved }, signal) => {
        const address = `${showPage({ title, page, saved })}?${lookQuery(look)}`;
        return pageTryer({ address, steps, width }, signal);
      }
    : null;
  const allowedOrigins = new Set(options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS);
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Set<WebSocket>();

  /** Until every window has gone, or for so long. */
  const clientsGone = async (longestMs: number): Promise<void> => {
    if (longestMs <= 0 || clients.size === 0) return;
    const gone = Array.from(clients, (ws) => new Promise((done) => ws.once('close', done)));
    await Promise.race([Promise.all(gone), sleep(longestMs, null, { ref: false })]);
  };

  const broadcastEvent = (event: RpcServerEvent) => {
    const envelope = RpcEventEnvelopeSchema.parse({ type: 'event', event });
    const serialized = JSON.stringify(envelope);
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  };

  db.items.onMoved = (projectId) => broadcastEvent({ kind: 'pluginItems.moved', projectId });
  db.forgetRemovedCrops();

  // Non-fatal background maintenance: a failure must never block startup; the next run retries.
  const runMaintenanceSweeps = () => {
    try {
      db.items.sweepOrphans();
      db.items.versions.prune();
      db.forgetOldNoteChanges();
      // Side chats opened but never written in are dropped after a day.
      db.deleteEmptySideChats(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    } catch (err) {
      console.warn('[fairuz] maintenance sweep failed:', err);
    }
  };

  // Sweep items that are in no note anymore (7-day retention) on startup and every 24 hours. Pictures
  // that nothing uses are for the window to ask for (`drawings.eraseUnused`).
  runMaintenanceSweeps();
  const sweepTimer = setInterval(runMaintenanceSweeps, 24 * 60 * 60 * 1000);
  sweepTimer.unref();

  const skills = new SkillLoader({
    skillsDir: paths.skillsDir,
    watch: options.watchSkills ?? true,
    onReload: (reloadedSkills) => {
      broadcastEvent({ kind: 'skills.reloaded', count: reloadedSkills.length });
    },
  });

  const days = new DaysService({
    db,
    onSaved: (freeDays) => broadcastEvent({ kind: 'freeDays.changed', freeDays }),
  });
  const work = new WorkService({
    db,
    // Those from outside can draw as well, and they are only known below.
    plugins: () => tools.plugins.all,
    onNoteSaved: (notePage) => {
      broadcastEvent({ kind: 'notePage.saved', projectId: notePage.projectId, notePage });
    },
    onPlaceSaved: (place) => broadcastEvent({ kind: 'work.saved', place }),
  });
  // Once all of the change is saved.
  db.items.onParts = (itemId) =>
    queueMicrotask(() => {
      work.itemChanged(itemId);
      takenQuizzes.itemChanged(itemId);
    });
  const takenQuizzes = new TakenQuizzes({
    db,
    work,
    today: days.today,
    onWaiting: () => broadcastEvent({ kind: 'work.quizTaken' }),
  });

  const guided = new GuidedReadingService({
    db,
    library,
    onSaved: (reading) => {
      broadcastEvent({ kind: 'guided.saved', reading });
    },
    onMarksChanged: (projectId, resourceId) => {
      broadcastEvent({ kind: 'crops.changed', projectId, resourceId });
    },
  });

  const marginNotes = new MarginNotes({
    db,
    library,
    onMarksChanged: (projectId, resourceId) => {
      broadcastEvent({ kind: 'crops.changed', projectId, resourceId });
    },
    onChanged: (projectId) => broadcastEvent({ kind: 'marginNotes.changed', projectId }),
  });
  db.items.onNotes = (projectId) => void marginNotes.look(projectId);

  const mistakes = new MistakeService({
    db,
    library,
    hasAid: (skillId) => tools.recipes().some(({ frontmatter }) => frontmatter.id === skillId),
    onMistakeSaved: (mistake) => {
      broadcastEvent({ kind: 'mistake.saved', projectId: mistake.projectId, mistake });
    },
    onArtifactSaved: (artifact) => {
      broadcastEvent({ kind: 'artifact.saved', projectId: artifact.projectId, artifact });
    },
  });

  const defaultSandboxRunner = options.sandboxRunner ? null : new PyodideSandboxRunner();
  const tools = new FairuzToolExecutor({
    db,
    paths,
    library,
    profile,
    work,
    guided,
    mistakes,
    skills,
    sandboxRunner: options.sandboxRunner ?? defaultSandboxRunner!,
    plugins: options.plugins,
    onArtifactSaved: (artifact) => {
      broadcastEvent({ kind: 'artifact.saved', projectId: artifact.projectId, artifact });
    },
    onResourceUpdated: (resource) => {
      broadcastEvent({ kind: 'resource.updated', resource });
    },
    onTopicsChanged: (projectId) => {
      broadcastEvent({ kind: 'topics.changed', projectId });
    },
    onCropSaved: (crop) => {
      broadcastEvent({
        kind: 'crop.saved',
        projectId: crop.projectId,
        resourceId: crop.resourceId,
        threadId: crop.threadId,
        crop,
      });
    },
    onMarksChanged: (projectId, resourceId) => {
      broadcastEvent({ kind: 'crops.changed', projectId, resourceId });
    },
    onTutorDrawingsChanged: (projectId, resourceId) => {
      broadcastEvent({ kind: 'tutorDrawings.changed', projectId, resourceId });
    },
    onNotePageSaved: (notePage) => {
      broadcastEvent({
        kind: 'notePage.saved',
        projectId: notePage.projectId,
        notePage,
      });
    },
    onNoteAdditionAdded: ({ projectId, notePage, addition }) => {
      broadcastEvent({
        kind: 'notePage.addition_added',
        projectId,
        notePage,
        addition,
      });
    },
    onItemOpenRequested: (request) => {
      broadcastEvent({ kind: 'item.open_requested', ...request });
    },
    onReacted: (reaction) => {
      broadcastEvent({ kind: 'tutor.reacted', ...reaction });
    },
  });

  const addedPlugins = new AddedPlugins({
    db,
    registry: tools.plugins,
    dir: paths.dbPath === ':memory:' ? null : paths.pluginsDir,
    appVersion: APP_VERSION,
    kitDir: paths.pluginKitDir,
    trash: options.trash ?? (async () => false),
    backUp: () => backUpForPlugins(db, paths.dbPath),
    isPaused: options.withoutAddedPlugins,
    isServerAgain: options.isServerAgain,
    onChanged: () => broadcastEvent({ kind: 'plugins.changed' }),
    onPaused: options.onPluginsPaused,
  });

  const mcp = new FairuzMcpServer(tools);

  const providers = new ProviderManager({
    db,
    paths,
    profileService: profile,
    systemLanguages: options.systemLanguages,
    toolExecutor: tools,
    mcpServer: mcp,
    work,
    guided,
    skillRecipe: (skillId) => {
      const isIt = ({ frontmatter, plugin }: SkillDefinition) =>
        frontmatter.id === skillId && db.isPluginOn(plugin!.id);
      const skill = skills.getById(skillId) ?? tools.plugins.aids.find(isIt);
      return skill ? skillRecipe(skill) : null;
    },
    emitProviderEvent: (threadId, event) => {
      broadcastEvent({ kind: 'provider.event', threadId, event });
    },
    emitMessageSaved: (threadId, message) => {
      broadcastEvent({ kind: 'thread.message_saved', threadId, message });
    },
    emitThreadUpdated: (threadId) => {
      const detail = buildThreadDetail(db, threadId);
      if (detail) broadcastEvent({ kind: 'thread.updated', threadId, detail });
    },
    emitTopicsChanged: (projectId) => broadcastEvent({ kind: 'topics.changed', projectId }),
    emitProjectUpdated: (projectId) => {
      const project = db.getProject(projectId);
      if (project) broadcastEvent({ kind: 'project.updated', project });
    },
    emitResourceUpdated: (resourceId) => {
      const resource = db.getResource(resourceId);
      if (resource) broadcastEvent({ kind: 'resource.updated', resource });
    },
    coalesceMs: options.coalesceMs,
    onProvidersChanged: () => broadcastEvent({ kind: 'providers.changed' }),
    onDefaultModelChanged: (providerId) =>
      broadcastEvent({ kind: 'provider.default_model_changed', providerId }),
    agyOptions: options.agyOptions,
    claudeOptions: options.claudeOptions,
    codexOptions: options.codexOptions,
    opencodeOptions: options.opencodeOptions,
    adapterOverrides: options.adapterOverrides,
  });

  const questions = new PluginQuestions({ db, providers, plugins: tools.plugins });

  const setup = new ProviderSetupService({
    ...options.setupOptions,
    installedToolsDir: paths.installedToolsDir,
    whileClosed: (providerId, remove) => providers.closeProvider(providerId, remove),
    emit: (state) => broadcastEvent({ kind: 'provider.setup_updated', state }),
  });
  const activity = (): ServerActivity => ({
    turn: providers.isBusy() || quizzes.isGrading(),
    install: setup.isRunning('install'),
    signIn: setup.isRunning('sign_in'),
    backup: backups.isBusy,
  });

  const quizzes = new QuizService({
    db,
    providers,
    python: options.sandboxRunner ?? defaultSandboxRunner!,
    onRunUpdated: (run) => {
      broadcastEvent({
        kind: 'assessmentRun.updated',
        projectId: run.projectId,
        artifactId: run.artifactId,
        runId: run.id,
      });
    },
    onAnswersChecked: (projectId) => broadcastEvent({ kind: 'topics.changed', projectId }),
    onAttemptSaved: (attempt) => {
      broadcastEvent({
        kind: 'attempt.saved',
        projectId: attempt.projectId,
        artifactId: attempt.artifactId,
        attempt,
      });
      takenQuizzes.hasMarked(attempt);
    },
  });
  quizzes.settleInterrupted();

  const ownWords = new OwnWords({ db, mistakes, providers });
  ownWords.settleInterrupted();

  const httpServer = createServer((req, res) => {
    const asked = addressOf(req);
    // Before the origin is looked at: a page of the tutor's has none, on purpose. The address itself
    // is the permission, for that page and what is on the shelf, and only to read.
    if (req.method === 'GET' && asked?.pathname.startsWith(INTERACTIVE_PATH)) {
      void interactivePages
        .serve(asked, `http://127.0.0.1:${req.socket.localPort}`)
        .catch(() => null)
        .then((file) => {
          if (!file) return sendJson(res, 404, { error: 'Not found' });
          res.writeHead(200, {
            'content-type': file.type,
            'content-length': String(file.bytes.byteLength),
            'x-content-type-options': 'nosniff',
            ...file.headers,
          });
          res.end(file.bytes);
        });
      return;
    }
    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin, allowedOrigins)) {
      sendJson(res, 403, { error: 'Origin not allowed' });
      return;
    }

    // Also without an origin: the browser must not reuse a picture loaded that way where it has to
    // read the pixels.
    res.setHeader('vary', 'Origin');
    if (origin) res.setHeader('access-control-allow-origin', origin);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'authorization, x-fairuz-token, content-type',
      });
      res.end();
      return;
    }

    const url = addressOf(req);
    if (!url) {
      sendJson(res, 400, { error: 'Not an address' });
      return;
    }

    // The address itself is the permission here, and for nothing else: these are asked for by the
    // frame a book is in, which must not have the token.
    if (req.method === 'GET' && url.pathname.startsWith(READING_PATH)) {
      void library.texts
        .serve(url.pathname)
        .catch(() => null)
        .then((file) => {
          if (!file) return sendJson(res, 404, { error: 'Not found' });
          res.writeHead(200, {
            'content-type': file.type,
            'content-length': String(file.bytes.byteLength),
            'x-content-type-options': 'nosniff',
            // For a drawing that is opened as a page of its own.
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            'cache-control': 'private, max-age=3600',
          });
          res.end(file.bytes);
        });
      return;
    }

    const token = extractTokenFromRequest(req);
    if (!verifySessionToken(sessionToken, token)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      const payload = HealthPingResultSchema.parse({
        status: 'ok',
        serverVersion: SERVER_VERSION,
        sqliteVersion: db.sqliteVersion,
        fts5Available: db.fts5Available,
        timestamp: new Date().toISOString(),
      });
      sendJson(res, 200, payload);
      return;
    }

    if (req.method === 'POST' && url.pathname === UPLOAD_PATH) {
      const length = Number(req.headers['content-length']);
      void library.uploads.receive(req, Number.isFinite(length) ? length : null).then(
        (uploadId) => sendJson(res, 200, UploadResultSchema.parse({ uploadId })),
        (err: unknown) => {
          // Taken in to the end, or the window would see a broken connection instead of the reason.
          req.resume();
          sendJson(res, 400, { error: toServerMessage(err) });
        },
      );
      return;
    }

    const resourceMatch = /^\/resources\/([^/]+)\/file$/.exec(url.pathname);
    if (req.method === 'GET' && resourceMatch?.[1]) {
      const resource = db.getResource(decodeURIComponent(resourceMatch[1]));
      if (!resource || !existsSync(resource.filePath)) {
        sendJson(res, 404, { error: 'PDF resource file not found' });
        return;
      }
      const bytes = readFileSync(resource.filePath);
      res.writeHead(200, {
        'content-type': 'application/pdf',
        'content-length': String(bytes.byteLength),
        'cache-control': 'no-store',
      });
      res.end(bytes);
      return;
    }

    const cropMatch = /^\/crops\/([^/]+)\.png$/.exec(url.pathname);
    if (req.method === 'GET' && cropMatch?.[1]) {
      const cropId = decodeURIComponent(cropMatch[1]);
      // What a message was sent with stays, also when more was drawn over the passage since.
      const messageId = url.searchParams.get('message');
      const imagePath =
        (messageId && db.sentPicture(messageId, cropId)) || db.getCrop(cropId)?.imagePath;
      if (!imagePath || !existsSync(imagePath)) {
        sendJson(res, 404, { error: 'Crop image not found' });
        return;
      }
      const bytes = readFileSync(imagePath);
      res.writeHead(200, {
        'content-type': 'image/png',
        'content-length': String(bytes.byteLength),
        // Without its name the address stays, and the picture can change with what is drawn there.
        'cache-control': url.searchParams.has('v') ? 'private, max-age=3600' : 'no-store',
      });
      res.end(bytes);
      return;
    }

    const drawingMatch = /^\/drawings\/([^/]+)$/.exec(url.pathname);
    if (req.method === 'GET' && drawingMatch?.[1]) {
      const drawing = db.getDrawing(decodeURIComponent(drawingMatch[1]));
      if (!drawing || !existsSync(drawing.imagePath)) {
        sendJson(res, 404, { error: 'Drawing image not found' });
        return;
      }
      const bytes = readFileSync(drawing.imagePath);
      res.writeHead(200, {
        'content-type': drawing.mimeType,
        'content-length': String(bytes.byteLength),
        'cache-control': 'private, max-age=3600',
      });
      res.end(bytes);
      return;
    }

    const drawnMatch = /^\/tutor-drawings\/([^/]+)\.png$/.exec(url.pathname);
    if (req.method === 'GET' && drawnMatch?.[1]) {
      void tools.drawings
        .smallPicture(decodeURIComponent(drawnMatch[1]))
        .then((imagePath) => {
          if (!imagePath) throw new Error('No picture of this drawing');
          const png = readFileSync(imagePath);
          res.writeHead(200, {
            'content-type': 'image/png',
            'content-length': String(png.byteLength),
            // The same drawing can be put right, or get ink around it.
            'cache-control': 'no-store',
          });
          res.end(png);
        })
        .catch((err: unknown) => {
          const error = err instanceof Error ? err.message : 'Unable to show the drawing';
          sendJson(res, 404, { error });
        });
      return;
    }

    const pagePreviewMatch = /^\/resources\/([^/]+)\/pages\/(\d+)\.png$/.exec(url.pathname);
    if (req.method === 'GET' && pagePreviewMatch?.[1] && pagePreviewMatch[2]) {
      const resourceId = decodeURIComponent(pagePreviewMatch[1]);
      const pageNum = Number(pagePreviewMatch[2]);
      const dpiParam = Number(url.searchParams.get('dpi') ?? '108');
      const dpi = Number.isFinite(dpiParam) ? dpiParam : 108;
      const withInk = url.searchParams.has('ink');
      const withMarks = url.searchParams.has('marks');
      void library
        .renderCachedPagePng(resourceId, pageNum, dpi, { withInk, withMarks })
        .then(({ png }) => {
          res.writeHead(200, {
            'content-type': 'image/png',
            'content-length': String(png.byteLength),
            'cache-control': 'private, max-age=3600',
          });
          res.end(png);
        })
        .catch((err: unknown) => {
          sendJson(res, 404, {
            error: err instanceof Error ? err.message : 'Unable to render page preview',
          });
        });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    if (addressOf(req)?.pathname !== '/rpc') {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }

    if (!isAllowedOrigin(req.headers.origin, allowedOrigins)) {
      rejectUpgrade(socket, 403, 'Forbidden Origin');
      return;
    }

    const token = extractTokenFromRequest(req);
    if (!verifySessionToken(sessionToken, token)) {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    clients.add(ws);
    const window: ToolWindow = {
      send: (event) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        ws.send(JSON.stringify(RpcEventEnvelopeSchema.parse({ type: 'event', event })));
      },
    };

    const readyEvent = RpcEventEnvelopeSchema.parse({
      type: 'event',
      event: {
        kind: 'server.ready',
        serverVersion: SERVER_VERSION,
        fts5Available: db.fts5Available,
      },
    });
    ws.send(JSON.stringify(readyEvent));
    for (const running of providers.sentOfRunning()) {
      window.send({ kind: 'provider.event', ...running });
    }

    ws.on('message', (data) => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawDataToUtf8(data));
      } catch {
        const response = RpcResponseSchema.parse({
          type: 'response',
          id: 'unknown',
          ok: false,
          error: serverMessage('invalid_request', {}, 'Malformed JSON payload'),
        });
        ws.send(JSON.stringify(response));
        return;
      }

      const parsedRequest = RpcRequestSchema.safeParse(parsedJson);
      if (!parsedRequest.success) {
        const candidateId =
          typeof parsedJson === 'object' &&
          parsedJson !== null &&
          'id' in parsedJson &&
          typeof parsedJson.id === 'string' &&
          parsedJson.id.length > 0
            ? parsedJson.id
            : 'unknown';
        const response = RpcResponseSchema.parse({
          type: 'response',
          id: candidateId,
          ok: false,
          error: {
            ...serverMessage('invalid_request', {}, 'RPC request failed schema validation'),
            details: parsedRequest.error.issues,
          },
        });
        ws.send(JSON.stringify(response));
        return;
      }

      void dispatchRpcRequest(
        {
          db,
          library,
          backups,
          profile,
          skills,
          tools,
          paths,
          providers,
          questions,
          addedPlugins,
          setup,
          quizzes,
          days,
          work,
          takenQuizzes,
          guided,
          marginNotes,
          mistakes,
          ownWords,
          activity,
          broadcastEvent,
          window,
          showPage,
          tryPage,
          pageTries,
        },
        parsedRequest.data,
      )
        .then((response) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(response));
          }
        })
        .catch((err: unknown) => {
          const response = RpcResponseSchema.parse({
            type: 'response',
            id: parsedRequest.data.id,
            ok: false,
            error: toServerMessage(err),
          });
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(response));
          }
        });
    });

    ws.on('close', () => {
      clients.delete(ws);
      tools.pluginCalls.leave(window);
      questions.leave(window);
    });
  });

  // Fix 10: bind main HTTP server FIRST and clean up all resources if either listen fails
  // (e.g. EADDRINUSE) so no MCP socket, file watcher, or SQLite handle ever leaks.
  let mcpUrl: string;
  try {
    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(options.port ?? 0, '127.0.0.1', () => {
        httpServer.off('error', reject);
        resolve();
      });
    });
    mcpUrl = await mcp.start();
  } catch (err) {
    clearInterval(sweepTimer);
    skills.close();
    addedPlugins.close();
    await defaultSandboxRunner?.close().catch(() => undefined);
    await mcp.close().catch(() => undefined);
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    db.close();
    throw err;
  }

  library.removeAbandonedFiles();
  library.readRemainingPages();

  const address = httpServer.address() as AddressInfo;
  const port = address.port;
  const httpUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/rpc`;

  const close = async (waitForClientsMs: number) => {
    await clientsGone(waitForClientsMs);
    clearInterval(sweepTimer);
    skills.close();
    addedPlugins.close();
    // Up to 2.5 s for the turns to stop and save, and installers to clean up. The rest only has
    // to let go.
    await backups.close();
    // It asks for places in files.
    await marginNotes.close();
    await Promise.all([
      library.close(),
      providers.shutdown(),
      setup.shutdown(),
      settlesWithin(office.stopSetup(), OFFICE_STOP_WAIT_MS),
      defaultSandboxRunner && settlesWithin(defaultSandboxRunner.close(), CLOSE_WAIT_MS),
    ]);
    // Grades that were waited for are saved as interrupted.
    await settlesWithin(quizzes.settled(), CLOSE_WAIT_MS);
    for (const ws of clients) {
      ws.terminate();
    }
    clients.clear();
    const closed = Promise.all([
      mcp.close(),
      new Promise<void>((resolve) => wss.close(() => resolve())),
      new Promise<void>((resolve) => httpServer.close(() => resolve())),
    ]);
    // A PDF still being sent would otherwise hold the server open.
    httpServer.closeAllConnections();
    await settlesWithin(closed, CLOSE_WAIT_MS);
    // Installers, sign-ins, health checks and anything a CLI left behind while it was stopped.
    await killRemainingProcesses(LAST_KILL_WAIT_MS);
    db.close();
  };
  let closing: Promise<void> | undefined;

  return {
    httpUrl,
    wsUrl,
    mcpUrl,
    port,
    sessionToken,
    serverVersion: SERVER_VERSION,
    paths,
    db,
    library,
    backups,
    profile,
    skills,
    tools,
    addedPlugins,
    mcp,
    providers,
    setup,
    quizzes,
    work,
    guided,
    marginNotes,
    mistakes,
    ownWords,
    activity,
    // A second call waits for the first: the database can only be closed once.
    close: ({ waitForClientsMs = 0 } = {}) => (closing ??= close(waitForClientsMs)),
  };
}
