import {
  type AnswerSketch,
  AnswerSketchResultSchema,
  AppSettingsResultSchema,
  ArtifactDeleteResultSchema,
  ArtifactGetResultSchema,
  ArtifactMutationResultSchema,
  type TakenQuiz,
  TakenQuizzesResultSchema,
  WorkFinishResultSchema,
  WorkListResultSchema,
  type WorkOpenResult,
  WorkOpenResultSchema,
  type WorkPart,
  type WorkPlaceInWindow,
  WorkPlaceResultSchema,
  dayOf,
  type MarginNoteOnPage,
  type MarkedText,
  MarginNotesListResultSchema,
  type DaysKeepFreeResult,
  DaysKeepFreeResultSchema,
  DaysListFreeResultSchema,
  type GreetResult,
  GuidedGoResultSchema,
  GuidedListResultSchema,
  type GuidedMove,
  type GuidedReading,
  GreetResultSchema,
  ArtifactsListResultSchema,
  BackupLookResultSchema,
  BackupResultSchema,
  type BackupState,
  type FoundBackup,
  AssessmentRunResultSchema,
  AttemptMutationResultSchema,
  CropsCreateResultSchema,
  CropsDeleteResultSchema,
  CropsDetachResultSchema,
  CropsChangeMarksResultSchema,
  CropsSetPictureResultSchema,
  type CropsDetachResult,
  CropsListResultSchema,
  CropsSentencesResultSchema,
  TopicRecordsResultSchema,
  TopicsListResultSchema,
  DrawingMutationResultSchema,
  ExportMarkdownResultSchema,
  HealthPingResultSchema,
  MistakeMutationResultSchema,
  MistakesListResultSchema,
  type MistakeWorkResult,
  MistakeWorkResultSchema,
  ProfileResultSchema,
  ProjectsCreateResultSchema,
  ProjectsContentsResultSchema,
  type ProjectOverview,
  ProjectsOverviewResultSchema,
  ProjectsDeleteResultSchema,
  ProjectsGetResultSchema,
  ProjectsReviewSetupResultSchema,
  ProjectsStartSetupResultSchema,
  ProjectsUpdateResultSchema,
  ResourceContentsResultSchema,
  ResourceDeleteResultSchema,
  ProjectsListResultSchema,
  ProvidersListResultSchema,
  ProviderModelsResultSchema,
  ProvidersRespondPermissionResultSchema,
  OfficeResultSchema,
  type OfficeState,
  ProviderSetupResultSchema,
  type ProviderSetupState,
  ProviderSetupStatusResultSchema,
  type SetupProviderId,
  ResourceManifestResultSchema,
  ResourceMutationResultSchema,
  PdfPageHitsSchema,
  ProjectSearchResultSchema,
  ResourceCheckPassagesResultSchema,
  ResourcePageTextsResultSchema,
  NotePageTextsResultSchema,
  type PageText,
  ResourceOpenedPagesResultSchema,
  ResourceSpotsResultSchema,
  ResourcePageLabelsResultSchema,
  type ReadPage,
  type Spot,
  type TutorMarkInput,
  type ReadPagesState,
  ReadPagesStateSchema,
  ResourceReadPageWordsResultSchema,
  ResourceReadingTextResultSchema,
  ResourceRecordViewResultSchema,
  ResourceFindInTextResultSchema,
  ResourcesListResultSchema,
  type SameResourcesResult,
  SameResourcesResultSchema,
  SearchRecentResultSchema,
  RpcServerMessageSchema,
  type ServerActivity,
  ServerActivitySchema,
  RuntimeBootstrapSchema,
  serverMessage,
  SkillsListResultSchema,
  ThreadCancelTurnResultSchema,
  ThreadDeleteResultSchema,
  ThreadDetailResultSchema,
  ThreadMutationResultSchema,
  ThreadSendMessageResultSchema,
  ThreadsListResultSchema,
  ThreadsRememberResultSchema,
  ThreadTurnRestartResultSchema,
  type ThreadTurnRestartResult,
  type AcceptedSetup,
  type ActiveViewContext,
  type AiChoice,
  type Answering,
  type AppSettings,
  type Artifact,
  type AssessmentRun,
  type AssessmentRunResult,
  type Attempt,
  type CropsDeleteResult,
  type CreateCropInput,
  type CreateProjectInput,
  type CreateThreadInput,
  type Crop,
  type Drawing,
  type GlobalProfile,
  type MergedTopic,
  type Topic,
  type TopicRecord,
  type HealthPingResult,
  type ImportImagesInput,
  type ImportResourceInput,
  type ImportWebPageInput,
  type Mistake,
  type NonThreadPrimitive,
  type PdfManifest,
  type FoundInText,
  type PdfPageHits,
  type PermissionDecisionInput,
  type Project,
  type ProjectContents,
  type ProjectSearchResult,
  type ProjectsStartSetupResult,
  type ProviderDescriptor,
  type ProviderId,
  type SetupChanges,
  type WorkRef,
  type PluginReport,
  type QuizRef,
  type AnswerRef,
  type AttachmentRef,
  type ProviderModelsResult,
  ReadingPartSchema,
  type ReadingText,
  type RecentItem,
  type RememberedIn,
  type Resource,
  type ResourceContents,
  type RpcResponse,
  type RpcServerEvent,
  type RuntimeBootstrap,
  type SaveArtifactInput,
  type SaveDrawingInput,
  type SkillDefinition,
  type Thread,
  type ThreadDetailResult,
  type ThreadMessage,
  type ThreadScope,
  type UpdateAppSettingsInput,
  type UpdateArtifactInput,
  type UpdateMistakeInput,
  type ApplyNoteAdditionsInput,
  type ApplyNoteAdditionsResult,
  ApplyNoteAdditionsResultSchema,
  type SettleNoteChangesInput,
  SettleNoteChangesResultSchema,
  type EnsureNotePageForCropInput,
  type EnsureNotePageForCropResult,
  EnsureNotePageForCropResultSchema,
  type NoteAddition,
  NoteAdditionsResultSchema,
  type NoteBefore,
  type NoteBeforeText,
  NoteBeforeTextResultSchema,
  NotesBeforeResultSchema,
  type NotePage,
  type NotePageDetailResult,
  NotePageDetailResultSchema,
  NotePageMutationResultSchema,
  NotePagesDeleteResultSchema,
  NotePagesListResultSchema,
  type AskTutorInput,
  AskTutorResultSchema,
  type ClaimPluginItemInput,
  type ClaimPluginItemResult,
  ClaimPluginItemResultSchema,
  type CopyPluginItemInput,
  type DiscardPluginItemInput,
  type CreatePluginItemInNoteInput,
  type CreatePluginItemInput,
  type PluginItem,
  type PluginItemDetail,
  PluginItemDetailSchema,
  PluginItemResultSchema,
  PluginItemsDeleteResultSchema,
  PluginItemsListResultSchema,
  type FinishPluginToolInput,
  type OpenedPluginFile,
  OpenedPluginFileSchema,
  type PluginFailedInput,
  type PluginItemsOfInput,
  PluginItemsOfResultSchema,
  OwnDataResultSchema,
  type SaveOwnDataInput,
  type PluginsListResult,
  type PluginsToldInput,
  PluginsListResultSchema,
  type RemovePluginInput,
  type StartPluginsInput,
  type StartPluginsResult,
  StartPluginsResultSchema,
  type AllowPluginChangesInput,
  type TurnOnPluginInput,
  type PluginToolSaved,
  PluginToolSavedSchema,
  type SavePluginToolInput,
  type SetTutorChangeInput,
  type TutorChangeResult,
  TutorChangeResultSchema,
  type UpdatePluginItemInput,
  UPLOAD_PATH,
  UploadFailureSchema,
  UploadResultSchema,
  type PageTryResult,
  type ShowPageInput,
  ShowPageResultSchema,
  type TryPageInput,
  TryPageResultSchema,
  type InkChange,
  InkChangeResultSchema,
  type InkListResult,
  InkListResultSchema,
  type DrawingState,
  type TutorDrawing,
  TutorDrawingsResultSchema,
} from '@fairuz/contracts';
import { msg, ph } from '@lingui/core/macro';
import { i18n } from '../i18n/i18n.ts';
import { RpcError } from './server-messages.ts';

/** Tutor note generation runs a live model turn, so it gets more time than ordinary calls. */
/** Reading a long book takes a minute; LibreOffice may take ten for each of two passes. */
const FILE_IMPORT_TIMEOUT_MS = 25 * 60_000;
/** A link can lead to a big file, which the app waits an hour for before it is imported. */
export const WEB_IMPORT_TIMEOUT_MS = 60 * 60_000 + FILE_IMPORT_TIMEOUT_MS;
/** Hundreds of megabytes, on a slow connection too. */
const OFFICE_SETUP_TIMEOUT_MS = 6 * 60 * 60_000;
/** A big book is taken apart and matched with its pages the first time. */
const READING_TEXT_TIMEOUT_MS = 120_000;
/** An installed LibreOffice is asked for its version, and is slow to answer the first time. */
const OFFICE_STATE_TIMEOUT_MS = 90_000;
/** The shell gives up after 45 s, and others may wait for the same window. */
const TRY_PAGE_TIMEOUT_MS = 120_000;
/** Slow models need minutes for an answer, so this only catches a question that hangs. */
const ASK_TUTOR_TIMEOUT_MS = 600_000;

interface PendingCall {
  resolve: (result: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  method: string;
}

export function buildAuthenticatedWsUrl(bootstrap: RuntimeBootstrap): string {
  const url = new URL(bootstrap.wsUrl);
  url.searchParams.set('token', bootstrap.sessionToken);
  return url.toString();
}

export function buildUploadUrl(bootstrap: RuntimeBootstrap): string {
  const url = new URL(UPLOAD_PATH, bootstrap.httpUrl);
  url.searchParams.set('token', bootstrap.sessionToken);
  return url.toString();
}

export function buildResourceFileUrl(bootstrap: RuntimeBootstrap, resourceId: string): string {
  const url = new URL(`/resources/${encodeURIComponent(resourceId)}/file`, bootstrap.httpUrl);
  url.searchParams.set('token', bootstrap.sessionToken);
  return url.toString();
}

/**
 * The picture of a passage, or the one that a message was sent with. The window keeps pictures for
 * a while, so the address changes with the picture: it is another one once more was drawn there.
 */
export function buildCropImageUrl(
  bootstrap: RuntimeBootstrap,
  { id, imagePath }: Pick<Crop, 'id' | 'imagePath'>,
  messageId?: string,
): string {
  const url = new URL(`/crops/${encodeURIComponent(id)}.png`, bootstrap.httpUrl);
  if (messageId) url.searchParams.set('message', messageId);
  const name = imagePath?.split(/[\\/]/).at(-1);
  if (name) url.searchParams.set('v', name);
  url.searchParams.set('token', bootstrap.sessionToken);
  return url.toString();
}

export function buildDrawingImageUrl(bootstrap: RuntimeBootstrap, drawingId: string): string {
  const url = new URL(`/drawings/${encodeURIComponent(drawingId)}`, bootstrap.httpUrl);
  url.searchParams.set('token', bootstrap.sessionToken);
  return url.toString();
}

/** A small picture of what the tutor drew. `look` changes with it, so that it is asked for anew. */
export function buildTutorDrawingUrl(
  bootstrap: RuntimeBootstrap,
  drawingId: string,
  look: string,
): string {
  const url = new URL(`/tutor-drawings/${encodeURIComponent(drawingId)}.png`, bootstrap.httpUrl);
  url.searchParams.set('token', bootstrap.sessionToken);
  url.searchParams.set('look', look);
  return url.toString();
}

export function buildPagePreviewUrl(
  bootstrap: RuntimeBootstrap,
  resourceId: string,
  pageNum: number,
  dpi = 108,
  /** With what was drawn on it. Another word each time that changes, so that it is asked for anew. */
  ink?: string,
  /** The same with highlights, in a text. On a PDF they are laid over the picture. */
  marks?: string,
): string {
  const url = new URL(
    `/resources/${encodeURIComponent(resourceId)}/pages/${pageNum}.png`,
    bootstrap.httpUrl,
  );
  url.searchParams.set('dpi', String(dpi));
  if (ink !== undefined) url.searchParams.set('ink', ink);
  if (marks !== undefined) url.searchParams.set('marks', marks);
  url.searchParams.set('token', bootstrap.sessionToken);
  return url.toString();
}

export function parseIncomingRpcMessage(
  rawData: string,
): { kind: 'response'; response: RpcResponse } | { kind: 'event'; event: RpcServerEvent } {
  const parsedJson: unknown = JSON.parse(rawData);
  const message = RpcServerMessageSchema.parse(parsedJson);
  if (message.type === 'event') {
    return { kind: 'event', event: message.event };
  }
  return { kind: 'response', response: message };
}

/** What goes along with every message, and with a turn that runs again (retry, edit & resend, regenerate). */
export interface TurnInput extends Answering {
  threadId: string;
  activeView?: ActiveViewContext;
}

function turnParams(input: TurnInput) {
  return {
    threadId: input.threadId,
    providerId: input.providerId,
    // Null says something: what the provider uses by itself.
    ...(input.model !== undefined ? { model: input.model } : {}),
    ...(input.effort !== undefined ? { effort: input.effort } : {}),
    ...(input.activeView ? { activeView: input.activeView } : {}),
  };
}

function connectionClosed(): Error {
  return new Error(i18n._(msg`WebSocket connection closed`));
}

export class FairuzRpcClient {
  private ws: WebSocket | null = null;
  private bootstrap: RuntimeBootstrap | null = null;
  private nextId = 1;
  private readonly pending = new Map<string, PendingCall>();
  private readonly eventListeners = new Set<(event: RpcServerEvent) => void>();
  private readonly requestTimeoutMs: number;
  private readonly newServerWaitMs: number;
  /** Set while the server is gone; calls wait for `reconnected` instead of failing. */
  private lost: {
    reconnected: Promise<void>;
    resolve: () => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout> | undefined;
  } | null = null;

  constructor(options?: {
    onEvent?: (event: RpcServerEvent) => void;
    requestTimeoutMs?: number;
    newServerWaitMs?: number;
  }) {
    this.requestTimeoutMs = options?.requestTimeoutMs ?? 15_000;
    this.newServerWaitMs = options?.newServerWaitMs ?? 10_000;
    if (options?.onEvent) {
      this.eventListeners.add(options.onEvent);
    }
  }

  subscribeEvents(listener: (event: RpcServerEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  getBootstrap(): RuntimeBootstrap | null {
    return this.bootstrap;
  }

  async connect(rawBootstrap: RuntimeBootstrap): Promise<void> {
    const bootstrap = RuntimeBootstrapSchema.parse(rawBootstrap);
    this.bootstrap = bootstrap;
    const wsUrl = buildAuthenticatedWsUrl(bootstrap);

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      let opened = false;
      const onOpen = () => {
        opened = true;
        ws.removeEventListener('error', onError);
        // First, so that what waited is sent before anything newer.
        this.endLoss();
        resolve();
      };
      const onError = () => {
        ws.removeEventListener('open', onOpen);
        reject(new Error(i18n._(msg`Failed to connect to local Fairuz server`)));
      };

      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onError, { once: true });

      ws.addEventListener('message', (event) => {
        try {
          const parsed = parseIncomingRpcMessage(String(event.data));
          if (parsed.kind === 'event') {
            for (const listener of this.eventListeners) {
              listener(parsed.event);
            }
            return;
          }
          const call = this.pending.get(parsed.response.id);
          if (!call) return;
          clearTimeout(call.timer);
          this.pending.delete(parsed.response.id);
          if (parsed.response.ok) {
            call.resolve(parsed.response.result);
          } else {
            const { error } = parsed.response;
            // The interface shows a translated message; the server's own words go here. In the object,
            // because the text also goes into the log, and they can have a title in them.
            console.warn(`[fairuz/rpc] ${call.method} failed: ${error.code}`, {
              message: error.message,
              detail: error.detail,
              details: error.details,
            });
            call.reject(new RpcError(error));
          }
        } catch {
          // Ignore malformed server frames gracefully
        }
      });

      ws.addEventListener('close', () => {
        if (this.ws !== ws && this.ws !== null) return;
        for (const call of this.pending.values()) {
          clearTimeout(call.timer);
          call.reject(connectionClosed());
        }
        this.pending.clear();
        // Not after `close()`, nor for a connection that never opened.
        if (this.ws === ws && opened) this.beginLoss();
        this.ws = null;
      });
    });
  }

  /**
   * The desktop shell is replacing the server, or offers the learner to try again: calls wait for
   * the next `connect` however long that takes. Without it they only wait a moment, as the
   * connection may have closed for another reason.
   */
  expectNewServer(): void {
    this.beginLoss();
    clearTimeout(this.lost?.timer);
  }

  private beginLoss(): void {
    if (this.lost) return;
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    // Nobody may be waiting when it is given up.
    promise.catch(() => undefined);
    const timer = setTimeout(() => this.endLoss(connectionClosed()), this.newServerWaitMs);
    this.lost = { reconnected: promise, resolve, reject, timer };
  }

  private endLoss(err?: Error): void {
    clearTimeout(this.lost?.timer);
    if (err) this.lost?.reject(err);
    else this.lost?.resolve();
    this.lost = null;
  }

  private call(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = this.requestTimeoutMs,
  ): Promise<unknown> {
    if (this.lost) {
      return this.lost.reconnected.then(() => this.call(method, params, timeoutMs));
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(i18n._(msg`RPC client is not connected`)));
    }
    const id = String(this.nextId++);
    const payload = JSON.stringify({ id, method, params });

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new Error(
            i18n._(
              msg({
                message: `RPC request “${method}” timed out after ${timeoutMs}ms`,
                comment: 'method is an internal request name; timeoutMs is in milliseconds',
              }),
            ),
          ),
        );
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws?.send(payload);
    });
  }

  async ping(): Promise<HealthPingResult> {
    return HealthPingResultSchema.parse(await this.call('health.ping'));
  }

  async activity(): Promise<ServerActivity> {
    return ServerActivitySchema.parse(await this.call('health.activity'));
  }

  async listProjects(): Promise<Project[]> {
    return ProjectsListResultSchema.parse(await this.call('projects.list')).projects;
  }

  async getProject(projectId: string): Promise<Project | null> {
    return ProjectsGetResultSchema.parse(await this.call('projects.get', { projectId })).project;
  }

  async createProject(input: CreateProjectInput): Promise<Project> {
    return ProjectsCreateResultSchema.parse(await this.call('projects.create', input)).project;
  }

  async updateProject(
    projectId: string,
    changes: {
      name?: string;
      purpose?: string;
      tutorNote?: string;
      /** What they said where the change began: refused when that is no longer so. */
      basedOn?: { purpose?: string; tutorNote?: string };
    },
  ): Promise<Project> {
    return ProjectsUpdateResultSchema.parse(
      await this.call('projects.update', { projectId, ...changes }),
    ).project;
  }

  /** The tutor starts by looking at the files. */
  async startProjectSetup(
    input: Answering & {
      projectId: string;
      /** Names of files that are still being added. */
      filesToCome: string[];
    },
  ): Promise<ProjectsStartSetupResult> {
    return ProjectsStartSetupResultSchema.parse(await this.call('projects.startSetup', input));
  }

  /** The tutor looks at files that came in after it proposed a setup. Null when it knows them all. */
  async reviewProjectSetup(
    input: Answering & {
      threadId: string;
      replyId: string;
      changes: SetupChanges | null;
    },
  ): Promise<string | null> {
    return ProjectsReviewSetupResultSchema.parse(await this.call('projects.reviewSetup', input))
      .turnId;
  }

  async acceptProjectSetup(setup: AcceptedSetup): Promise<Project> {
    return ProjectsUpdateResultSchema.parse(await this.call('projects.acceptSetup', setup)).project;
  }

  /** What deleting it would take along. */
  async getProjectContents(projectId: string): Promise<ProjectContents> {
    return ProjectsContentsResultSchema.parse(await this.call('projects.contents', { projectId }))
      .contents;
  }

  async deleteProject(projectId: string): Promise<string> {
    return ProjectsDeleteResultSchema.parse(await this.call('projects.delete', { projectId }))
      .projectId;
  }

  async renameResource(resourceId: string, title: string): Promise<Resource> {
    return ResourceMutationResultSchema.parse(
      await this.call('resources.rename', { resourceId, title }),
    ).resource;
  }

  async setAboutFile(resourceId: string, about: string): Promise<Resource> {
    return ResourceMutationResultSchema.parse(
      await this.call('resources.setAbout', { resourceId, about }),
    ).resource;
  }

  /** What removing it would take along. */
  async getResourceContents(resourceId: string): Promise<ResourceContents> {
    return ResourceContentsResultSchema.parse(await this.call('resources.contents', { resourceId }))
      .contents;
  }

  async deleteResource(resourceId: string): Promise<string> {
    return ResourceDeleteResultSchema.parse(await this.call('resources.delete', { resourceId }))
      .resourceId;
  }

  async markProjectOpened(projectId: string): Promise<Project | null> {
    return ProjectsGetResultSchema.parse(await this.call('projects.markOpened', { projectId }))
      .project;
  }

  async listResources(projectId: string): Promise<Resource[]> {
    return ResourcesListResultSchema.parse(await this.call('resources.list', { projectId }))
      .resources;
  }

  /** Where a file that the shell gave is already, in every project that has it. */
  async resourcesSameAs(fileId: string): Promise<SameResourcesResult> {
    return SameResourcesResultSchema.parse(
      await this.call('resources.sameAs', { fileId }, FILE_IMPORT_TIMEOUT_MS),
    );
  }

  async importResource(input: ImportResourceInput): Promise<Resource> {
    return ResourceMutationResultSchema.parse(
      await this.call('resources.import', input, FILE_IMPORT_TIMEOUT_MS),
    ).resource;
  }

  async importWebPage(input: ImportWebPageInput): Promise<Resource> {
    return ResourceMutationResultSchema.parse(
      await this.call('resources.importWebPage', input, WEB_IMPORT_TIMEOUT_MS),
    ).resource;
  }

  async importImages(input: ImportImagesInput): Promise<Resource> {
    return ResourceMutationResultSchema.parse(
      await this.call('resources.importImages', input, FILE_IMPORT_TIMEOUT_MS),
    ).resource;
  }

  /** Sends a file ahead of its import, which names it by the id this returns. */
  async uploadFile(file: Blob, signal?: AbortSignal): Promise<string> {
    if (!this.bootstrap) {
      throw new Error(i18n._(msg`RPC client is not connected`));
    }
    const url = buildUploadUrl(this.bootstrap);
    const failed = (reason: string) => new RpcError(serverMessage('upload_failed', {}, reason));
    let resp: Response;
    try {
      resp = await fetch(url, { method: 'POST', body: file, signal });
    } catch (err) {
      if (signal?.aborted) throw err;
      throw failed(String(err));
    }
    const answer: unknown = await resp.json().catch(() => null);
    if (resp.ok) return UploadResultSchema.parse(answer).uploadId;
    const refused = UploadFailureSchema.safeParse(answer);
    throw refused.success ? new RpcError(refused.data.error) : failed(`HTTP ${resp.status}`);
  }

  /** Removes files that were sent and will not be imported after all. */
  async discardUploads(uploadIds: string[]): Promise<void> {
    await this.call('uploads.discard', { uploadIds });
  }

  /** Adds to today's time with a page. */
  async recordReading(input: { resourceId: string; pageNum: number; seconds: number }) {
    return ResourceRecordViewResultSchema.parse(await this.call('resources.recordReading', input))
      .recorded;
  }

  /** Keeps the page the reader shows, so the tutor can say where the learner left off. */
  async recordResourceView(resourceId: string, pageNum: number): Promise<boolean> {
    return ResourceRecordViewResultSchema.parse(
      await this.call('resources.recordView', { resourceId, pageNum }),
    ).recorded;
  }

  async getPageLabels(resourceId: string): Promise<string[]> {
    return ResourcePageLabelsResultSchema.parse(
      await this.call('resources.pageLabels', { resourceId }),
    ).labels;
  }

  /** Which pages were read from their picture. */
  async getReadPages(resourceId: string): Promise<ReadPagesState> {
    return ReadPagesStateSchema.parse(await this.call('resources.readPages', { resourceId }));
  }

  /** The text of some pages, null for one that is not there. */
  async getPageTexts(
    resourceId: string,
    pageNums: readonly number[],
  ): Promise<Array<PageText | null>> {
    return ResourcePageTextsResultSchema.parse(
      await this.call(
        'resources.pageTexts',
        { resourceId, pageNums: [...pageNums] },
        READING_TEXT_TIMEOUT_MS,
      ),
    ).pages;
  }

  /** What was on them, word by word. */
  async getReadPageWords(resourceId: string, pageNums: readonly number[]): Promise<ReadPage[]> {
    return ResourceReadPageWordsResultSchema.parse(
      await this.call('resources.readPageWords', { resourceId, pageNums: [...pageNums] }),
    ).pages;
  }

  /** The file's own text; null for a PDF. */
  async getReadingText(resourceId: string): Promise<ReadingText | null> {
    return ResourceReadingTextResultSchema.parse(
      await this.call('resources.readingText', { resourceId }, READING_TEXT_TIMEOUT_MS),
    ).text;
  }

  /** “Find in this file”, in that text. */
  async findInText(resourceId: string, query: string): Promise<FoundInText> {
    return ResourceFindInTextResultSchema.parse(
      await this.call('resources.findInText', { resourceId, query }, READING_TEXT_TIMEOUT_MS),
    );
  }

  /** Where something the tutor names is on its page; empty when that is not certain. */
  async findPassage(
    resourceId: string,
    mark: TutorMarkInput,
    { takesFirst = false }: { takesFirst?: boolean } = {},
  ): Promise<Spot[]> {
    return ResourceSpotsResultSchema.parse(
      await this.call('resources.findPassage', { resourceId, mark, takesFirst }),
    ).spots;
  }

  /** The pages of a file that were open for more than a moment. */
  async getOpenedPages(resourceId: string): Promise<number[]> {
    return ResourceOpenedPagesResultSchema.parse(
      await this.call('resources.openedPages', { resourceId }),
    ).pages;
  }

  /** What is wrong with each passage that a plugin's tool was given; null when it is there. */
  async checkPassages(
    resourceId: string,
    marks: readonly TutorMarkInput[],
  ): Promise<Array<string | null>> {
    return ResourceCheckPassagesResultSchema.parse(
      // Of a long file, many pages may have to be read.
      await this.call(
        'resources.checkPassages',
        { resourceId, marks: [...marks] },
        READING_TEXT_TIMEOUT_MS,
      ),
    ).problems;
  }

  /** Where the matches of a search are on a page. */
  async findSearchMatches(resourceId: string, pageNum: number, query: string): Promise<Spot[]> {
    return ResourceSpotsResultSchema.parse(
      await this.call('resources.findMatches', { resourceId, pageNum, query }),
    ).spots;
  }

  /** Everything in a project that fits what was typed. */
  async searchProject(projectId: string, query: string): Promise<ProjectSearchResult> {
    return ProjectSearchResultSchema.parse(await this.call('search.project', { projectId, query }));
  }

  /** All pages of one PDF that fit, in page order. */
  async searchPdfPages(projectId: string, resourceId: string, query: string): Promise<PdfPageHits> {
    return PdfPageHitsSchema.parse(
      await this.call('search.pages', { projectId, resourceId, query }),
    );
  }

  async listRecentItems(projectId: string): Promise<RecentItem[]> {
    return SearchRecentResultSchema.parse(await this.call('search.recent', { projectId })).items;
  }

  /** What the project's own page shows that its lists do not say. */
  async getProjectOverview(projectId: string): Promise<ProjectOverview> {
    return ProjectsOverviewResultSchema.parse(await this.call('projects.overview', { projectId }))
      .overview;
  }

  async listCrops(filter: {
    projectId: string;
    resourceId?: string;
    threadId?: string;
    pageNum?: number;
  }): Promise<Crop[]> {
    return CropsListResultSchema.parse(await this.call('crops.list', filter)).crops;
  }

  /** The sentences that highlights stand in, for those where that is known. */
  async getHighlightSentences(projectId: string): Promise<MarkedText[]> {
    return CropsSentencesResultSchema.parse(await this.call('crops.sentences', { projectId }))
      .sentences;
  }

  async createCrop(input: CreateCropInput): Promise<{ crop: Crop; thread: Thread | null }> {
    return CropsCreateResultSchema.parse(await this.call('crops.create', input));
  }

  async attachCropToThread(
    cropId: string,
    threadId: string,
    how: { attachPng?: boolean; picture?: boolean },
  ): Promise<{ crop: Crop; thread: Thread | null }> {
    return CropsCreateResultSchema.parse(
      await this.call('crops.attachToThread', { cropId, threadId, ...how }),
    );
  }

  async setCropPicture(cropId: string, threadId: string, picture: boolean): Promise<Crop> {
    return CropsSetPictureResultSchema.parse(
      await this.call('crops.setPicture', { cropId, threadId, picture }),
    ).crop;
  }

  async detachCropFromThread(cropId: string, threadId: string): Promise<CropsDetachResult> {
    return CropsDetachResultSchema.parse(
      await this.call('crops.detachFromThread', { cropId, threadId }),
    );
  }

  /** What becomes of marks the tutor made; resolves with those that are still there. */
  async changeMarks(
    cropIds: readonly string[],
    to: 'removed' | 'mark' | 'highlight',
  ): Promise<Crop[]> {
    return CropsChangeMarksResultSchema.parse(
      await this.call('crops.changeMarks', { cropIds: [...cropIds], to }),
    ).crops;
  }

  async listInk(resourceId: string): Promise<InkListResult> {
    return InkListResultSchema.parse(await this.call('ink.list', { resourceId }));
  }

  /** `from`: what this window calls itself, since it hears of its own changes too. */
  async changeInk(resourceId: string, from: string, change: InkChange): Promise<void> {
    InkChangeResultSchema.parse(await this.call('ink.change', { resourceId, from, ...change }));
  }

  /** What the tutor drew on a file, also what is not to be seen now. */
  async listTutorDrawings(resourceId: string): Promise<TutorDrawing[]> {
    const result = await this.call('tutorDrawings.list', { resourceId });
    return TutorDrawingsResultSchema.parse(result).drawings;
  }

  async changeTutorDrawings(drawingIds: readonly string[], to: DrawingState): Promise<void> {
    const result = await this.call('tutorDrawings.change', { drawingIds: [...drawingIds], to });
    TutorDrawingsResultSchema.parse(result);
  }

  async deleteCrop(cropId: string, keepNote?: boolean): Promise<CropsDeleteResult> {
    return CropsDeleteResultSchema.parse(await this.call('crops.delete', { cropId, keepNote }));
  }

  async listPluginItems(projectId: string): Promise<PluginItem[]> {
    return PluginItemsListResultSchema.parse(await this.call('pluginItems.list', { projectId }))
      .items;
  }

  /** What a plugin keeps for itself. Null until something is saved. */
  async getOwnData(pluginId: string): Promise<PluginItemDetail | null> {
    return OwnDataResultSchema.parse(await this.call('pluginItems.ownData', { pluginId })).own;
  }

  async saveOwnData(input: SaveOwnDataInput): Promise<PluginItem> {
    return PluginItemResultSchema.parse(await this.call('pluginItems.saveOwnData', input)).item;
  }

  async createPluginItem(input: CreatePluginItemInput): Promise<PluginItem> {
    return PluginItemResultSchema.parse(await this.call('pluginItems.create', input)).item;
  }

  async createPluginItemInNote(input: CreatePluginItemInNoteInput): Promise<PluginItem> {
    return PluginItemResultSchema.parse(await this.call('pluginItems.createInNote', input)).item;
  }

  async claimPluginItemInNote(input: ClaimPluginItemInput): Promise<ClaimPluginItemResult> {
    return ClaimPluginItemResultSchema.parse(await this.call('pluginItems.claimInNote', input));
  }

  async copyPluginItem(input: CopyPluginItemInput): Promise<PluginItem> {
    return PluginItemResultSchema.parse(await this.call('pluginItems.copy', input)).item;
  }

  async getPluginItem(itemId: string): Promise<PluginItemDetail> {
    return PluginItemDetailSchema.parse(await this.call('pluginItems.get', { itemId }));
  }

  async updatePluginItem(input: UpdatePluginItemInput): Promise<PluginItem> {
    return PluginItemResultSchema.parse(await this.call('pluginItems.update', input)).item;
  }

  /** Where a page of the tutor's is for its frame. */
  async showPage(input: ShowPageInput): Promise<string> {
    return ShowPageResultSchema.parse(await this.call('interactive.show', input)).address;
  }

  /** Has a page used out of sight. Null when there is no desktop app to do it. */
  async tryPage(input: TryPageInput): Promise<PageTryResult | null> {
    return TryPageResultSchema.parse(await this.call('interactive.try', input, TRY_PAGE_TIMEOUT_MS))
      .result;
  }

  async stopTryingPage(tryId: string): Promise<void> {
    await this.call('interactive.stopTrying', { tryId });
  }

  /** The items of one plugin over all projects. */
  async listItemsOfPlugin(input: PluginItemsOfInput): Promise<PluginItemDetail[]> {
    return PluginItemsOfResultSchema.parse(await this.call('pluginItems.ofPlugin', input)).items;
  }

  /** The plugins from outside. */
  async listPlugins(): Promise<PluginsListResult> {
    return PluginsListResultSchema.parse(await this.call('plugins.list'));
  }

  /** Whether the files of one can change without a question. */
  async allowPluginChanges(input: AllowPluginChangesInput): Promise<void> {
    await this.call('plugins.allowChanges', input);
  }

  async startPlugins(input: StartPluginsInput): Promise<StartPluginsResult> {
    return StartPluginsResultSchema.parse(await this.call('plugins.start', input));
  }

  async pluginsClosed(): Promise<void> {
    await this.call('plugins.closed');
  }

  async pluginFailed(input: PluginFailedInput): Promise<void> {
    await this.call('plugins.failed', input);
  }

  async turnOnPlugin(input: TurnOnPluginInput): Promise<void> {
    await this.call('plugins.turnOn', input);
  }

  async turnOffPlugin(id: string): Promise<void> {
    await this.call('plugins.turnOff', { id });
  }

  async pluginsTold(input: PluginsToldInput): Promise<void> {
    await this.call('plugins.told', input);
  }

  async openPluginFile(fileId: string): Promise<OpenedPluginFile> {
    return OpenedPluginFileSchema.parse(await this.call('plugins.open', { fileId }));
  }

  async addPlugin(token: string): Promise<void> {
    await this.call('plugins.add', { token });
  }

  async removePlugin(input: RemovePluginInput): Promise<void> {
    await this.call('plugins.remove', input);
  }

  /** Puts it in a file in `exports/`, to give to somebody. */
  async savePluginAsFile(id: string): Promise<void> {
    await this.call('plugins.saveAsFile', { id });
  }

  /** This window runs the tools of plugins from here on. */
  async servePluginTools(): Promise<void> {
    await this.call('pluginTools.serve');
  }

  async savePluginTool(input: SavePluginToolInput): Promise<PluginToolSaved> {
    return PluginToolSavedSchema.parse(await this.call('pluginTools.save', input));
  }

  async finishPluginTool(input: FinishPluginToolInput): Promise<void> {
    await this.call('pluginTools.finish', input);
  }

  async setTutorChange(input: SetTutorChangeInput): Promise<TutorChangeResult> {
    return TutorChangeResultSchema.parse(await this.call('pluginItems.setTutorChange', input));
  }

  async discardPluginItem(input: DiscardPluginItemInput): Promise<PluginItemDetail> {
    return PluginItemDetailSchema.parse(await this.call('pluginItems.discard', input));
  }

  /** What the tutor says to a plugin's question. */
  async askTutor(input: AskTutorInput): Promise<string> {
    return AskTutorResultSchema.parse(
      await this.call('pluginItems.ask', input, ASK_TUTOR_TIMEOUT_MS),
    ).text;
  }

  async stopAskingTutor(askId: string): Promise<void> {
    await this.call('pluginItems.stopAsking', { askId });
  }

  async deletePluginItem(itemId: string): Promise<string> {
    return PluginItemsDeleteResultSchema.parse(await this.call('pluginItems.delete', { itemId }))
      .itemId;
  }

  /** The notes that items of plugins have on the pages of a project's files now. */
  async listMarginNotes(projectId: string): Promise<MarginNoteOnPage[]> {
    return MarginNotesListResultSchema.parse(await this.call('marginNotes.list', { projectId }))
      .notes;
  }

  async listNotePages(projectId: string): Promise<NotePage[]> {
    return NotePagesListResultSchema.parse(await this.call('notePages.list', { projectId }))
      .notePages;
  }

  async createNotePage(input: {
    projectId: string;
    title?: string;
    content?: string;
    markdown?: string;
    view?: ActiveViewContext;
  }): Promise<NotePage> {
    return NotePageMutationResultSchema.parse(await this.call('notePages.create', input)).notePage;
  }

  async getNotePage(notePageId: string): Promise<NotePageDetailResult> {
    return NotePageDetailResultSchema.parse(await this.call('notePages.get', { notePageId }));
  }

  /** What is in the notes of a project, or in those that are named, as Markdown. */
  async getNoteTexts(
    projectId: string,
    notePageIds?: readonly string[],
  ): Promise<Array<{ id: string; markdown: string }>> {
    const { notes } = NotePageTextsResultSchema.parse(
      await this.call('notePages.texts', {
        projectId,
        ...(notePageIds ? { notePageIds: [...notePageIds] } : {}),
      }),
    );
    return notes;
  }

  async updateNotePage(input: {
    notePageId: string;
    title?: string;
    content?: string;
    markdown?: string;
    byLearner?: boolean;
  }): Promise<NotePage> {
    return NotePageMutationResultSchema.parse(await this.call('notePages.update', input)).notePage;
  }

  /** What the tutor wrote for this note and waits, and its last changes to undo. */
  async listNoteAdditions(notePageId: string): Promise<NoteAddition[]> {
    return NoteAdditionsResultSchema.parse(await this.call('notePages.additions', { notePageId }))
      .additions;
  }

  /** The versions of a note from before the tutor changed it. */
  async listNotesBefore(notePageId: string): Promise<NoteBefore[]> {
    return NotesBeforeResultSchema.parse(await this.call('notePages.before', { notePageId }))
      .versions;
  }

  async getNoteBefore(notePageId: string, id: string): Promise<NoteBeforeText> {
    return NoteBeforeTextResultSchema.parse(
      await this.call('notePages.beforeText', { notePageId, id }),
    );
  }

  async settleNoteChanges(input: SettleNoteChangesInput): Promise<void> {
    SettleNoteChangesResultSchema.parse(await this.call('notePages.settleChanges', input));
  }

  /** Saves the note with the tutor's additions appended, and marks them applied or failed. */
  async applyNoteAdditions(input: ApplyNoteAdditionsInput): Promise<ApplyNoteAdditionsResult> {
    return ApplyNoteAdditionsResultSchema.parse(await this.call('notePages.applyAdditions', input));
  }

  async deleteNotePage(notePageId: string): Promise<string> {
    return NotePagesDeleteResultSchema.parse(await this.call('notePages.delete', { notePageId }))
      .notePageId;
  }

  async ensureNotePageForCrop(
    input: EnsureNotePageForCropInput,
  ): Promise<EnsureNotePageForCropResult> {
    return EnsureNotePageForCropResultSchema.parse(
      await this.call('notePages.ensureForCrop', input),
    );
  }

  async detachNotePage(notePageId: string): Promise<NotePage> {
    return NotePageMutationResultSchema.parse(await this.call('notePages.detach', { notePageId }))
      .notePage;
  }

  async listThreads(filter: {
    projectId: string;
    resourceId?: string;
    pageNum?: number;
    scope?: ThreadScope;
    search?: string;
  }): Promise<Thread[]> {
    return ThreadsListResultSchema.parse(await this.call('threads.list', filter)).threads;
  }

  async createThread(input: CreateThreadInput): Promise<Thread> {
    return ThreadMutationResultSchema.parse(await this.call('threads.create', input)).thread;
  }

  async getThread(threadId: string): Promise<ThreadDetailResult> {
    return ThreadDetailResultSchema.parse(await this.call('threads.get', { threadId }));
  }

  async updateThread(
    threadId: string,
    patch: { title?: string; pinned?: boolean; ai?: AiChoice },
  ): Promise<Thread> {
    return ThreadMutationResultSchema.parse(
      await this.call('threads.update', { threadId, ...patch }),
    ).thread;
  }

  async deleteThread(threadId: string): Promise<string> {
    return ThreadDeleteResultSchema.parse(await this.call('threads.delete', { threadId })).threadId;
  }

  async sendMessage(
    input: Answering & {
      threadId: string;
      content: string;
      captureIds?: string[];
      heldCaptureIds?: string[];
      drawingIds?: string[];
      activeView?: ActiveViewContext;
      quizRef?: QuizRef;
      answerRef?: AnswerRef;
      workRef?: WorkRef;
      reports?: readonly PluginReport[];
      skillId?: string;
    },
  ): Promise<{ turnId: string; userMessage: ThreadMessage }> {
    return ThreadSendMessageResultSchema.parse(
      await this.call('threads.sendMessage', {
        ...turnParams(input),
        content: input.content,
        captureIds: input.captureIds ?? [],
        heldCaptureIds: input.heldCaptureIds ?? [],
        drawingIds: input.drawingIds ?? [],
        ...(input.quizRef ? { quizRef: input.quizRef } : {}),
        ...(input.answerRef ? { answerRef: input.answerRef } : {}),
        ...(input.workRef ? { workRef: input.workRef } : {}),
        reports: input.reports ?? [],
        ...(input.skillId ? { skillId: input.skillId } : {}),
      }),
    );
  }

  /** Re-runs the chat's unanswered last message without saving it again. */
  async retryTurn(input: TurnInput): Promise<ThreadTurnRestartResult> {
    return ThreadTurnRestartResultSchema.parse(
      await this.call('threads.retryTurn', turnParams(input)),
    );
  }

  /** Rewrites a sent message, drops the messages after it, and runs the turn again. */
  async editMessage(
    input: TurnInput & {
      messageId: string;
      content: string;
      attachments?: AttachmentRef[];
      answerRef?: AnswerRef;
    },
  ): Promise<ThreadTurnRestartResult> {
    return ThreadTurnRestartResultSchema.parse(
      await this.call('threads.editMessage', {
        ...turnParams(input),
        messageId: input.messageId,
        content: input.content,
        ...(input.attachments ? { attachments: input.attachments } : {}),
        ...(input.answerRef ? { answerRef: input.answerRef } : {}),
      }),
    );
  }

  /** Replaces the chat's latest reply with a new one to the same question. */
  async regenerateReply(
    input: TurnInput & { messageId: string },
  ): Promise<ThreadTurnRestartResult> {
    return ThreadTurnRestartResultSchema.parse(
      await this.call('threads.regenerateReply', {
        ...turnParams(input),
        messageId: input.messageId,
      }),
    );
  }

  /** The learner's decision on a line a reply offers to remember; null takes it back. */
  async remember(
    threadId: string,
    messageId: string,
    answer: RememberedIn | null,
  ): Promise<ThreadMessage> {
    return ThreadsRememberResultSchema.parse(
      await this.call('threads.remember', { threadId, messageId, answer }),
    ).message;
  }

  async cancelTurn(threadId: string, turnId: string): Promise<boolean> {
    return ThreadCancelTurnResultSchema.parse(
      await this.call('threads.cancelTurn', { threadId, turnId }),
    ).cancelled;
  }

  /** `recheck` when the learner asked to look again, not for a routine refresh. */
  async listProviders(recheck = false): Promise<{ providers: ProviderDescriptor[] }> {
    return ProvidersListResultSchema.parse(await this.call('providers.list', { recheck }));
  }

  async listProviderModels(
    providerId: ProviderId,
    forceRefresh = false,
  ): Promise<ProviderModelsResult> {
    return ProviderModelsResultSchema.parse(
      await this.call('providers.listModels', { providerId, forceRefresh }, 20_000),
    );
  }

  async providerSetupStatus(): Promise<ProviderSetupState[]> {
    return ProviderSetupStatusResultSchema.parse(await this.call('providers.setupStatus')).states;
  }

  async installProvider(providerId: SetupProviderId): Promise<ProviderSetupState> {
    return ProviderSetupResultSchema.parse(
      await this.call('providers.install', { providerId }, 60_000),
    ).state;
  }

  async signInProvider(providerId: SetupProviderId): Promise<ProviderSetupState> {
    return ProviderSetupResultSchema.parse(await this.call('providers.signIn', { providerId }))
      .state;
  }

  async signOutProvider(providerId: SetupProviderId): Promise<ProviderSetupState> {
    return ProviderSetupResultSchema.parse(await this.call('providers.signOut', { providerId }))
      .state;
  }

  async uninstallProvider(providerId: SetupProviderId): Promise<ProviderSetupState> {
    return ProviderSetupResultSchema.parse(await this.call('providers.uninstall', { providerId }))
      .state;
  }

  /** Those that Fairuz installed. Ends with an error when one of them is still there. */
  async uninstallProviders(): Promise<void> {
    await this.call('providers.uninstallAll', {}, 60_000);
  }

  async submitProviderSignInCode(
    providerId: SetupProviderId,
    code: string,
  ): Promise<ProviderSetupState> {
    return ProviderSetupResultSchema.parse(
      await this.call('providers.submitSignInCode', { providerId, code }),
    ).state;
  }

  async cancelProviderSetup(providerId: SetupProviderId): Promise<ProviderSetupState> {
    return ProviderSetupResultSchema.parse(await this.call('providers.cancelSetup', { providerId }))
      .state;
  }

  async backupState(): Promise<BackupState> {
    return BackupResultSchema.parse(await this.call('backup.state')).state;
  }

  /** Starts it. How far it is, and what went wrong, comes with `backup.updated`. */
  async saveBackup(fileId: string): Promise<BackupState> {
    return BackupResultSchema.parse(await this.call('backup.save', { fileId })).state;
  }

  /** What a file says of itself. Null for one that is no backup. */
  async lookAtBackup(fileId: string): Promise<FoundBackup | null> {
    return BackupLookResultSchema.parse(await this.call('backup.look', { fileId })).found;
  }

  /** Starts to put it in the place of everything. Another server is there when that is over. */
  async restoreBackup(fileId: string): Promise<BackupState> {
    return BackupResultSchema.parse(await this.call('backup.restore', { fileId })).state;
  }

  async goBackToSetAside(id: string): Promise<BackupState> {
    return BackupResultSchema.parse(await this.call('backup.goBack', { id })).state;
  }

  async deleteSetAside(id: string): Promise<BackupState> {
    return BackupResultSchema.parse(await this.call('backup.deleteSetAside', { id })).state;
  }

  async stopBackup(): Promise<BackupState> {
    return BackupResultSchema.parse(await this.call('backup.stop')).state;
  }

  async officeState(): Promise<OfficeState> {
    return OfficeResultSchema.parse(await this.call('office.status', {}, OFFICE_STATE_TIMEOUT_MS))
      .state;
  }

  /** Answers when LibreOffice is ready; `office.updated` events say how far it is. */
  async setUpOffice(): Promise<OfficeState> {
    return OfficeResultSchema.parse(await this.call('office.setUp', {}, OFFICE_SETUP_TIMEOUT_MS))
      .state;
  }

  async stopOfficeSetup(): Promise<OfficeState> {
    return OfficeResultSchema.parse(
      await this.call('office.stopSetup', {}, OFFICE_STATE_TIMEOUT_MS),
    ).state;
  }

  async removeOffice(): Promise<OfficeState> {
    return OfficeResultSchema.parse(await this.call('office.remove', {}, OFFICE_STATE_TIMEOUT_MS))
      .state;
  }

  async respondPermission(input: PermissionDecisionInput): Promise<boolean> {
    return ProvidersRespondPermissionResultSchema.parse(
      await this.call('providers.respondPermission', input),
    ).settled;
  }

  async getResourceManifest(resourceId: string, maxFallbackPages = 3): Promise<PdfManifest> {
    return ResourceManifestResultSchema.parse(
      await this.call('resources.getManifest', { resourceId, maxFallbackPages }),
    ).manifest;
  }

  async listArtifacts(filter: {
    projectId: string;
    primitive?: NonThreadPrimitive;
    pinnedOnly?: boolean;
  }): Promise<Artifact[]> {
    return ArtifactsListResultSchema.parse(await this.call('artifacts.list', filter)).artifacts;
  }

  async getArtifact(artifactId: string): Promise<Artifact | null> {
    return ArtifactGetResultSchema.parse(await this.call('artifacts.get', { artifactId })).artifact;
  }

  async saveArtifact(input: SaveArtifactInput): Promise<Artifact> {
    return ArtifactMutationResultSchema.parse(await this.call('artifacts.save', input)).artifact;
  }

  /** Those from today on. */
  async listFreeDays(): Promise<string[]> {
    const today = dayOf(new Date());
    return DaysListFreeResultSchema.parse(await this.call('days.listFree', { today })).freeDays;
  }

  /** Keeps days free in every project, or uses them again. `cameWith` is what they are part of. */
  async keepDaysFree(
    days: readonly string[],
    isFree: boolean,
    cameWith?: string,
  ): Promise<DaysKeepFreeResult> {
    const input = { days, isFree, cameWith, today: dayOf(new Date()) };
    return DaysKeepFreeResultSchema.parse(await this.call('days.keepFree', input));
  }

  /** Begins a part, goes on with it, or goes to one of its steps. */
  async openWork(input: WorkRef & { stepId?: string; again?: boolean }): Promise<WorkOpenResult> {
    return WorkOpenResultSchema.parse(await this.call('work.open', input));
  }

  /** The tutor speaks first in the chat of a part, when it has something to say. */
  async greetWork(
    input: Answering & { threadId: string; activeView?: ActiveViewContext },
  ): Promise<GreetResult> {
    return GreetResultSchema.parse(await this.call('work.greet', input));
  }

  /** Where the learner is with what they work on with the tutor, in all projects. */
  async listWorkPlaces(): Promise<WorkPlaceInWindow[]> {
    return WorkListResultSchema.parse(await this.call('work.list', {})).places;
  }

  /** The work of the step they are at is with the tutor. */
  async handInWork(threadId: string): Promise<WorkPlaceInWindow> {
    return WorkPlaceResultSchema.parse(await this.call('work.handIn', { threadId })).place;
  }

  /** What can be worked on in an item, by its plugin as it is now. It is no change of the item. */
  async renewParts(input: {
    itemId: string;
    parts: WorkPart[];
    basedOnUpdatedAt: string;
  }): Promise<void> {
    await this.call('work.renewParts', input);
  }

  /** They were at a part this much longer. */
  async recordWorkTime(input: WorkRef & { round: number; seconds: number }): Promise<void> {
    await this.call('work.recordTime', input);
  }

  /** They are done with a part of an item of a plugin, and that is saved in the item. */
  async finishWork({ source, partId }: WorkRef): Promise<WorkPlaceInWindow | null> {
    return WorkFinishResultSchema.parse(await this.call('work.finish', { source, partId })).place;
  }

  /** Quizzes of parts of items that their plugins have still to make something of. */
  async listTakenQuizzes(of: { itemId?: string; quizId?: string } = {}): Promise<TakenQuiz[]> {
    return TakenQuizzesResultSchema.parse(await this.call('work.takenQuizzes', of)).quizzes;
  }

  /** What a plugin made of these is saved in their item. */
  async countQuizzes(
    itemId: string,
    quizzes: readonly Pick<TakenQuiz, 'partId' | 'runId' | 'score'>[],
  ): Promise<WorkPlaceInWindow[]> {
    const params = { itemId, quizzes };
    return WorkListResultSchema.parse(await this.call('work.countQuizzes', params)).places;
  }

  /** What is read together with the tutor in a project. */
  async listGuidedReadings(projectId: string): Promise<GuidedReading[]> {
    return GuidedListResultSchema.parse(await this.call('guided.list', { projectId })).readings;
  }

  async goInReading(input: {
    threadId: string;
    from: string;
    move: GuidedMove;
  }): Promise<GuidedReading> {
    return GuidedGoResultSchema.parse(await this.call('guided.go', input)).reading;
  }

  /** The tutor speaks where the learner is in it, when it has something to say. */
  async greetGuidedReading(
    input: Answering & {
      threadId: string;
      activeView?: ActiveViewContext;
    },
  ): Promise<GreetResult> {
    return GreetResultSchema.parse(await this.call('guided.greet', input));
  }

  async updateArtifact(input: UpdateArtifactInput): Promise<Artifact> {
    return ArtifactMutationResultSchema.parse(await this.call('artifacts.update', input)).artifact;
  }

  async deleteArtifact(artifactId: string, withAnswers = false): Promise<boolean> {
    return ArtifactDeleteResultSchema.parse(
      await this.call('artifacts.delete', { artifactId, withAnswers }),
    ).deleted;
  }

  async getCurrentQuizRun(input: {
    projectId: string;
    artifactId: string;
    runId?: string;
  }): Promise<AssessmentRunResult> {
    return AssessmentRunResultSchema.parse(await this.call('assessmentRuns.current', input));
  }

  async startQuizRun(input: {
    projectId: string;
    artifactId: string;
    itemIds?: string[];
  }): Promise<AssessmentRun> {
    const { run } = AssessmentRunResultSchema.parse(await this.call('assessmentRuns.start', input));
    if (!run) throw new Error(i18n._(msg`The quiz could not be started.`));
    return run;
  }

  async saveQuizAnswers(input: {
    runId: string;
    answers: AssessmentRun['answers'];
    elapsedSeconds?: number;
  }): Promise<AssessmentRun | null> {
    return AssessmentRunResultSchema.parse(await this.call('assessmentRuns.saveAnswers', input))
      .run;
  }

  async getAnswerSketch(input: {
    runId: string;
    itemId: string;
    sketchId: string;
  }): Promise<AnswerSketch | null> {
    return AnswerSketchResultSchema.parse(await this.call('assessmentRuns.getSketch', input))
      .sketch;
  }

  async saveAnswerSketch(input: {
    runId: string;
    itemId: string;
    sketchId: string;
    sketch: AnswerSketch | null;
  }): Promise<void> {
    await this.call('assessmentRuns.saveSketch', input);
  }

  /** The answer has this picture of the sketch as it was saved last. */
  async sketchPictured(input: {
    runId: string;
    itemId: string;
    sketchId: string;
    drawingId: string;
  }): Promise<void> {
    await this.call('assessmentRuns.sketchPictured', input);
  }

  async submitQuizRun(
    input: {
      runId: string;
      answers: AssessmentRun['answers'];
      elapsedSeconds?: number;
    } & Partial<Answering>,
  ): Promise<AssessmentRunResult> {
    return AssessmentRunResultSchema.parse(await this.call('assessmentRuns.submit', input));
  }

  /** Practice mode: has the tutor check one written answer; the run comes back with it pending. */
  async checkQuizAnswer(
    input: {
      runId: string;
      itemId: string;
      questionId?: string | null;
      response: string;
    } & Partial<Answering>,
  ): Promise<AssessmentRun> {
    const result = AssessmentRunResultSchema.parse(
      await this.call('assessmentRuns.checkAnswer', input),
    );
    if (!result.run) throw new Error(i18n._(msg`The quiz could not be saved.`));
    return result.run;
  }

  async regradeQuizAnswer(
    input: {
      attemptId: string;
    } & Partial<Answering>,
  ): Promise<Attempt> {
    return AttemptMutationResultSchema.parse(await this.call('assessmentRuns.regrade', input))
      .attempt;
  }

  async listTopics(projectId: string): Promise<Topic[]> {
    return TopicsListResultSchema.parse(await this.call('topics.list', { projectId })).topics;
  }

  /** Makes a topic another name of a second one. */
  async mergeTopics(input: { projectId: string } & Pick<MergedTopic, 'topicId' | 'intoId'>) {
    return TopicsListResultSchema.parse(await this.call('topics.merge', input)).topics;
  }

  /** Makes a name a topic of its own again, with the names that were merged into it. */
  async separateTopic(input: { projectId: string } & Pick<MergedTopic, 'topicId'>) {
    return TopicsListResultSchema.parse(await this.call('topics.separate', input)).topics;
  }

  /** What the learner did on ideas, null where that is nothing. */
  async getTopicRecords(
    projectId: string,
    names: readonly string[],
  ): Promise<(TopicRecord | null)[]> {
    return TopicRecordsResultSchema.parse(
      await this.call('topics.records', { projectId, names: [...names] }),
    ).records;
  }

  async listMistakes(filter: { projectId: string }): Promise<Mistake[]> {
    return MistakesListResultSchema.parse(await this.call('mistakes.list', filter)).mistakes;
  }

  /** Keeps an explanation in the learner's own words, and has the tutor read it. */
  async checkMistakeWords(input: {
    mistakeId: string;
    words: string;
    ai?: AiChoice;
  }): Promise<MistakeWorkResult> {
    return MistakeWorkResultSchema.parse(await this.call('mistakes.checkWords', input));
  }

  async recallMistake(input: {
    mistakeId: string;
    pointId: string;
    answer: string;
  }): Promise<MistakeWorkResult> {
    return MistakeWorkResultSchema.parse(await this.call('mistakes.recall', input));
  }

  async updateMistake(input: UpdateMistakeInput): Promise<Mistake> {
    return MistakeMutationResultSchema.parse(await this.call('mistakes.update', input)).mistake;
  }

  async saveDrawing(input: SaveDrawingInput): Promise<Drawing> {
    return DrawingMutationResultSchema.parse(await this.call('drawings.save', input)).drawing;
  }

  /** Erases pictures that nothing uses and that are not `waiting` in a message, after a day. */
  async eraseUnusedDrawings(waiting: string[]): Promise<void> {
    await this.call('drawings.eraseUnused', { waiting });
  }

  async getProfile(): Promise<GlobalProfile> {
    return ProfileResultSchema.parse(await this.call('profile.get')).profile;
  }

  async updateProfile(content: string, baseVersion: string): Promise<GlobalProfile> {
    return ProfileResultSchema.parse(await this.call('profile.update', { content, baseVersion }))
      .profile;
  }

  async listSkills(): Promise<{ skills: SkillDefinition[]; warnings: string[] }> {
    return SkillsListResultSchema.parse(await this.call('skills.list'));
  }

  async exportProjectMarkdown(
    projectId: string,
    writeToDisk = true,
  ): Promise<{ markdown: string; filePath: string | null }> {
    return ExportMarkdownResultSchema.parse(
      await this.call('projects.exportMarkdown', { projectId, writeToDisk }),
    );
  }

  async getSettings(): Promise<AppSettings> {
    return AppSettingsResultSchema.parse(await this.call('settings.get')).settings;
  }

  async updateSettings(input: UpdateAppSettingsInput): Promise<AppSettings> {
    return AppSettingsResultSchema.parse(await this.call('settings.update', input)).settings;
  }

  async fetchReadingPart(text: ReadingText, part: number, signal?: AbortSignal) {
    if (!this.bootstrap) throw new Error(i18n._(msg`RPC client is not connected`));
    const url = new URL(`${text.root}parts/${part}`, this.bootstrap.httpUrl);
    const answer = await fetch(url, { signal });
    if (!answer.ok) throw new Error(`Part ${part} answered ${answer.status}`);
    return ReadingPartSchema.parse(await answer.json());
  }

  async fetchResourcePdf(resourceId: string, signal?: AbortSignal): Promise<Uint8Array> {
    if (!this.bootstrap) {
      throw new Error(i18n._(msg`RPC client is not connected`));
    }
    const url = buildResourceFileUrl(this.bootstrap, resourceId);
    const resp = await fetch(url, { signal });
    if (!resp.ok) {
      throw new Error(
        i18n._(
          msg({
            message: `Unable to load this file (${ph({ status: resp.status })})`,
            comment: 'status is an HTTP status code such as 404',
          }),
        ),
      );
    }
    return new Uint8Array(await resp.arrayBuffer());
  }

  close(): void {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.endLoss(connectionClosed());
  }
}
